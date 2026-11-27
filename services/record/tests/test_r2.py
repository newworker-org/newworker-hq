"""The R2 store (r2.py) against a stand-in on 127.0.0.1 (fake_r2.py), its settings, and what
the reading child gets when the file came from R2. No database, no Cloudflare."""

import ast
import asyncio
import contextlib
import stat
import sys
import tempfile
import time
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fake_r2 import BUCKET, FakeR2, fake_r2

from record_service import runner
from record_service.r2 import READ_FOLDER_PREFIX, R2Settings, R2Storage, sign
from record_service.reading.isolate import clear_stale_folders, read_in_child
from record_service.reading.wire import Reading
from record_service.settings import ReadLimits, RunnerSettings, SettingsError, read_settings
from record_service.storage import LocalStorage, StorageError, raw_key, text_key

BRAIN = "00000000-0000-4000-8000-00000000000a"
RECORD = "00000000-0000-4000-8000-0000000000b1"
SHA = "ab" * 32
FAKE_CHILD = Path(__file__).resolve().parent / "fake_child.py"
URL = {"RECORD_DATABASE_URL": "postgres://hq_record:x@localhost/hq"}
EU = "https://" + "0" * 32 + ".eu.r2.cloudflarestorage.com"
R2_ENV = {
    "R2_ENDPOINT": EU,
    "R2_BUCKET": "hq-files",
    "R2_ACCESS_KEY_ID": "ornek-key-id",
    "R2_SECRET_ACCESS_KEY": "ornek-secret-not-real",
}


@pytest.fixture
def r2() -> Iterator[FakeR2]:
    with fake_r2() as fake:
        yield fake


@pytest.fixture(autouse=True)
def own_temp(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Downloads go to a temporary folder of this test's own, so a test can see it is empty."""
    folder = tmp_path / "temp"
    folder.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    return folder


def left_in(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir())


def test_the_signature_is_amazons_own_example() -> None:
    # "Example: GET Object" on Amazon's page "Authenticating Requests: Using the Authorization
    # Header (AWS Signature Version 4)". The key pair is Amazon's published example, not ours.
    signed = sign(
        method="GET",
        host="examplebucket.s3.amazonaws.com",
        path="/test.txt",
        headers={"Range": "bytes=0-9"},
        payload_sha256="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        when=datetime(2013, 5, 24, tzinfo=UTC),
        region="us-east-1",
        access_key_id="AKIAIOSFODNN7EXAMPLE",
        secret_access_key="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    )
    assert signed["authorization"] == (
        "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, "
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, "
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    )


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


def test_a_missing_copy_says_so_and_leaves_nothing(r2: FakeR2, own_temp: Path) -> None:
    with (
        pytest.raises(StorageError, match="the stored copy is missing"),
        R2Storage(r2.settings()).local_copy(raw_key(BRAIN, SHA)),
    ):
        pass
    assert left_in(own_temp) == []


@pytest.mark.parametrize("key", ["", "/etc/passwd", "../x", "a/../../x", "a//b", "a b", "a?b"])
def test_a_key_that_is_not_plain_is_refused_before_any_call(r2: FakeR2, key: str) -> None:
    store = R2Storage(r2.settings())
    with pytest.raises(StorageError):
        store.put_text(key, "Örnek")
    with pytest.raises(StorageError), store.local_copy(key):
        pass
    assert r2.seen == []


def test_a_wrong_key_writes_nothing(r2: FakeR2) -> None:
    store = R2Storage(r2.settings(secret="ornek-wrong"))
    with pytest.raises(StorageError, match="R2 answered 403 to a write"):
        store.put_text(text_key(BRAIN, RECORD, SHA), "Örnek")
    with pytest.raises(StorageError, match="R2 answered 403 to a read"):
        R2Storage(r2.settings(secret="ornek-wrong")).local_copy(raw_key(BRAIN, SHA)).__enter__()
    assert r2.objects == {}


def test_an_upload_cut_off_halfway_leaves_nothing_under_the_key(r2: FakeR2) -> None:
    store = R2Storage(r2.settings())
    key = text_key(BRAIN, RECORD, SHA)
    r2.cut_next_put = True
    with pytest.raises(StorageError, match="the call broke off|did not confirm the write"):
        store.put_text(key, "Örnek " * 10_000)
    assert key not in r2.objects
    store.put_text(key, "Örnek")  # the next one goes through
    assert r2.objects[key] == "Örnek".encode()


def test_r2_that_does_not_answer_is_a_storage_error(own_temp: Path) -> None:
    gone = R2Settings(
        endpoint="http://127.0.0.1:9", bucket=BUCKET, access_key_id="k", secret_access_key="s"
    )
    with pytest.raises(StorageError, match="R2 could not be reached"):
        R2Storage(gone).put_text(text_key(BRAIN, RECORD, SHA), "Örnek")
    with pytest.raises(StorageError, match="R2 could not be reached"):
        R2Storage(gone).local_copy(raw_key(BRAIN, SHA)).__enter__()
    assert left_in(own_temp) == []


# ---------- settings ----------


def test_no_r2_setting_means_the_folder_on_a_laptop() -> None:
    settings = read_settings(URL)
    assert settings.r2 is None
    store, where = runner.storage_for(settings)
    assert isinstance(store, LocalStorage)
    assert where == str(settings.storage_dir)


def test_all_four_settings_mean_r2_and_the_secret_is_never_printed() -> None:
    settings = read_settings({**URL, **R2_ENV, "HQ_ENV": "production"})
    assert settings.r2 == R2Settings(
        endpoint=EU,
        bucket="hq-files",
        access_key_id="ornek-key-id",
        secret_access_key="ornek-secret-not-real",
    )
    assert "ornek-secret-not-real" not in repr(settings)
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
    ],
)
def test_r2_settings_that_are_not_right_stop_the_runner_in_production(
    changed: dict[str, str], words: str
) -> None:
    with pytest.raises(SettingsError, match=words):
        read_settings({**URL, **R2_ENV, **changed, "HQ_ENV": "production"})


def test_off_production_only_a_local_stand_in_may_be_plain_http() -> None:
    local = read_settings({**URL, **R2_ENV, "R2_ENDPOINT": "http://127.0.0.1:9000"})
    assert local.r2 is not None and local.r2.endpoint == "http://127.0.0.1:9000"
    with pytest.raises(SettingsError, match="R2_ENDPOINT"):
        read_settings({**URL, **R2_ENV, "R2_ENDPOINT": "http://r2.example.com"})


# ---------- the reading child ----------


def test_the_child_reads_the_downloaded_copy_with_no_r2_setting_and_no_network(
    r2: FakeR2, own_temp: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name, value in {**R2_ENV, "R2_ENDPOINT": r2.endpoint}.items():
        monkeypatch.setenv(name, value)
    store = R2Storage(r2.settings())
    key = raw_key(BRAIN, SHA)
    r2.objects[key] = "Örnek Rapor\n\nÖrnek A.Ş. İzmir'de yeni bir depo açtı.\n".encode()

    async def go() -> object:
        async with runner._copy_of(store, key) as path:
            return await read_in_child(
                path,
                mime="text/plain",
                name="örnek.txt",
                file_date=None,
                limits=ReadLimits(timeout_seconds=30),
                command=(sys.executable, "-I", "-X", "utf8", str(FAKE_CHILD), "tells"),
            )

    found = asyncio.run(go())
    assert isinstance(found, Reading), found
    assert found.title is not None
    env_part, net_part = found.title.removeprefix("env=").split(" net=")
    names = set(ast.literal_eval(env_part))
    assert not any(name.startswith("R2_") for name in names)
    assert names <= {"LC_CTYPE"}  # what Python itself may set: nothing of the runner's
    if sys.platform.startswith("linux"):
        assert net_part == "refused"
    assert left_in(own_temp) == []  # the copy and the reading folder are gone


class SlowStore:
    """A store whose download takes a while, to cancel a read while the copy is coming."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder

    @contextlib.contextmanager
    def local_copy(self, key: str) -> Iterator[Path]:
        time.sleep(0.5)
        path = self.folder / "raw"
        path.write_bytes("Örnek".encode())
        try:
            yield path
        finally:
            path.unlink()

    def put_text(self, key: str, text: str) -> None:
        raise AssertionError("not used")

    def put_file(self, key: str, source: Path) -> None:
        raise AssertionError("not used")


def test_a_read_cancelled_while_the_copy_comes_leaves_no_copy(tmp_path: Path) -> None:
    store = SlowStore(tmp_path)

    async def go() -> None:
        async def read() -> None:
            async with runner._copy_of(store, "brains/x/raw/y"):
                raise AssertionError("cancelled before the copy was there")

        job = asyncio.create_task(read())
        await asyncio.sleep(0.1)
        job.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await job
        await asyncio.sleep(1.0)  # the download's thread finishes, then removes its copy

    asyncio.run(go())
    assert not (tmp_path / "raw").exists()


def test_a_copy_a_killed_runner_left_is_removed_at_the_next_start(own_temp: Path) -> None:
    left = Path(tempfile.mkdtemp(prefix=READ_FOLDER_PREFIX))
    (left / "raw").write_bytes("Örnek".encode())
    assert clear_stale_folders(older_than_seconds=0) == 1
    assert left_in(own_temp) == []


def test_the_runner_settings_type_still_takes_a_folder() -> None:
    assert RunnerSettings(database_url="x", storage_dir=Path("/srv")).r2 is None
