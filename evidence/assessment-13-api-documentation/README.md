# Assessment 13 - Healthcare API documentation

**Status:** Implemented and verified locally.

## Implemented
- OpenAPI 3 (generated, drift-tested), Swagger UI, Postman collection, per-endpoint role/auth/errors/examples, conventions and error-code table (`docs/api/README.md`).

## Demonstrate
Open `/api/docs`; import the Postman collection.

## Evidence in this folder
- `docs/api/openapi.json`, `docs/api/medicore.postman_collection.json` (committed); `../capstone/live-demo-transcript.md` (real examples)

## Known limitations / not verified
- Response *schemas* are generic envelopes (`data: {}`) with real examples rather than full per-response JSON Schemas.
