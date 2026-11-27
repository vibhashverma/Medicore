from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import main

TOKEN = "unit-test-service-token-0123456789abcdef"
H = {"X-Service-Token": TOKEN}
SAMPLES = Path(__file__).resolve().parent.parent / "sample_data"


def dt(day, h, m=0):
    return datetime(2026, 3, day, h, m, tzinfo=timezone.utc)


class FakeRepo:
    def appointments(self, start, end):
        return [
            {"provider_id": "P1", "status": "completed", "start_at": dt(2, 14), "end_at": dt(2, 14, 30), "checked_in_at": dt(2, 13, 50), "encounter_started_at": dt(2, 14, 5)},
            {"provider_id": "P1", "status": "cancelled", "start_at": dt(2, 15), "end_at": dt(2, 15, 30), "checked_in_at": None, "encounter_started_at": None},
            {"provider_id": "P1", "status": "completed", "start_at": dt(3, 14), "end_at": dt(3, 15), "checked_in_at": dt(3, 14), "encounter_started_at": dt(3, 14, 45)},
        ]

    def provider_hours(self):  # Mon 2026-03-02 is weekday 1 in our Sun=0 scheme
        return [{"provider_id": "P1", "timezone": "UTC", "weekday": 1, "start_time": time(9), "end_time": time(17)},
                {"provider_id": "P1", "timezone": "UTC", "weekday": 2, "start_time": time(9), "end_time": time(17)}]

    def lab_orders(self, start, end):
        return [{"test_code": "GLU", "ordered_at": dt(2, 8), "validated_at": dt(2, 9)}, {"test_code": "GLU", "ordered_at": dt(2, 8), "validated_at": dt(2, 10)},
                {"test_code": "HGB", "ordered_at": dt(2, 8), "validated_at": None}]

    def patients(self):
        ps = [{"date_of_birth": date(1980, 1, 1), "sex": "female", "status": "active"}] * 6
        return ps + [{"date_of_birth": date(2015, 1, 1), "sex": "male", "status": "active"}] * 2

    def ping(self):
        pass


class BrokenRepo(FakeRepo):
    def appointments(self, *a):
        raise RuntimeError("connection refused host=10.1.1.1 password=hunter2")

    def ping(self):
        raise RuntimeError("down")


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("SERVICE_TOKEN", TOKEN)
    main.app.dependency_overrides[main.get_repo] = lambda: FakeRepo()
    yield
    main.app.dependency_overrides.clear()


client = TestClient(main.app, raise_server_exceptions=False)


def test_requires_service_token():
    assert client.get("/v1/reports/population").status_code == 401
    assert client.get("/v1/reports/population", headers={"X-Service-Token": "wrong"}).status_code == 401
    assert client.get("/health").status_code == 200  # health stays open


def test_utilization():
    r = client.get("/v1/reports/utilization?start=2026-03-02&end=2026-03-04", headers=H)
    assert r.status_code == 200
    row = r.json()["data"][0]
    assert row["availableMinutes"] == 960 and row["bookedMinutes"] == 90 and row["utilization"] == pytest.approx(0.0938, abs=1e-3)


def test_wait_times_and_lab_turnaround():
    w = client.get("/v1/reports/wait-times?start=2026-03-02&end=2026-03-04", headers=H).json()["data"]
    assert w["count"] == 2 and w["mean"] == 30.0 and w["max"] == 45.0
    t = client.get("/v1/reports/lab-turnaround?start=2026-03-02&end=2026-03-04", headers=H).json()["data"]
    assert t == [{"testCode": "GLU", "count": 2, "mean": 90.0, "median": 90.0, "p90": 114.0, "max": 120.0}]


def test_population_suppresses_small_groups():
    d = client.get("/v1/reports/population", headers=H).json()["data"]
    assert d["total"] == 8 and d["bySex"] == {"female": 6, "male": None}  # 2 males < threshold 5


@pytest.mark.parametrize("qs,code", [("start=2026-03-05&end=2026-03-01", "INVALID_RANGE"), ("start=2026-01-01&end=2028-01-01", "RANGE_TOO_LARGE")])
def test_invalid_ranges(qs, code):
    r = client.get(f"/v1/reports/utilization?{qs}", headers=H)
    assert r.status_code == 422 and r.json()["error"]["code"] == code and r.json()["error"]["requestId"]


def test_missing_and_malformed_params():
    r = client.get("/v1/reports/utilization?start=banana", headers=H)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_database_outage_returns_safe_503():
    main.app.dependency_overrides[main.get_repo] = lambda: BrokenRepo()
    r = client.get("/v1/reports/utilization?start=2026-03-02&end=2026-03-04", headers=H)
    assert r.status_code == 503 and r.json()["error"]["code"] == "DB_UNAVAILABLE"
    assert "hunter2" not in r.text and "10.1.1.1" not in r.text
    assert client.get("/ready").status_code == 503


def test_process_labs_endpoint_with_sample_file():
    body = {"format": "csv", "content": (SAMPLES / "labs_sample.csv").read_text()}
    r = client.post("/v1/process/labs", json=body, headers=H)
    assert r.status_code == 200
    j = r.json()
    assert j["data"]["valid_rows"] == 4 and j["data"]["rejection_reasons"]["invalid_unit"] == 1 and len(j["rejected"]) == 6


def test_process_endpoints_reject_unusable_datasets():
    r = client.post("/v1/process/labs", json={"format": "csv", "content": "a,b\n1,2"}, headers=H)
    assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_DATASET"
    r = client.post("/v1/process/appointments", json={"format": "json", "content": "{oops"}, headers=H)
    assert r.status_code == 422
    assert client.post("/v1/process/labs", json={"format": "xml", "content": "x"}, headers=H).status_code == 422


def test_process_appointments_sample():
    body = {"format": "json", "content": (SAMPLES / "appointments_sample.json").read_text()}
    j = client.post("/v1/process/appointments", json=body, headers=H).json()
    assert j["data"]["valid_rows"] == 4 and j["data"]["rejected_rows"] == 2
