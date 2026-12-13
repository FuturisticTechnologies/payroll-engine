"""Fail CI when the backend test count differs from the agreed baseline (SNOV-358).

The ticket's acceptance criterion is "same test count". This makes a silent
drop, such as a skipped module, a broken collection, or a deleted file, fail
the build instead of passing with fewer tests.
"""
import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def main() -> int:
    report = Path(sys.argv[1])
    expected = int(Path("tests/EXPECTED_TEST_COUNT").read_text().strip())
    root = ET.parse(report).getroot()
    suites = root.findall("testsuite") if root.tag == "testsuites" else [root]
    actual = sum(int(s.get("tests", "0")) for s in suites)
    if actual != expected:
        print(f"Test count is {actual}, expected {expected}. Update EXPECTED_TEST_COUNT only if the change is deliberate.")
        return 1
    print(f"Test count {actual} matches the baseline.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())