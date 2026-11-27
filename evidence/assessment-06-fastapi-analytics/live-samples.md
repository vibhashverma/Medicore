# Live FastAPI samples (service token redacted)

## GET /v1/reports/population
```json
{"data":{"total":5,"bySex":{"female":null,"male":null,"other":null,"unknown":null},"byAgeBand":{"40-64":null,"18-39":null},"byStatus":{"active":5}},"meta":{"suppressionThreshold":5}}
```
## GET /v1/reports/utilization?start=2026-11-01&end=2026-12-31
```json
{"data":[{"providerId":"75507d8b-429a-452e-8131-588cec404d81","appointments":0,"bookedMinutes":0,"availableMinutes":20640.0,"utilization":0.0},{"providerId":"e9f50308-206c-4fc3-b4cf-c01547c28bb9","appointments":1,"bookedMinutes":30.0,"availableMinutes":20640.0,"utilization":0.0015}],"meta":{"start":"2026-11-01","end":"2026-12-31"}}
```
## GET /v1/reports/wait-times?start=2026-11-01&end=2026-12-31
```json
{"data":{"count":0,"mean":null,"median":null,"p90":null,"max":null},"meta":{"start":"2026-11-01","end":"2026-12-31","unit":"minutes"}}
```
## Without token
```json
{"error":{"code":"UNAUTHENTICATED","message":"Invalid service token","requestId":"28cd81f8-d0e4-4ca3-925c-f74b0be5ce63"}}
```
## Invalid range
```json
{"error":{"code":"INVALID_RANGE","message":"end must be after start","requestId":"3d861ae4-c50b-400c-ae7a-1c572db70bb1"}}
```
