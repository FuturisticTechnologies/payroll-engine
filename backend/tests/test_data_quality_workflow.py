"""The data-quality workflow must keep its schedule and its failure behaviour (SNOV-346).

A workflow that silently stops running, or that stops failing on a violation,
leaves the tenancy checks in place on paper only. These tests pin the properties
the acceptance criteria rely on. The YAML is parsed, not matched as text, so
formatting changes do not break them.
"""
from __future__ import annotations

from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "data-quality.yml"


@pytest.fixture(scope="module")
def workflow() -> dict:
    if not WORKFLOW.exists():
        pytest.skip("workflow file not present in this checkout")
    # PyYAML reads the bare key `on` as the boolean True.
    document = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    document["on"] = document.pop(True, document.get("on"))
    return document


def _steps(workflow: dict) -> list[dict]:
    return workflow["jobs"]["data-quality"]["steps"]


def _run_text(workflow: dict) -> str:
    return "\n".join(step.get("run", "") for step in _steps(workflow))


def test_runs_on_a_daily_schedule(workflow: dict) -> None:
    crons = [entry["cron"] for entry in workflow["on"]["schedule"]]
    assert crons, "no schedule: the checks would only run when someone remembers"


def test_can_be_started_by_hand(workflow: dict) -> None:
    assert "workflow_dispatch" in workflow["on"]


def test_runs_the_checks_script(workflow: dict) -> None:
    assert "scripts/run_data_quality.py" in _run_text(workflow)


def test_fails_the_run_on_a_violation(workflow: dict) -> None:
    """No `continue-on-error` and no `|| true` on the checks step."""
    run_step = next(step for step in _steps(workflow) if step.get("id") == "run")
    assert not run_step.get("continue-on-error", False)
    assert "|| true" not in run_step["run"]


def test_publishes_reports_even_when_checks_fail(workflow: dict) -> None:
    upload = next(step for step in _steps(workflow) if "upload-artifact" in step.get("uses", ""))
    assert upload.get("if") == "always()"


def test_never_applies_migrations_to_a_real_environment(workflow: dict) -> None:
    migrate = next(
        step for step in _steps(workflow) if step.get("name", "").startswith("Apply migrations")
    )
    assert "DQ_SECRET_URL" in migrate["if"]
    assert migrate["if"].strip().endswith("== ''")


def test_runs_never_overlap_on_one_database(workflow: dict) -> None:
    """A concurrency group queues runs. cancel-in-progress must stay off, or a
    cancelled run leaves a half-written report that looks like a finished one."""
    concurrency = workflow.get("concurrency")
    assert concurrency is not None, "no concurrency group: scheduled runs could overlap"
    assert concurrency["group"].startswith("data-quality-")
    assert concurrency["cancel-in-progress"] is False

