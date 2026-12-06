"""HQ_RECORD_WORKERS: which workers' tasks a runner takes."""

import pytest

from record_service.settings import SettingsError, read_settings

URL = {"RECORD_DATABASE_URL": "postgres://ornek:ornek@localhost/ornek"}


@pytest.mark.parametrize(
    ("given", "workers"),
    [
        (None, ("parser", "fetcher")),
        ("", ("parser", "fetcher")),
        ("parser,fetcher", ("parser", "fetcher")),
        ("parser", ("parser",)),
        (" fetcher , parser ", ("fetcher", "parser")),
    ],
)
def test_the_workers_a_runner_takes(given: str | None, workers: tuple[str, ...]) -> None:
    env = dict(URL) if given is None else {**URL, "HQ_RECORD_WORKERS": given}
    assert read_settings(env).workers == workers


@pytest.mark.parametrize(
    "given", ["sorter", "parser,sorter", "parser,parser", ",", "parser;fetcher"]
)
def test_any_other_workers_stop_the_start(given: str) -> None:
    with pytest.raises(SettingsError, match="HQ_RECORD_WORKERS"):
        read_settings({**URL, "HQ_RECORD_WORKERS": given})
