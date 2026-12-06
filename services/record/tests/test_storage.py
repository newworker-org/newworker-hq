"""The storage seam: plain keys, the layout both services share, nothing outside the store."""

import os
from pathlib import Path

import pytest

from record_service.settings import SettingsError, load_env_file, read_settings, repository_root
from record_service.storage import LocalStorage, StorageError, check_key, raw_key, text_key, up_key

BRAIN = "00000000-0000-4000-8000-00000000000a"
RECORD = "00000000-0000-4000-8000-0000000000b1"
SHA = "ab" * 32


def test_the_layout_is_the_one_the_access_service_writes() -> None:
    # services/access/test/storage-keys.test.ts checks the same two lines.
    assert raw_key(BRAIN, SHA) == f"brains/{BRAIN}/raw/{SHA}"
    assert text_key(BRAIN, RECORD, SHA) == f"brains/{BRAIN}/text/{RECORD}/{SHA}.txt"
    assert up_key(BRAIN, RECORD) == f"brains/{BRAIN}/up/{RECORD}"


@pytest.mark.parametrize(
    "key",
    [
        "",
        "/etc/passwd",
        "../x",
        "a/../../x",
        "a//b",
        "a/./b",
        "a\\b",
        "a/b\x00",
        "ö/x",
        "a b",
        "a/b\n",
        "a\n/b",
        "\n",
    ],
)
def test_a_key_that_is_not_plain_is_refused(key: str) -> None:
    with pytest.raises(StorageError):
        check_key(key)


def test_keys_take_only_ids() -> None:
    with pytest.raises(StorageError):
        raw_key("../..", SHA)
    with pytest.raises(StorageError):
        text_key(BRAIN, "örnek", SHA)
    with pytest.raises(StorageError):
        text_key(BRAIN, RECORD, "örnek")
    with pytest.raises(StorageError):
        up_key(BRAIN, "../x")
    with pytest.raises(StorageError):
        raw_key(BRAIN + "\n", SHA)
    with pytest.raises(StorageError):
        raw_key(BRAIN, SHA + "\n")


def test_text_is_kept_whole_and_read_back(tmp_path: Path) -> None:
    store = LocalStorage(tmp_path)
    store.put_text(text_key(BRAIN, RECORD, SHA), "Örnek metin 🙂\nikinci satır")
    with store.local_copy(text_key(BRAIN, RECORD, SHA)) as path:
        assert path.read_text(encoding="utf-8") == "Örnek metin 🙂\nikinci satır"
    assert [p.name for p in path.parent.iterdir()] == [f"{SHA}.txt"]  # no part left behind


def test_a_file_is_copied_in(tmp_path: Path) -> None:
    source = tmp_path / "örnek.pdf"
    source.write_bytes(b"%PDF-1.7 \x00\x01 \xff")
    store = LocalStorage(tmp_path / "store")
    store.put_file(raw_key(BRAIN, SHA), source)
    with store.local_copy(raw_key(BRAIN, SHA)) as path:
        assert path.read_bytes() == source.read_bytes()


def test_a_missing_copy_says_so(tmp_path: Path) -> None:
    with (
        pytest.raises(StorageError, match="the stored copy is missing"),
        LocalStorage(tmp_path).local_copy(raw_key(BRAIN, SHA)),
    ):
        pass


def test_a_link_out_of_the_store_is_refused(tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / SHA).write_text("Örnek gizli", encoding="utf-8")
    store = tmp_path / "store"
    (store / "brains" / BRAIN).mkdir(parents=True)
    os.symlink(outside, store / "brains" / BRAIN / "raw")
    with (
        pytest.raises(StorageError, match="leads out of the store"),
        LocalStorage(store).local_copy(raw_key(BRAIN, SHA)),
    ):
        pass


def test_settings_defaults_and_storage_dir_from_the_repository_root() -> None:
    settings = read_settings({"RECORD_DATABASE_URL": "postgres://hq_record:x@localhost/hq"})
    root = repository_root()
    assert root is not None
    assert settings.storage_dir == (root / ".storage").resolve()
    assert settings.read.timeout_seconds == 150
    assert settings.read.memory_bytes == 1536 * 1024**2
    assert settings.lease_seconds == 60
    assert settings.max_attempts == 3


def test_settings_that_cannot_be_read_stop_the_runner() -> None:
    with pytest.raises(SettingsError, match="RECORD_DATABASE_URL"):
        read_settings({})
    url = {"RECORD_DATABASE_URL": "postgres://hq_record:x@localhost/hq"}
    with pytest.raises(SettingsError, match="HQ_READ_TIMEOUT_SECONDS"):
        read_settings({**url, "HQ_READ_TIMEOUT_SECONDS": "soon"})
    with pytest.raises(SettingsError, match="HQ_RECORD_LEASE_SECONDS"):
        read_settings({**url, "HQ_RECORD_LEASE_SECONDS": "5"})
    with pytest.raises(SettingsError, match="HQ_READ_MEMORY_MB"):
        read_settings({**url, "HQ_READ_MEMORY_MB": "10"})
    assert read_settings({**url, "STORAGE_DIR": "/srv/hq-files"}).storage_dir == Path(
        "/srv/hq-files"
    )


def test_the_env_file_fills_in_what_is_not_set(tmp_path: Path) -> None:
    file = tmp_path / ".env"
    file.write_text(
        "# Örnek\nRECORD_DATABASE_URL=postgres://hq_record:hq_record@localhost:54329/hq\n"
        'STORAGE_DIR="./örnek dosyalar"\nHQ_READ_MEMORY_MB=512 # less\nHQ_ENV=production\n',
        encoding="utf-8",
    )
    env = {"HQ_ENV": "development"}
    load_env_file(env, file)
    assert env == {
        "HQ_ENV": "development",
        "RECORD_DATABASE_URL": "postgres://hq_record:hq_record@localhost:54329/hq",
        "STORAGE_DIR": "./örnek dosyalar",
        "HQ_READ_MEMORY_MB": "512",
    }
