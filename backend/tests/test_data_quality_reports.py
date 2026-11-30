"""Report shape for the data-quality checks (SNOV-346).

The workflow publishes these reports, and a reader acts on them. A report that
says PASS when something failed, or that drops the sample IDs, is worse than no
report, so the rendering is tested directly.
"""
from __future__ import annotations

import json

from app.core.data_quality import (
    CheckResult,
    Report,
    report_to_dict,
    report_to_markdown,
)


def _report(*results: CheckResult) -> Report:
    report = Report(environment="staging", generated_at="2026-11-30T03:00:00+00:00")
    report.results.extend(results)
    return report


def _pass(name: str) -> CheckResult:
    return CheckResult(name=name, description=f"{name} description")


def test_passing_report_is_marked_pass_in_json_and_markdown() -> None:
    report = _report(_pass("a"), _pass("b"))

    body = report_to_dict(report)
    assert body["passed"] is True
    assert body["summary"] == {"total": 2, "failed": 0}
    assert report_to_markdown(report).splitlines()[0] == "# Data-quality report: PASS"


def test_failing_report_is_marked_fail_and_lists_samples() -> None:
    failing = CheckResult(
        name="audit_entries_resolve_to_a_principal",
        description="audit",
        violations=2,
        samples=("audit_logs:abc", "audit_logs:def"),
    )
    report = _report(_pass("a"), failing)

    body = report_to_dict(report)
    assert body["passed"] is False
    assert body["summary"] == {"total": 2, "failed": 1}
    failed_entry = next(c for c in body["checks"] if c["name"] == failing.name)
    assert failed_entry["samples"] == ["audit_logs:abc", "audit_logs:def"]
    assert failed_entry["violations"] == 2

    markdown = report_to_markdown(report)
    assert markdown.splitlines()[0] == "# Data-quality report: FAIL"
    assert "`audit_logs:abc`" in markdown
    assert "**fail**" in markdown


def test_a_check_that_could_not_run_counts_as_a_failure() -> None:
    errored = CheckResult(
        name="broken",
        description="x",
        error="OperationalError while running the check",
    )
    report = _report(errored)

    assert report.passed is False
    assert report_to_dict(report)["checks"][0]["error"].startswith("OperationalError")
    assert "error: OperationalError" in report_to_markdown(report)


def test_json_report_round_trips() -> None:
    report = _report(_pass("a"))
    encoded = json.dumps(report_to_dict(report))
    assert json.loads(encoded)["environment"] == "staging"


def test_no_sample_is_hidden_by_the_markdown_renderer() -> None:
    samples = tuple(f"employees:{i:02d}" for i in range(10))
    report = _report(CheckResult(name="many", description="x", violations=10, samples=samples))
    markdown = report_to_markdown(report)
    for sample in samples:
        assert f"`{sample}`" in markdown
