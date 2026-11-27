"""For every test folder here (tests/ and tests_db/)."""

import os
import subprocess
import sys

import pytest

from record_service.reading.isolate import READER_IDS, own_users


def pytest_sessionstart(session: pytest.Session) -> None:
    """Run as root, the runner's child reads each file as its own user (reading/child.py).
    That user must be able to load this checkout's code, or every read fails. Say so once,
    plainly, instead of failing a hundred tests."""
    if not own_users():
        return
    uid = gid = READER_IDS[0]
    try:
        loads = (
            subprocess.run(
                [sys.executable, "-I", "-c", "import record_service.reader"],
                user=uid,
                group=gid,
                extra_groups=[],
                capture_output=True,
                cwd="/",
                env={},
                check=False,
            ).returncode
            == 0
        )
    except OSError:  # it cannot even start this checkout's Python
        loads = False
    if not loads:
        pytest.exit(
            f"These tests run as root, so each reading child reads as a uid of its own (such "
            f"as {uid}), and that user cannot load the code in this checkout "
            f"({os.path.dirname(sys.executable)}). Make "
            "every folder above it enterable by others (chmod o+x), or run the tests as a "
            "plain user.",
            returncode=4,
        )
