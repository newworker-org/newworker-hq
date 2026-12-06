import socket
from collections.abc import Iterator
from typing import Any

import pytest


@pytest.fixture
def no_network(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """Fails the test when anything opens a socket or looks up a host name.

    Every try is written down first, so code that swallows the error is still caught.
    """
    tries: list[str] = []

    def blocked(what: str) -> Any:
        def refuse(*args: Any, **kwargs: Any) -> None:
            tries.append(what)
            raise AssertionError(f"the reader tried to use the network: {what}")

        return refuse

    monkeypatch.setattr(socket.socket, "__init__", blocked("a socket was opened"))
    monkeypatch.setattr(socket, "create_connection", blocked("a connection was started"))
    monkeypatch.setattr(socket, "getaddrinfo", blocked("a host name was looked up"))
    yield tries
    assert tries == []


@pytest.fixture(scope="session")
def ornek_ci_archive(tmp_path_factory: pytest.TempPathFactory) -> Any:
    """The CI test archive (seed 1), made once for the whole run: (folder, manifest).

    Later jobs read `manifest.files`, `manifest.facts` and `manifest.pii`; see
    `tools/ornek_archive/manifest.py`.
    """
    from ornek_archive import make

    out = tmp_path_factory.mktemp("ornek-ci") / "archive"
    manifest = make(out, "ci", 1, None, 1)
    return out, manifest
