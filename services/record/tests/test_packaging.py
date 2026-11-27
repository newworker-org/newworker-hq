"""Package hygiene: every package from outside is installed from a ready-made wheel only."""

import os
import subprocess
import sys
import tomllib
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
OURS = "record-service"


def test_every_locked_package_ships_a_wheel_and_may_not_be_built() -> None:
    settings = tomllib.loads((PROJECT / "pyproject.toml").read_text())["tool"]["uv"]
    locked = tomllib.loads((PROJECT / "uv.lock").read_text())["package"]
    outside = [package for package in locked if package["name"] != OURS]

    never_built = set(settings["no-build-package"])
    missing = sorted(package["name"] for package in outside if package["name"] not in never_built)
    assert missing == [], f"add these names to no-build-package in pyproject.toml: {missing}"

    no_wheel = sorted(package["name"] for package in outside if not package.get("wheels"))
    assert no_wheel == [], f"these packages ship no wheel and would run their own code: {no_wheel}"


def test_the_service_itself_is_linked_not_copied() -> None:
    locked = tomllib.loads((PROJECT / "uv.lock").read_text())["package"]
    ours = next(package for package in locked if package["name"] == OURS)
    assert ours["source"] == {"editable": "."}


def test_the_command_for_people_runs_from_any_folder(tmp_path: Path) -> None:
    note = tmp_path / "örnek.txt"
    note.write_text("Örnek kısa not.", encoding="utf-8")
    env = {key: value for key, value in os.environ.items() if key != "PYTHONPATH"}
    done = subprocess.run(
        [sys.executable, "-m", "record_service.reader", str(note)],
        cwd=tmp_path,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert done.returncode == 0, done.stderr
    assert "State      read" in done.stdout
