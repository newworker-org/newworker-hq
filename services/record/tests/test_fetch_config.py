"""config/fetch.yaml: the shipped file is valid and says what the brief says; a wrong value stops
the start; the two hosts we always refuse cannot be taken off the list."""

from pathlib import Path

import pytest

from record_service.fetching.config import (
    DEFAULT_NEVER,
    DEFAULT_USER_AGENT,
    FetchConfig,
    FetchConfigError,
    load,
    parse,
)
from record_service.settings import repository_root


def test_the_shipped_file_is_valid_and_matches_the_built_in_values() -> None:
    root = repository_root()
    assert root is not None
    shipped = load(root / "config" / "fetch.yaml")
    assert shipped == FetchConfig()
    assert shipped.user_agent == DEFAULT_USER_AGENT
    assert {"linkedin.com", "instagram.com"} <= set(shipped.never_hosts)
    assert (shipped.host_pause, shipped.max_redirects) == (2.0, 5)


def test_no_file_means_the_built_in_values_and_the_same_never_list(tmp_path: Path) -> None:
    assert load(None) == load(tmp_path / "yok.yaml") == FetchConfig()


def test_a_file_may_add_hosts_but_not_remove_the_two() -> None:
    got = parse({"never_hosts": ["Ornek-Sosyal.test", "facebook.com."]})
    assert got.never_hosts == tuple(sorted({*DEFAULT_NEVER, "ornek-sosyal.test", "facebook.com"}))
    assert parse({"never_hosts": []}).never_hosts == tuple(sorted(DEFAULT_NEVER))


@pytest.mark.parametrize(
    "raw",
    [
        {"host_pause": -1}, {"host_pause": "2"}, {"max_redirects": 99}, {"html_max_bytes": 5},
        {"user_agent": "Mozilla/5.0"}, {"user_agent": "newworker-fetcher/1.0"},
        {"never_hosts": "linkedin.com"}, {"connect_timeout": True},
    ],
)  # fmt: skip
def test_a_wrong_value_stops_the_start_with_a_plain_message(raw: dict[str, object]) -> None:
    with pytest.raises(FetchConfigError):
        parse(raw)


def test_a_file_that_is_not_settings_is_refused(tmp_path: Path) -> None:
    path = tmp_path / "fetch.yaml"
    path.write_text("- a\n- b\n", encoding="utf-8")
    with pytest.raises(FetchConfigError):
        load(path)
