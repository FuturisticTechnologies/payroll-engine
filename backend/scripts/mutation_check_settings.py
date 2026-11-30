"""Mutation check for the settings validation pack (SNOV-334).

Acceptance criterion: every validator has a test that fails when it is removed.
This script proves that. It applies one mutation at a time to
`app/core/config.py`, runs `tests/test_settings.py`, and expects the run to fail.
A mutant that still passes means no test guards that validator, and the script
exits 1.

It works on a temporary copy of `backend/`, so the real source tree is never
modified. Run from `backend/`:

    python scripts/mutation_check_settings.py
"""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
CONFIG = Path("app/core/config.py")
PACK = ["tests/test_settings.py"]

STRIP_AND_FILTER = '[o.strip() for o in self.app_cors_origins.split(",") if o.strip()]'

# (description, exact text to replace, replacement). Each `old` must occur once.
MUTANTS: list[tuple[str, str, str]] = [
    (
        "secret key minimum length removed",
        "        min_length=32,\n",
        "",
    ),
    (
        "production placeholder check removed",
        'if env == "production" and v.startswith("change-me"):',
        "if False:",
    ),
    (
        "placeholder check widened to every environment",
        'if env == "production" and v.startswith("change-me"):',
        'if v.startswith("change-me"):',
    ),
    (
        "environment literal replaced with plain str",
        'Environment = Literal["development", "staging", "production", "test"]',
        "Environment = str",
    ),
    (
        "admin password minimum length removed",
        "        min_length=8,\n",
        "",
    ),
    (
        "CORS origins not stripped",
        STRIP_AND_FILTER,
        '[o for o in self.app_cors_origins.split(",") if o.strip()]',
    ),
    (
        "CORS empty origins not filtered",
        STRIP_AND_FILTER,
        '[o.strip() for o in self.app_cors_origins.split(",")]',
    ),
    (
        "settings cache removed",
        "@lru_cache\n",
        "",
    ),
]


def _run_pack(root: Path) -> int:
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            *PACK,
            "-q",
            "-p",
            "no:warnings",
            "-p",
            "no:cacheprovider",
        ],
        cwd=root,
        capture_output=True,
        text=True,
        timeout=300,
    )
    return result.returncode


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "backend"
        shutil.copytree(
            BACKEND,
            work,
            ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache", "*.db"),
        )
        target = work / CONFIG
        original = target.read_text(encoding="utf-8").replace("\r\n", "\n")

        if _run_pack(work) != 0:
            print("BASELINE FAILED: the unmutated settings pack is red. Fix that first.")
            return 1

        survivors: list[str] = []
        for description, old, new in MUTANTS:
            occurrences = original.count(old)
            if occurrences != 1:
                print(f"SETUP ERROR  {description}: expected 1 match, found {occurrences}")
                survivors.append(description)
                continue

            target.write_text(original.replace(old, new, 1), encoding="utf-8")
            caught = _run_pack(work) != 0
            print(f"{'CAUGHT  ' if caught else 'SURVIVED'}  {description}")
            if not caught:
                survivors.append(description)

        target.write_text(original, encoding="utf-8")

    if survivors:
        print(f"\n{len(survivors)} mutant(s) not caught by any test:")
        for description in survivors:
            print(f"  - {description}")
        return 1

    print(f"\nAll {len(MUTANTS)} mutants caught.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
