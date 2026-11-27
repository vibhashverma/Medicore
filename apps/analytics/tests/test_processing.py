from pathlib import Path

import pytest

from app import processing as p

SAMPLES = Path(__file__).resolve().parent.parent / "sample_data"


def test_lab_sample_dataset_validation_and_report():
    rows = p.read_rows((SAMPLES / "labs_sample.csv").read_text(), "csv", p.LAB_REQUIRED)
    res = p.process_lab_rows(rows)
    reasons = {r.reason for r in res.rejected}
    assert reasons == {"missing_value", "malformed_value", "invalid_unit", "unknown_analyte", "invalid_reference_range", "result_before_collection"}
    assert len(res.valid) == 4
    glu = next(v for v in res.valid if v["order_id"] == "L-1002")
    assert glu["converted"] is True and glu["unit"] == "mg/dL" and glu["value"] == pytest.approx(104.4928, rel=1e-4)
    report = p.lab_report(res)
    assert report["total_rows"] == 10 and report["valid_rows"] == 4 and report["rejected_rows"] == 6
    chol = next(a for a in report["analytes"] if a["analyte"] == "CHOL")
    assert chol["outside_reference_count"] == 1  # an operational count, not a clinical interpretation
    assert report["median_turnaround_minutes"] is not None


def test_missing_required_columns_is_a_dataset_error():
    with pytest.raises(p.DatasetError, match="Missing required columns: unit"):
        p.read_rows("order_id,analyte,value\n1,GLU,5\n", "csv", p.LAB_REQUIRED)


@pytest.mark.parametrize("content", ["not json", '{"rows": 5}', "[1,2]"])
def test_bad_json_is_rejected(content):
    with pytest.raises(p.DatasetError):
        p.read_rows(content, "json", p.LAB_REQUIRED)


def test_nan_and_infinity_values_are_malformed_not_crashes():
    res = p.process_lab_rows([{"order_id": "1", "analyte": "GLU", "value": "nan", "unit": "mg/dL"},
                              {"order_id": "2", "analyte": "GLU", "value": "inf", "unit": "mg/dL"},
                              {"order_id": "3", "analyte": "GLU", "value": "1e999", "unit": "mg/dL"}])
    assert [r.reason for r in res.rejected] == ["malformed_value"] * 3


def test_implausible_value_rejected():
    res = p.process_lab_rows([{"order_id": "1", "analyte": "K", "value": "900", "unit": "mmol/L"}])
    assert res.rejected[0].reason == "implausible_value"


def test_appointment_sample_report():
    rows = p.read_rows((SAMPLES / "appointments_sample.json").read_text(), "json", p.APPT_REQUIRED)
    res = p.process_appointment_rows(rows)
    assert {r.reason for r in res.rejected} == {"end_not_after_start", "invalid_status"}
    rep = p.appointment_report(res)
    p1 = next(x for x in rep["providers"] if x["provider_id"] == "P1")
    assert p1["no_show_rate"] == pytest.approx(1 / 3, abs=1e-3) and p1["cancelled"] == 1
    assert p1["booked_minutes"] == 60  # cancelled excluded
    assert p1["avg_wait_minutes"] == 15


def test_stats_helpers():
    assert p.percentile([1, 2, 3, 4], 0.5) == 2.5
    assert p.percentile([], 0.5) is None
    assert p.wait_stats([])["mean"] is None
    assert p.suppress_small({"a": 4, "b": 5}) == {"a": None, "b": 5}
    assert [p.age_band(a) for a in (5, 18, 40, 65)] == ["0-17", "18-39", "40-64", "65+"]
