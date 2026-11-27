"""MediCore analytics service. Read-only: it never writes to PostgreSQL and owns no entities."""
from __future__ import annotations

import functools
import hmac
import logging
import os
import time
import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Any, Literal, Protocol
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import processing as proc

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format='{"ts":"%(asctime)s","level":"%(levelname)s","msg":"%(message)s"}')
log = logging.getLogger("analytics")

MAX_RANGE_DAYS = 366
MAX_DATASET_BYTES = 5_000_000

app = FastAPI(title="MediCore Analytics", version="1.0.0",
              description="Operational reporting on synthetic data. Does not produce diagnoses or treatment recommendations.")


# ---------------- data access (swappable in tests) ----------------
class Repository(Protocol):
    def appointments(self, start: datetime, end: datetime) -> list[dict[str, Any]]: ...
    def provider_hours(self) -> list[dict[str, Any]]: ...
    def lab_orders(self, start: datetime, end: datetime) -> list[dict[str, Any]]: ...
    def patients(self) -> list[dict[str, Any]]: ...
    def ping(self) -> None: ...


class PgRepository:
    def __init__(self, dsn: str):
        self.dsn = dsn

    def _rows(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        import psycopg
        from psycopg.rows import dict_row

        with psycopg.connect(self.dsn, row_factory=dict_row, connect_timeout=3, options="-c statement_timeout=10000 -c default_transaction_read_only=on") as c:
            return list(c.execute(sql, params).fetchall())

    def appointments(self, start, end):
        return self._rows("SELECT * FROM analytics_appointments WHERE start_at >= %s AND start_at < %s", (start, end))

    def provider_hours(self):
        return self._rows("SELECT * FROM analytics_provider_hours")

    def lab_orders(self, start, end):
        return self._rows("SELECT * FROM analytics_lab_orders WHERE ordered_at >= %s AND ordered_at < %s", (start, end))

    def patients(self):
        return self._rows("SELECT * FROM analytics_patients")

    def ping(self):
        self._rows("SELECT 1")


_repo: Repository | None = None


def get_repo() -> Repository:
    global _repo
    if _repo is None:
        dsn = os.getenv("ANALYTICS_DATABASE_URL")
        if not dsn:
            raise HTTPException(503, detail={"code": "NOT_CONFIGURED", "message": "Database is not configured"})
        _repo = PgRepository(dsn)
    return _repo


def require_service_token(x_service_token: Annotated[str | None, Header()] = None) -> None:
    """Service-to-service auth: only the Express API (which enforces user roles) may call this service."""
    expected = os.getenv("SERVICE_TOKEN", "")
    if not expected or not x_service_token or not hmac.compare_digest(x_service_token.encode(), expected.encode()):
        raise HTTPException(401, detail={"code": "UNAUTHENTICATED", "message": "Invalid service token"})


Auth = Depends(require_service_token)
Repo = Annotated[Repository, Depends(get_repo)]


# ---------------- errors / middleware ----------------
@app.middleware("http")
async def request_context(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = rid
    t0 = time.perf_counter()
    try:
        resp = await call_next(request)
    except Exception:  # noqa: BLE001 - last-resort handler, details only in logs
        log.exception("unhandled error request_id=%s", rid)
        resp = JSONResponse({"error": {"code": "INTERNAL_ERROR", "message": "Something went wrong", "requestId": rid}}, status_code=500)
    resp.headers["X-Request-Id"] = rid
    log.info("%s %s -> %s %.1fms request_id=%s", request.method, request.url.path, resp.status_code, (time.perf_counter() - t0) * 1000, rid)
    return resp


@app.exception_handler(HTTPException)
async def http_exc(request: Request, exc: HTTPException):
    d = exc.detail if isinstance(exc.detail, dict) else {"code": "ERROR", "message": str(exc.detail)}
    return JSONResponse({"error": {**d, "requestId": request.state.request_id}}, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def validation_exc(request: Request, exc: RequestValidationError):
    details = [{"path": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse({"error": {"code": "VALIDATION_ERROR", "message": "Request validation failed", "details": details,
                                   "requestId": request.state.request_id}}, status_code=422)


# ---------------- schemas ----------------
class DateRange(BaseModel):
    start: date
    end: date


def range_params(start: Annotated[date, Query(description="inclusive, YYYY-MM-DD")], end: Annotated[date, Query(description="exclusive")]) -> DateRange:
    if end <= start:
        raise HTTPException(422, detail={"code": "INVALID_RANGE", "message": "end must be after start"})
    if (end - start).days > MAX_RANGE_DAYS:
        raise HTTPException(422, detail={"code": "RANGE_TOO_LARGE", "message": f"Maximum range is {MAX_RANGE_DAYS} days"})
    return DateRange(start=start, end=end)


Range = Annotated[DateRange, Depends(range_params)]


def utc(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, tzinfo=timezone.utc)


class DatasetRequest(BaseModel):
    format: Literal["csv", "json"]
    content: str = Field(min_length=1, max_length=MAX_DATASET_BYTES)


def guard_db(fn):
    """Dependency outage => clean 503, never a stack trace."""
    @functools.wraps(fn)
    def wrapper(*a, **kw):
        try:
            return fn(*a, **kw)
        except HTTPException:
            raise
        except Exception:  # noqa: BLE001
            log.exception("database error")
            raise HTTPException(503, detail={"code": "DB_UNAVAILABLE", "message": "Data source is temporarily unavailable"}) from None
    return wrapper


# ---------------- endpoints ----------------
@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    try:
        get_repo().ping()
    except Exception:  # noqa: BLE001
        return JSONResponse({"status": "not_ready"}, status_code=503)
    return {"status": "ready"}


def available_minutes(hours: list[dict[str, Any]], provider_id: str, start: date, end: date) -> float:
    total = 0.0
    for h in (h for h in hours if str(h["provider_id"]) == provider_id):
        zi = ZoneInfo(h["timezone"])
        d = start
        while d < end:
            if (d.weekday() + 1) % 7 == h["weekday"]:  # python Mon=0 -> our Sun=0
                s = datetime.combine(d, h["start_time"], tzinfo=zi)
                e = datetime.combine(d, h["end_time"], tzinfo=zi)
                total += (e - s).total_seconds() / 60
            d += timedelta(days=1)
    return total


@app.get("/v1/reports/utilization", dependencies=[Auth])
@guard_db
def utilization(repo: Repo, r: Range):
    """Booked minutes / available working minutes per provider (cancelled and no-show excluded from booked)."""
    appts = repo.appointments(utc(r.start), utc(r.end))
    hours = repo.provider_hours()
    booked: dict[str, float] = defaultdict(float)
    counts: dict[str, int] = defaultdict(int)
    for a in appts:
        counts[str(a["provider_id"])] += 1
        if a["status"] not in ("cancelled", "no_show"):
            booked[str(a["provider_id"])] += (a["end_at"] - a["start_at"]).total_seconds() / 60
    out = []
    for pid in sorted({str(h["provider_id"]) for h in hours}):
        avail = available_minutes(hours, pid, r.start, r.end)
        out.append({"providerId": pid, "appointments": counts.get(pid, 0), "bookedMinutes": round(booked.get(pid, 0), 1),
                    "availableMinutes": round(avail, 1), "utilization": round(booked.get(pid, 0) / avail, 4) if avail else None})
    return {"data": out, "meta": {"start": r.start, "end": r.end}}


@app.get("/v1/reports/wait-times", dependencies=[Auth])
@guard_db
def wait_times(repo: Repo, r: Range):
    """Minutes from check-in to encounter start."""
    waits = [(a["encounter_started_at"] - a["checked_in_at"]).total_seconds() / 60 for a in repo.appointments(utc(r.start), utc(r.end))
             if a["checked_in_at"] and a["encounter_started_at"] and a["encounter_started_at"] >= a["checked_in_at"]]
    return {"data": proc.wait_stats(waits), "meta": {"start": r.start, "end": r.end, "unit": "minutes"}}


@app.get("/v1/reports/lab-turnaround", dependencies=[Auth])
@guard_db
def lab_turnaround(repo: Repo, r: Range):
    """Minutes from order to validated result, per test code."""
    by: dict[str, list[float]] = defaultdict(list)
    for o in repo.lab_orders(utc(r.start), utc(r.end)):
        if o["validated_at"]:
            by[o["test_code"]].append((o["validated_at"] - o["ordered_at"]).total_seconds() / 60)
    return {"data": [{"testCode": k, **proc.wait_stats(v)} for k, v in sorted(by.items())], "meta": {"unit": "minutes"}}


@app.get("/v1/reports/population", dependencies=[Auth])
@guard_db
def population(repo: Repo):
    """Synthetic population summary. Groups smaller than 5 are suppressed (null) to protect privacy."""
    today = date.today()
    sex: dict[str, int] = defaultdict(int)
    bands: dict[str, int] = defaultdict(int)
    status: dict[str, int] = defaultdict(int)
    total = 0
    for p in repo.patients():
        total += 1
        dob = p["date_of_birth"]
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        sex[p["sex"]] += 1
        bands[proc.age_band(age)] += 1
        status[p["status"]] += 1
    return {"data": {"total": total, "bySex": proc.suppress_small(sex), "byAgeBand": proc.suppress_small(bands), "byStatus": proc.suppress_small(status)},
            "meta": {"suppressionThreshold": proc.SMALL_CELL}}


@app.post("/v1/process/labs", dependencies=[Auth])
def process_labs(body: DatasetRequest):
    """Validate + summarise an uploaded lab dataset (CSV or JSON). Row-level problems are reported, not fatal."""
    try:
        rows = proc.read_rows(body.content, body.format, proc.LAB_REQUIRED)
    except proc.DatasetError as e:
        raise HTTPException(422, detail={"code": "INVALID_DATASET", "message": str(e)}) from None
    p = proc.process_lab_rows(rows)
    return {"data": proc.lab_report(p), "rejected": [r.__dict__ for r in p.rejected[:200]]}


@app.post("/v1/process/appointments", dependencies=[Auth])
def process_appointments(body: DatasetRequest):
    try:
        rows = proc.read_rows(body.content, body.format, proc.APPT_REQUIRED)
    except proc.DatasetError as e:
        raise HTTPException(422, detail={"code": "INVALID_DATASET", "message": str(e)}) from None
    p = proc.process_appointment_rows(rows)
    return {"data": proc.appointment_report(p), "rejected": [r.__dict__ for r in p.rejected[:200]]}
