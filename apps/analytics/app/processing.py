"""Pure data-processing functions (no I/O) for synthetic lab and appointment datasets.

Operational reporting only: nothing here produces diagnoses or treatment recommendations.
"""
from __future__ import annotations

import csv
import io
import json
import math
import statistics
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

# Reference metadata: canonical unit, allowed alternative units (with factor to canonical) and a plausible physical range.
ANALYTE_CATALOG: dict[str, dict[str, Any]] = {
    "GLU": {"unit": "mg/dL", "convert": {"mmol/L": 18.016}, "min": 0, "max": 2000},
    "HGB": {"unit": "g/dL", "convert": {"g/L": 0.1}, "min": 0, "max": 30},
    "WBC": {"unit": "10^3/uL", "convert": {}, "min": 0, "max": 500},
    "CHOL": {"unit": "mg/dL", "convert": {"mmol/L": 38.67}, "min": 0, "max": 1500},
    "K": {"unit": "mmol/L", "convert": {"mEq/L": 1.0}, "min": 0, "max": 15},
    "NA": {"unit": "mmol/L", "convert": {"mEq/L": 1.0}, "min": 0, "max": 250},
    "CREAT": {"unit": "mg/dL", "convert": {"umol/L": 0.0113}, "min": 0, "max": 50},
}

LAB_REQUIRED = ["order_id", "analyte", "value", "unit"]
APPT_REQUIRED = ["appointment_id", "provider_id", "start_at", "end_at", "status"]
VALID_APPT_STATUS = {"scheduled", "confirmed", "checked_in", "in_progress", "completed", "cancelled", "no_show"}


class DatasetError(ValueError):
    """The dataset as a whole is unusable (bad format, missing columns). Row-level problems are reported, not raised."""


@dataclass
class Rejected:
    row: int
    reason: str
    detail: str = ""


@dataclass
class Processed:
    valid: list[dict[str, Any]] = field(default_factory=list)
    rejected: list[Rejected] = field(default_factory=list)


def parse_dt(value: Any) -> datetime | None:
    if value in (None, ""):
        return None
    try:
        d = datetime.fromisoformat(str(value))  # Python >= 3.11 accepts a trailing Z
    except ValueError:
        raise ValueError(f"bad timestamp {value!r}") from None
    return d if d.tzinfo else d.replace(tzinfo=UTC)


def parse_float(value: Any) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    f = float(str(value).strip())  # ValueError -> malformed
    if not math.isfinite(f):
        raise ValueError("not finite")
    return f


def read_rows(content: str, fmt: str, required: list[str]) -> list[dict[str, Any]]:
    """Parse CSV or JSON (array of objects, or {"rows": [...]}) into dict rows and check required columns."""
    if fmt == "csv":
        reader = csv.DictReader(io.StringIO(content))
        if reader.fieldnames is None:
            raise DatasetError("CSV has no header row")
        missing = [c for c in required if c not in reader.fieldnames]
        if missing:
            raise DatasetError(f"Missing required columns: {', '.join(missing)}")
        return list(reader)
    if fmt == "json":
        try:
            data = json.loads(content)
        except json.JSONDecodeError as e:
            raise DatasetError(f"Invalid JSON: {e.msg}") from None
        rows = data.get("rows") if isinstance(data, dict) else data
        if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
            raise DatasetError("JSON must be an array of objects (or {\"rows\": [...]})")
        return rows
    raise DatasetError(f"Unsupported format {fmt!r}")


def process_lab_rows(rows: Iterable[dict[str, Any]]) -> Processed:
    out = Processed()
    for i, r in enumerate(rows, start=1):
        try:
            analyte = str(r.get("analyte", "")).strip().upper()
            meta = ANALYTE_CATALOG.get(analyte)
            if not meta:
                out.rejected.append(Rejected(i, "unknown_analyte", analyte or "<empty>"))
                continue
            try:
                value = parse_float(r.get("value"))
            except ValueError:
                out.rejected.append(Rejected(i, "malformed_value", str(r.get("value"))))
                continue
            if value is None:
                out.rejected.append(Rejected(i, "missing_value"))
                continue
            unit = str(r.get("unit") or "").strip()
            converted = False
            if not unit:
                out.rejected.append(Rejected(i, "missing_unit"))
                continue
            if unit != meta["unit"]:
                factor = meta["convert"].get(unit)
                if factor is None:
                    out.rejected.append(Rejected(i, "invalid_unit", f"{analyte} expects {meta['unit']}, got {unit}"))
                    continue
                value, unit, converted = value * factor, meta["unit"], True
            if not (meta["min"] <= value <= meta["max"]):
                out.rejected.append(Rejected(i, "implausible_value", f"{analyte}={value:.3f}"))
                continue
            low, high = parse_float(r.get("ref_low")), parse_float(r.get("ref_high"))
            if low is not None and high is not None and low > high:
                out.rejected.append(Rejected(i, "invalid_reference_range"))
                continue
            collected, resulted = parse_dt(r.get("collected_at")), parse_dt(r.get("resulted_at"))
            if collected and resulted and resulted < collected:
                out.rejected.append(Rejected(i, "result_before_collection"))
                continue
            flag = None
            if low is not None and high is not None:
                flag = "low" if value < low else "high" if value > high else "within_reference"
            tat = (resulted - collected).total_seconds() / 60 if collected and resulted else None
            out.valid.append({"order_id": str(r["order_id"]), "analyte": analyte, "value": round(value, 4), "unit": unit,
                              "converted": converted, "reference_flag": flag, "turnaround_minutes": tat})
        except (ValueError, KeyError) as e:
            out.rejected.append(Rejected(i, "malformed_row", str(e)[:80]))
    return out


def lab_report(p: Processed) -> dict[str, Any]:
    by: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for v in p.valid:
        by[v["analyte"]].append(v)
    analytes = []
    for name, items in sorted(by.items()):
        vals = [i["value"] for i in items]
        flagged = [i for i in items if i["reference_flag"] in ("low", "high")]
        analytes.append({"analyte": name, "unit": items[0]["unit"], "count": len(vals), "mean": round(statistics.fmean(vals), 3),
                         "min": min(vals), "max": max(vals), "outside_reference_count": len(flagged)})
    tats = [v["turnaround_minutes"] for v in p.valid if v["turnaround_minutes"] is not None]
    reasons: dict[str, int] = defaultdict(int)
    for r in p.rejected:
        reasons[r.reason] += 1
    return {"total_rows": len(p.valid) + len(p.rejected), "valid_rows": len(p.valid), "rejected_rows": len(p.rejected),
            "rejection_reasons": dict(sorted(reasons.items())), "analytes": analytes,
            "median_turnaround_minutes": round(statistics.median(tats), 2) if tats else None}


def process_appointment_rows(rows: Iterable[dict[str, Any]]) -> Processed:
    out = Processed()
    for i, r in enumerate(rows, start=1):
        try:
            status = str(r.get("status", "")).strip().lower()
            if status not in VALID_APPT_STATUS:
                out.rejected.append(Rejected(i, "invalid_status", status or "<empty>"))
                continue
            start, end = parse_dt(r.get("start_at")), parse_dt(r.get("end_at"))
            if not start or not end:
                out.rejected.append(Rejected(i, "missing_time"))
                continue
            if end <= start:
                out.rejected.append(Rejected(i, "end_not_after_start"))
                continue
            checked_in, enc = parse_dt(r.get("checked_in_at")), parse_dt(r.get("encounter_started_at"))
            wait = None
            if checked_in and enc:
                if enc < checked_in:
                    out.rejected.append(Rejected(i, "encounter_before_check_in"))
                    continue
                wait = (enc - checked_in).total_seconds() / 60
            out.valid.append({"appointment_id": str(r["appointment_id"]), "provider_id": str(r["provider_id"]), "status": status,
                              "start": start, "end": end, "wait_minutes": wait})
        except (ValueError, KeyError) as e:
            out.rejected.append(Rejected(i, "malformed_row", str(e)[:80]))
    return out


def appointment_report(p: Processed) -> dict[str, Any]:
    by: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for v in p.valid:
        by[v["provider_id"]].append(v)
    providers = []
    for pid, items in sorted(by.items()):
        live = [i for i in items if i["status"] not in ("cancelled",)]
        no_show = sum(1 for i in items if i["status"] == "no_show")
        waits = [i["wait_minutes"] for i in items if i["wait_minutes"] is not None]
        booked = sum((i["end"] - i["start"]).total_seconds() / 60 for i in live)
        providers.append({"provider_id": pid, "appointments": len(items), "booked_minutes": round(booked, 1),
                          "no_show_rate": round(no_show / len(items), 4), "cancelled": sum(1 for i in items if i["status"] == "cancelled"),
                          "avg_wait_minutes": round(statistics.fmean(waits), 2) if waits else None})
    return {"total_rows": len(p.valid) + len(p.rejected), "valid_rows": len(p.valid), "rejected_rows": len(p.rejected), "providers": providers}


# ---------- statistics helpers used by DB-backed reports ----------
def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    s = sorted(values)
    k = (len(s) - 1) * pct
    lo, hi = int(k), min(int(k) + 1, len(s) - 1)
    return round(s[lo] + (s[hi] - s[lo]) * (k - lo), 2)


def wait_stats(minutes: list[float]) -> dict[str, Any]:
    return {"count": len(minutes), "mean": round(statistics.fmean(minutes), 2) if minutes else None,
            "median": percentile(minutes, 0.5), "p90": percentile(minutes, 0.9), "max": round(max(minutes), 2) if minutes else None}


SMALL_CELL = 5


def suppress_small(counts: dict[str, int]) -> dict[str, int | None]:
    """Privacy: counts below the threshold are hidden so tiny groups cannot identify individuals."""
    return {k: (v if v >= SMALL_CELL else None) for k, v in counts.items()}


def age_band(age: int) -> str:
    return "0-17" if age < 18 else "18-39" if age < 40 else "40-64" if age < 65 else "65+"
