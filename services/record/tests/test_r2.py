"""The R2 store (r2.py) against a stand-in on 127.0.0.1 (fake_r2.py), its settings, and what
the reading child gets when the file came from R2. No database, no Cloudflare."""

import ast
import asyncio
import contextlib
import shutil
import stat
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

import pytest
from fake_r2 import BUCKET, KEY_ID, SECRET, FakeR2, fake_r2

from record_service import runner
from record_service.r2 import (
    CALL_SECONDS,
    READ_FOLDER_PREFIX,
    R2Settings,
    R2Storage,
    seconds_for,
    sign,
)
from record_service.reading.isolate import clear_stale_folders, read_in_child
from record_service.reading.wire import Reading
from record_service.settings import ReadLimits, RunnerSettings, SettingsError, read_settings
from record_service.storage import (
    LocalStorage,
    StorageError,
    StorageUnavailable,
    raw_key,
    text_key,
)

BRAIN = "00000000-0000-4000-8000-00000000000a"
RECORD = "00000000-0000-4000-8000-0000000000b1"
SHA = "ab" * 32
FAKE_CHILD = Path(__file__).resolve().parent / "fake_child.py"
URL = {"RECORD_DATABASE_URL": "postgres://hq_record:x@localhost/hq"}
EU = "https://" + "0" * 32 + ".eu.r2.cloudflarestorage.com"
R2_ENV = {
    "R2_ENDPOINT": EU,
    "R2_BUCKET": "hq-files",
    "R2_ACCESS_KEY_ID": KEY_ID,
    "R2_SECRET_ACCESS_KEY": SECRET,
}


@pytest.fixture
def r2() -> Iterator[FakeR2]:
    with fake_r2() as fake:
        yield fake


@pytest.fixture(autouse=True)
def own_temp(monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    """Downloads and reading folders go to a temporary folder of this test's own, so a test
    can see it is empty. Under the system's own one, and enterable by others: a root runner's
    child reads as another user, and must reach its reading folder (reading/isolate.py)."""
    folder = Path(tempfile.mkdtemp(prefix="hq-test-"))
    folder.chmod(0o711)
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    yield folder
    shutil.rmtree(folder, ignore_errors=True)


def left_in(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir())


def until(check: Callable[[], bool], seconds: float = 5.0) -> bool:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.02)
    return check()


# ---------- the signature, pinned to Amazon's own examples ----------
# Both are on Amazon's page "Authenticating Requests: Using the Authorization Header (AWS
# Signature Version 4)", with Amazon's published example key pair, not ours.
AMAZON_KEY = {
    "access_key_id": "AKIAIOSFODNN7EXAMPLE",
    "secret_access_key": "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
}


def test_the_signature_is_amazons_own_get_example() -> None:
    signed = sign(
        method="GET",
        host="examplebucket.s3.amazonaws.com",
        path="/test.txt",
        headers={"Range": "bytes=0-9"},
        payload_sha256="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        when=datetime(2013, 5, 24, tzinfo=UTC),
        region="us-east-1",
        **AMAZON_KEY,
    )
    assert signed["authorization"] == (
        "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, "
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, "
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    )


def test_the_signature_is_amazons_own_put_example_also_from_a_time_not_in_utc() -> None:
    signed = sign(
        method="PUT",
        host="examplebucket.s3.amazonaws.com",
        path="/test%24file.text",
        headers={
            "Date": "Fri, 24 May 2013 00:00:00 GMT",
            "x-amz-storage-class": "REDUCED_REDUNDANCY",
        },
        payload_sha256="44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072",
        # 03:00 in UTC+3 is 00:00 UTC: the date in the signature must be the UTC one.
        when=datetime(2013, 5, 24, 3, tzinfo=timezone(timedelta(hours=3))),
        region="us-east-1",
        **AMAZON_KEY,
    )
    assert signed["x-amz-date"] == "20130524T000000Z"
    assert signed["authorization"].endswith(
        "SignedHeaders=date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class, "
        "Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"
    )


def test_requests_are_signed_for_r2_s_own_region(r2: FakeR2) -> None:
    # The stand-in takes only "auto", the region R2's S3 page names.
    other = R2Settings(r2.endpoint, BUCKET, KEY_ID, SECRET, region="us-west-2")
    with pytest.raises(StorageUnavailable, match="403"):
        R2Storage(other).put_text(text_key(BRAIN, RECORD, SHA), "Örnek")
    R2Storage(r2.settings()).put_text(text_key(BRAIN, RECORD, SHA), "Örnek")


# ---------- reads and writes ----------


def test_text_is_kept_and_read_back_and_the_copy_is_removed_after(
    r2: FakeR2, own_temp: Path
) -> None:
    store = R2Storage(r2.settings())
    key = text_key(BRAIN, RECORD, SHA)
    store.put_text(key, "Örnek metin 🙂\nikinci satır")
    assert r2.objects[key] == "Örnek metin 🙂\nikinci satır".encode()
    assert r2.seen == [("PUT", f"/{BUCKET}/{key}")]
    with store.local_copy(key) as path:
        assert path.read_text(encoding="utf-8") == "Örnek metin 🙂\nikinci satır"
        assert path.parent.name.startswith(READ_FOLDER_PREFIX)
        assert stat.S_IMODE(path.parent.stat().st_mode) == 0o700
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert not path.exists()
    assert left_in(own_temp) == []


def test_a_file_is_copied_in_byte_for_byte(r2: FakeR2, tmp_path: Path) -> None:
    source = tmp_path / "örnek.pdf"
    source.write_bytes(b"%PDF-1.7 \x00\x01 \xff" * 100_000)
    store = R2Storage(r2.settings())
    store.put_file(raw_key(BRAIN, SHA), source)
    with store.local_copy(raw_key(BRAIN, SHA)) as path:
        assert path.read_bytes() == source.read_bytes()


def test_only_a_missing_copy_is_the_file_s_fault(r2: FakeR2, own_temp: Path) -> None:
    with (
        pytest.raises(StorageError, match="the stored copy is missing"),
        R2Storage(r2.settings()).local_copy(raw_key(BRAIN, SHA)),
    ):
        pass
    assert not issubclass(StorageUnavailable, StorageError)
    assert left_in(own_temp) == []


@pytest.mark.parametrize(
    "key",
    ["", "/etc/passwd", "../x", "a/../../x", "a//b", "a b", "a?b", "a/b\n", "a\n/b", "ö/x"],
)
def test_a_key_that_is_not_plain_is_refused_before_any_call(r2: FakeR2, key: str) -> None:
    store = R2Storage(r2.settings())
    with pytest.raises(StorageError):
        store.put_text(key, "Örnek")
    with pytest.raises(StorageError), store.local_copy(key):
        pass
    assert r2.seen == []


@pytest.mark.parametrize("status", [500, 503, 429, 403, 400, 301, 204, 206])
def test_any_answer_but_200_or_404_to_a_read_is_tried_again_later(
    r2: FakeR2, own_temp: Path, status: int
) -> None:
    r2.objects[raw_key(BRAIN, SHA)] = b"Ornek"
    r2.statuses = [status]
    with (
        pytest.raises(StorageUnavailable, match=f"R2 answered {status} to a read"),
        R2Storage(r2.settings()).local_copy(raw_key(BRAIN, SHA)),
    ):
        pass
    assert left_in(own_temp) == []
    with R2Storage(r2.settings()).local_copy(raw_key(BRAIN, SHA)) as path:  # the next goes
        assert path.read_bytes() == b"Ornek"


@pytest.mark.parametrize("status", [500, 503, 429, 403, 400, 301, 204])
def test_any_answer_but_200_to_a_write_is_tried_again_later(r2: FakeR2, status: int) -> None:
    r2.statuses = [status]
    with pytest.raises(StorageUnavailable, match=f"R2 answered {status} to a write"):
        R2Storage(r2.settings()).put_text(text_key(BRAIN, RECORD, SHA), "Örnek")
    assert r2.objects == {}


def test_a_wrong_key_writes_nothing_and_is_tried_again_later(r2: FakeR2) -> None:
    wrong = r2.settings(secret="0" * 64)
    with pytest.raises(StorageUnavailable, match="R2 answered 403 to a write"):
        R2Storage(wrong).put_text(text_key(BRAIN, RECORD, SHA), "Örnek")
    with (
        pytest.raises(StorageUnavailable, match="R2 answered 403 to a read"),
        R2Storage(wrong).local_copy(raw_key(BRAIN, SHA)),
    ):
        pass
    assert r2.objects == {}


def test_an_upload_cut_off_halfway_leaves_nothing_under_the_key(r2: FakeR2) -> None:
    store = R2Storage(r2.settings())
    key = text_key(BRAIN, RECORD, SHA)
    r2.cut_next_put = True
    with pytest.raises(StorageUnavailable, match="the call broke off|did not confirm the write"):
        store.put_text(key, "Örnek " * 10_000)
    assert key not in r2.objects
    store.put_text(key, "Örnek")  # the next one goes through
    assert r2.objects[key] == "Örnek".encode()


def test_r2_that_does_not_answer_is_tried_again_later(own_temp: Path) -> None:
    gone = R2Settings(endpoint="http://127.0.0.1:9", bucket=BUCKET, access_key_id=KEY_ID,
                      secret_access_key=SECRET)  # fmt: skip
    with pytest.raises(StorageUnavailable, match="R2 could not be reached"):
        R2Storage(gone).put_text(text_key(BRAIN, RECORD, SHA), "Örnek")
    with (
        pytest.raises(StorageUnavailable, match="R2 could not be reached"),
        R2Storage(gone).local_copy(raw_key(BRAIN, SHA)),
    ):
        pass
    assert left_in(own_temp) == []


def in_time(call: Callable[[], object], seconds: float) -> BaseException | None:
    """Runs `call` in a thread; fails the test if it has not ended after `seconds`."""
    raised: list[BaseException] = []

    def go() -> None:
        try:
            call()
        except BaseException as error:  # noqa: B036 - handed back to the test
            raised.append(error)

    thread = threading.Thread(target=go, daemon=True)
    thread.start()
    thread.join(seconds)
    assert not thread.is_alive(), f"the call was still going after {seconds} s"
    return raised[0] if raised else None


def test_a_download_that_trickles_is_cut_off_at_the_call_s_time_limit(
    r2: FakeR2, own_temp: Path
) -> None:
    r2.objects[raw_key(BRAIN, SHA)] = b"x" * 1000
    r2.trickle_seconds = 0.05  # one byte every 50 ms: each read is quick, the whole is not
    store = R2Storage(r2.settings(), call_seconds=1.0, socket_seconds=5.0)

    def read() -> None:
        with store.local_copy(raw_key(BRAIN, SHA)):
            pass

    started = time.monotonic()
    error = in_time(read, 5.0)
    assert isinstance(error, StorageUnavailable) and "took longer than 1 s" in str(error)
    assert time.monotonic() - started < 3
    assert left_in(own_temp) == []


@pytest.mark.parametrize("what", ["read", "write"])
def test_r2_that_never_answers_is_cut_off(r2: FakeR2, what: str) -> None:
    r2.stall = True
    store = R2Storage(r2.settings(), call_seconds=60.0, socket_seconds=0.5)

    def call() -> None:
        if what == "read":
            with store.local_copy(raw_key(BRAIN, SHA)):
                pass
        else:
            store.put_text(text_key(BRAIN, RECORD, SHA), "Örnek")

    error = in_time(call, 5.0)
    assert isinstance(error, StorageUnavailable), error


def test_no_error_holds_the_secret(r2: FakeR2) -> None:
    store = R2Storage(r2.settings())
    gone = R2Storage(R2Settings("http://127.0.0.1:9", BUCKET, KEY_ID, SECRET))

    def read(on: R2Storage) -> None:
        with on.local_copy(raw_key(BRAIN, SHA)):
            pass

    def write(on: R2Storage) -> None:
        on.put_text(text_key(BRAIN, RECORD, SHA), "Örnek")

    words: list[str] = []
    for setup in ("403", "503", "cut", "gone"):
        for call in (read, write):
            if setup in ("403", "503"):
                r2.statuses.append(int(setup))
            r2.cut_next_put = setup == "cut"
            try:
                call(gone if setup == "gone" else store)
            except (StorageUnavailable, StorageError) as error:
                words.append(f"{error!r} {error.args} {error.__cause__!r}")
    assert len(words) == 8
    assert not any(SECRET in w for w in words)
    assert SECRET not in repr(store.settings)


# ---------- settings ----------


def test_no_r2_setting_means_the_folder_on_a_laptop() -> None:
    settings = read_settings(URL)
    assert settings.r2 is None
    store, where = runner.storage_for(settings)
    assert isinstance(store, LocalStorage)
    assert where == str(settings.storage_dir)


def test_all_four_settings_mean_r2_and_the_secret_is_never_printed() -> None:
    settings = read_settings({**URL, **R2_ENV, "HQ_ENV": "production"})
    assert settings.production
    assert settings.r2 == R2Settings(
        endpoint=EU, bucket="hq-files", access_key_id=KEY_ID, secret_access_key=SECRET
    )
    assert SECRET not in repr(settings)
    store, where = runner.storage_for(settings)
    assert isinstance(store, R2Storage)
    assert where == "R2 bucket hq-files"


def test_production_keeps_files_only_in_r2() -> None:
    with pytest.raises(SettingsError, match="HQ_ENV is production and R2 is not set"):
        read_settings({**URL, "HQ_ENV": "production"})


@pytest.mark.parametrize(
    ("changed", "words"),
    [
        ({"R2_SECRET_ACCESS_KEY": ""}, "R2 is half set: R2_SECRET_ACCESS_KEY missing"),
        ({"R2_ENDPOINT": "https://" + "0" * 32 + ".r2.cloudflarestorage.com"}, "EU"),
        ({"R2_ENDPOINT": "http://127.0.0.1:9000"}, "EU"),
        ({"R2_ENDPOINT": EU + "/hq-files"}, "EU"),
        ({"R2_ENDPOINT": EU.replace("https://", "https://user:pw@")}, "EU"),
        ({"R2_BUCKET": "HQ_Files"}, "R2_BUCKET"),
        ({"R2_BUCKET": "-hq"}, "R2_BUCKET"),
        ({"R2_BUCKET": "hq files"}, "R2_BUCKET"),
        ({"R2_ACCESS_KEY_ID": "ornek-key-id"}, "R2_ACCESS_KEY_ID must be 32"),
        ({"R2_ACCESS_KEY_ID": KEY_ID[:16] + "\n" + KEY_ID[17:]}, "R2_ACCESS_KEY_ID must be 32"),
        ({"R2_ACCESS_KEY_ID": KEY_ID.upper()}, "R2_ACCESS_KEY_ID must be 32"),
        ({"R2_SECRET_ACCESS_KEY": "ornek-secret"}, "R2_SECRET_ACCESS_KEY must be 64"),
    ],
)
def test_r2_settings_that_are_not_right_stop_the_runner_in_production(
    changed: dict[str, str], words: str
) -> None:
    with pytest.raises(SettingsError, match=words) as raised:
        read_settings({**URL, **R2_ENV, **changed, "HQ_ENV": "production"})
    assert SECRET not in str(raised.value)


def test_off_production_only_a_local_stand_in_may_be_plain_http() -> None:
    local = read_settings({**URL, **R2_ENV, "R2_ENDPOINT": "http://127.0.0.1:9000"})
    assert local.r2 is not None and local.r2.endpoint == "http://127.0.0.1:9000"
    with pytest.raises(SettingsError, match="R2_ENDPOINT"):
        read_settings({**URL, **R2_ENV, "R2_ENDPOINT": "http://r2.example.com"})


# ---------- the runner around the store ----------


def test_the_child_reads_the_downloaded_copy_with_no_r2_setting_and_no_network(
    r2: FakeR2, own_temp: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name, value in {**R2_ENV, "R2_ENDPOINT": r2.endpoint}.items():
        monkeypatch.setenv(name, value)
    store = R2Storage(r2.settings())
    key = raw_key(BRAIN, SHA)
    r2.objects[key] = "Örnek Rapor\n\nÖrnek A.Ş. İzmir'de yeni bir depo açtı.\n".encode()

    async def go() -> object:
        async with runner._copy_of(store, key) as copy:
            return await read_in_child(
                copy.path,
                mime="text/plain",
                name="örnek.txt",
                file_date=None,
                limits=ReadLimits(timeout_seconds=30),
                command=(sys.executable, "-I", "-X", "utf8", str(FAKE_CHILD), "tells"),
            )

    found = asyncio.run(go())
    assert isinstance(found, Reading), found
    assert found.state == "parsed", found.reason
    assert found.title is not None
    env_part, net_part = found.title.removeprefix("env=").split(" net=")
    names = set(ast.literal_eval(env_part))
    assert not any(name.startswith("R2_") for name in names)
    assert names <= {"LC_CTYPE"}  # what Python itself may set: nothing of the runner's
    if sys.platform.startswith("linux"):
        assert net_part == "refused"
    # The other processes the child could read: tests/test_secrets.py.
    assert left_in(own_temp) == []  # the copy and the reading folder are gone


class Keeping:
    """R2Storage, but every copy it hands out is also kept here. So nothing but the runner's
    own clean-up can remove a copy: not the garbage collector closing a forgotten one."""

    def __init__(self, inner: R2Storage) -> None:
        self.inner = inner
        self.handed: list[AbstractContextManager[Path]] = []

    def local_copy(self, key: str) -> AbstractContextManager[Path]:
        manager = self.inner.local_copy(key)
        self.handed.append(manager)
        return manager

    def put_text(self, key: str, text: str) -> None:
        self.inner.put_text(key, text)

    def put_file(self, key: str, source: Path) -> None:
        self.inner.put_file(key, source)


def test_a_read_cancelled_while_the_copy_comes_leaves_no_copy(r2: FakeR2, own_temp: Path) -> None:
    key = raw_key(BRAIN, SHA)
    r2.objects[key] = b"Ornek"
    r2.delay_seconds = 0.5  # the download is under way when the read is cancelled
    store = Keeping(R2Storage(r2.settings()))

    async def go() -> None:
        async def read() -> None:
            async with runner._copy_of(store, key):
                raise AssertionError("cancelled before the copy was there")

        job = asyncio.create_task(read())
        await asyncio.sleep(0.1)
        assert left_in(own_temp) != []  # the download's folder is there
        job.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await job
        for _ in range(250):  # the download's thread ends, then removes its copy
            if not left_in(own_temp):
                return
            await asyncio.sleep(0.02)

    asyncio.run(go())
    assert store.handed  # still held: only the runner's clean-up could have removed it
    assert left_in(own_temp) == []


# ---------- the claim of a file sent in parts ----------


def test_the_claim_comes_with_the_copy_in_one_call(r2: FakeR2, own_temp: Path) -> None:
    key = f"brains/{BRAIN}/up/{RECORD}"
    r2.objects[key] = b"Ornek"
    r2.claims[key] = SHA.upper()  # the reader lower-cases it
    store = R2Storage(r2.settings())
    with store.copy_of(key) as copy:
        assert copy.claim == SHA
        assert copy.path.read_bytes() == b"Ornek"
    assert r2.seen == [("GET", f"/{BUCKET}/{key}")]
    assert left_in(own_temp) == []


def test_an_object_with_no_claim_gives_none(r2: FakeR2) -> None:
    r2.objects[raw_key(BRAIN, SHA)] = b"Ornek"
    with R2Storage(r2.settings()).copy_of(raw_key(BRAIN, SHA)) as copy:
        assert copy.claim is None


def test_a_big_file_gets_more_time_than_the_floor() -> None:
    assert seconds_for(None) == CALL_SECONDS
    assert seconds_for(0) == CALL_SECONDS
    assert seconds_for(8 * 1024 * 1024 * 100) == CALL_SECONDS + 100
    assert seconds_for(2 * 1024**3) == CALL_SECONDS + 256
    assert seconds_for(1000, floor=5) == pytest.approx(5.0001, abs=0.001)


def ticks_during(work: Callable[[], object]) -> int:
    """How often a 20 ms tick ran on the event loop while `work` (a coroutine) ran."""

    async def go() -> int:
        count = 0
        done = False

        async def tick() -> None:
            nonlocal count
            while not done:
                await asyncio.sleep(0.02)
                count += 1

        ticker = asyncio.create_task(tick())
        try:
            await work()  # type: ignore[misc]
        finally:
            done = True
            await ticker
        return count

    return asyncio.run(go())


def test_the_beat_goes_on_while_r2_is_slow(r2: FakeR2) -> None:
    # The beat is a task on the same loop: it only runs if the R2 call leaves the loop free.
    key = raw_key(BRAIN, SHA)
    r2.objects[key] = b"Ornek"
    r2.delay_seconds = 0.6
    store = R2Storage(r2.settings())

    async def read() -> None:
        async with runner._copy_of(store, key):
            pass

    async def write() -> None:
        await runner.keep_text(store, text_key(BRAIN, RECORD, SHA), "Örnek")

    assert ticks_during(read) >= 15
    assert ticks_during(write) >= 15


def test_a_copy_a_killed_runner_left_is_removed_at_the_next_start(own_temp: Path) -> None:
    left = Path(tempfile.mkdtemp(prefix=READ_FOLDER_PREFIX))
    (left / "raw").write_bytes(b"Ornek")
    assert clear_stale_folders(older_than_seconds=0) == 1
    assert left_in(own_temp) == []


def test_the_runner_settings_type_still_takes_a_folder() -> None:
    plain = RunnerSettings(database_url="x", storage_dir=Path("/srv"))
    assert plain.r2 is None and not plain.production


# ---------- the raw copy kept for the ranges of one file ----------


def test_the_raw_copy_is_kept_for_the_next_range_of_the_same_file_and_dropped_for_another(
    r2: FakeR2, own_temp: Path
) -> None:
    store = R2Storage(r2.settings())
    first, second = raw_key(BRAIN, SHA), raw_key(BRAIN, "b" * 64)
    r2.objects[first] = b"Ornek bir"
    r2.objects[second] = b"Ornek iki"

    async def go() -> None:
        cache = runner.RawCache(store)
        one = await cache.get(first, 9)
        again = await cache.get(first, 9)
        assert again is one and one.path.read_bytes() == b"Ornek bir"
        assert len(left_in(own_temp)) == 1
        other = await cache.get(second, 9)  # a different file: the first copy goes
        assert other.path.read_bytes() == b"Ornek iki"
        assert not one.path.exists() and len(left_in(own_temp)) == 1
        await cache.drop()
        assert left_in(own_temp) == []
        await cache.drop()  # dropping nothing is fine

    asyncio.run(go())
    assert [method for method, _ in r2.seen] == ["GET", "GET"]  # one download for each file
