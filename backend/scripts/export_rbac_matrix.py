"""Export the RBAC matrix as compliance evidence (SNOV-359).

Usage, from ``backend/``:

    python scripts/export_rbac_matrix.py            # rewrite the committed document
    python scripts/export_rbac_matrix.py --check    # exit 1 if it is out of date

The Markdown document is the one the client's security reviewer reads. It is
produced from the catalog, so it cannot drift from the code without this script
noticing. ``--check`` is what CI runs.

Exit codes: 0 on success, 1 when ``--check`` finds the document is stale, or the
catalog itself has drift (the document would otherwise certify a broken matrix).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

# Run as a script from any directory: make ``app`` importable.
_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

from app.core.rbac_matrix import as_table, catalog_drift, render_markdown  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_MARKDOWN = REPO_ROOT / "docs" / "handbook" / "rbac-matrix.md"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--markdown", type=Path, default=DEFAULT_MARKDOWN)
    parser.add_argument(
        "--json", dest="json_path", type=Path, help="Also write the matrix as JSON."
    )
    parser.add_argument("--check", action="store_true", help="Compare, do not write.")
    args = parser.parse_args(argv)

    problems = catalog_drift()
    if problems:
        print("catalog has drift; refusing to export:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1

    document = render_markdown()

    if args.check:
        committed = args.markdown.read_text(encoding="utf-8") if args.markdown.exists() else ""
        if committed != document:
            print(f"{args.markdown} is out of date. Run: make rbac-matrix", file=sys.stderr)
            return 1
        print(f"{args.markdown} is up to date")
    else:
        args.markdown.parent.mkdir(parents=True, exist_ok=True)
        args.markdown.write_text(document, encoding="utf-8", newline="\n")
        print(f"wrote {args.markdown}")

    if args.json_path and not args.check:
        args.json_path.write_text(json.dumps(as_table(), indent=2) + "\n", encoding="utf-8")
        print(f"wrote {args.json_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
