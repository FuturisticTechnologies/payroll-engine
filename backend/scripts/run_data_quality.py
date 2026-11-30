"""Run the tenant-isolation data-quality checks against any database (SNOV-346).

Usage, from ``backend/``:

    python scripts/run_data_quality.py --url postgresql+psycopg2://... \
        --environment staging --json report.json --markdown report.md

Exit codes:

* 0: every check passed.
* 1: at least one check found violations or could not run.
* 2: the connection cannot see every row (not a privileged role). Nothing was
  checked, so this is not a pass.

``--url`` defaults to ``DATABASE_URL_SYNC`` from the environment, so the same
command works locally, in CI, and in a scheduled job.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from app.core.config import get_settings
from app.core.data_quality import (
    PrivilegeError,
    report_to_dict,
    report_to_markdown,
    run_checks,
)
from sqlalchemy import create_engine

EXIT_PASSED = 0
EXIT_FAILED = 1
EXIT_NOT_PRIVILEGED = 2


def _parse_args(argv: list[str] | None) -> argparse.Namespace:
    settings = get_settings()
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--url",
        default=settings.database_url_sync,
        help="Synchronous SQLAlchemy URL. Defaults to DATABASE_URL_SYNC.",
    )
    parser.add_argument(
        "--environment",
        default=settings.app_env,
        help="Label written into the report, for example staging or production.",
    )
    parser.add_argument("--json", dest="json_path", type=Path, help="Write the JSON report here.")
    parser.add_argument(
        "--markdown", dest="markdown_path", type=Path, help="Write the Markdown report here."
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    engine = create_engine(args.url, future=True)
    try:
        with engine.connect() as connection:
            report = run_checks(connection, environment=args.environment)
    except PrivilegeError as exc:
        print(f"NOT PRIVILEGED: {exc}", file=sys.stderr)
        return EXIT_NOT_PRIVILEGED
    finally:
        engine.dispose()

    if args.json_path:
        args.json_path.write_text(json.dumps(report_to_dict(report), indent=2), encoding="utf-8")
    if args.markdown_path:
        args.markdown_path.write_text(report_to_markdown(report), encoding="utf-8")

    for result in report.results:
        verdict = "PASS" if result.passed else "FAIL"
        detail = result.error or (f"{result.violations} violation(s)" if result.violations else "")
        print(f"{verdict}  {result.name}  {detail}".rstrip())
        for sample in result.samples:
            print(f"        {sample}")

    failed = len(report.failed)
    print(f"\n{len(report.results) - failed} passed, {failed} failed ({args.environment})")
    return EXIT_PASSED if report.passed else EXIT_FAILED


if __name__ == "__main__":
    sys.exit(main())
