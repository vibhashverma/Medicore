"""Throughput benchmark for lab-dataset processing on synthetic rows (10% deliberately malformed)."""
import random
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import processing as p  # noqa: E402

N = int(sys.argv[1]) if len(sys.argv) > 1 else 100_000
random.seed(7)
rows = []
for i in range(N):
    a = random.choice(list(p.ANALYTE_CATALOG))
    r = {"order_id": f"L{i}", "analyte": a, "value": str(round(random.uniform(0.5, p.ANALYTE_CATALOG[a]["max"] * 0.9), 2)), "unit": p.ANALYTE_CATALOG[a]["unit"],
         "ref_low": "1", "ref_high": "120", "collected_at": "2026-03-02T08:00:00Z", "resulted_at": "2026-03-02T09:00:00Z"}
    if i % 10 == 0:
        r["value"] = random.choice(["", "abc", "nan"])
    rows.append(r)

times = []
for _ in range(3):
    t = time.perf_counter()
    res = p.process_lab_rows(rows)
    rep = p.lab_report(res)
    times.append(time.perf_counter() - t)
best = min(times)
print(f"rows={N} valid={rep['valid_rows']} rejected={rep['rejected_rows']} best={best:.3f}s median={statistics.median(times):.3f}s throughput={N / best:,.0f} rows/s")
assert rep["rejected_rows"] == N // 10, "correctness check failed: expected exactly 10% rejected"
print("correctness check passed")
