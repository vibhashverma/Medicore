# Assessment 05 - Python clinical data processing

**Status:** Implemented and verified locally.

## Implemented
- `apps/analytics/app/processing.py`: CSV/JSON ingest, required-column checks, unit validation + conversion against reference metadata, plausibility ranges, reference-range sanity, timestamp ordering, missing/malformed/NaN handling (row-level rejection with reasons, never a crash), report generation. **Operational statistics only - no diagnoses or treatment advice.**

## Demonstrate
`cd apps/analytics; .venv\Scripts\python -m pytest tests/test_processing.py; .venv\Scripts\python benchmarks/bench_processing.py 100000`

## Evidence in this folder
- `labs_sample.csv`, `appointments_sample.json` - sample inputs
- `sample-output-labs.json`, `sample-output-appointments.json` - outputs including validation errors
- `benchmark-output.txt` - 100k rows in about 1 s (roughly 100k rows/s) with a built-in correctness assertion
- `pytest-processing.txt`

## Known limitations / not verified
- Pure Python (no pandas): fine for these dataset sizes; very large files should stream. The reference catalog covers 7 synthetic analytes.
