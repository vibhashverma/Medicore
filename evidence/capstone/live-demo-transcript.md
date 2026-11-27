# Live demo transcript

Generated 2026-11-27T21:32:23.985Z against `http://localhost:4317` using synthetic seed data. Secrets redacted.

## 1. Receptionist registers a synthetic patient
`POST /api/v1/patients` as **reception**

```json
{"firstName":"Demo","lastName":"Patientbnv74z","dateOfBirth":"1990-05-17","sex":"other"}
```

**→ 201**

```json
{
  "data": {
    "id": "3293643b-fd7e-40fa-a7a7-2e112aa4f5f5",
    "mrn": "MRN00001003"
  }
}
```

## 2. List providers
`GET /api/v1/providers` as **reception**

**→ 200**

```json
{
  "data": [
    {
      "id": "e9f50308-206c-4fc3-b4cf-c01547c28bb9",
      "firstName": "Dana",
      "lastName": "Heartwell",
      "specialty": "Cardiology",
      "timezone": "America/New_York",
      "slotMinutes": 30,
      "departmentId": "2377933e-6df9-4905-985c-a098d9f47f1a",
      "departmentName": "Cardiology"
    },
    {
      "id": "75507d8b-429a-452e-8131-588cec404d81",
      "firstName": "Dev",
      "lastName": "Patel",
      "specialty": "General Medicine",
      "timezone": "Asia/Kolkata",
      "slotMinutes": 30,
      "departmentId": "9ce7865b-f011-481a-bdba-7624e1cd034c",
      "departmentName": "General Medicine"
    }
  ]
}
```

## 3. Book an appointment
`POST /api/v1/appointments` as **reception**

```json
{"patientId":"3293643b-fd7e-40fa-a7a7-2e112aa4f5f5","providerId":"e9f50308-206c-4fc3-b4cf-c01547c28bb9","startAt":"2026-12-17T15:00:00.000Z","reason":"Demo visit"}
```

**→ 201**

```json
{
  "data": {
    "id": "60671add-bcf7-4fad-b4a4-c7a4abd4d5ca",
    "startAt": "2026-12-17T15:00:00.000Z",
    "endAt": "2026-12-17T15:30:00.000Z",
    "status": "scheduled"
  }
}
```

## 3b. Same Idempotency-Key replays the SAME response (no second booking)
Response header `Idempotent-Replay: true`.

`POST /api/v1/appointments` as **reception**

```json
{"patientId":"3293643b-fd7e-40fa-a7a7-2e112aa4f5f5","providerId":"e9f50308-206c-4fc3-b4cf-c01547c28bb9","startAt":"2026-12-17T15:00:00.000Z","reason":"Demo visit"}
```

**→ 201**

```json
{
  "data": {
    "id": "60671add-bcf7-4fad-b4a4-c7a4abd4d5ca",
    "endAt": "2026-12-17T15:30:00.000Z",
    "status": "scheduled",
    "startAt": "2026-12-17T15:00:00.000Z"
  }
}
```

## 4. A second patient registered
`POST /api/v1/patients` as **reception**

```json
{"firstName":"Second","lastName":"Patientbnv74z","dateOfBirth":"1988-01-01","sex":"unknown"}
```

**→ 201**

```json
{
  "data": {
    "id": "89c0a014-41d3-494b-a73f-96ef5739d520",
    "mrn": "MRN00001004"
  }
}
```

## 5. CAPSTONE A: overlapping booking is rejected
Enforced by the PostgreSQL exclusion constraint `appt_no_provider_overlap`, so it holds even under concurrent requests.

`POST /api/v1/appointments` as **reception**

```json
{"patientId":"89c0a014-41d3-494b-a73f-96ef5739d520","providerId":"e9f50308-206c-4fc3-b4cf-c01547c28bb9","startAt":"2026-12-17T15:00:00.000Z"}
```

**→ 409**

```json
{
  "error": {
    "code": "APPOINTMENT_CONFLICT",
    "message": "That time overlaps an existing appointment",
    "requestId": "6ae9f4ab-b600-408a-935a-213fcc7ace48"
  }
}
```

## 6. CAPSTONE B: Bob (patient) tries to read Alice's record (IDOR)
404 rather than 403 so record IDs cannot be enumerated. The attempt is audited.

`GET /api/v1/patients/6486017e-ff3d-498a-bfe7-d53cbdf7e9dd` as **bob**

**→ 404**

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Resource not found",
    "requestId": "597c4d22-33f6-4ffa-a8d8-b8810e446b66"
  }
}
```

## 7. Doctor without a care relationship reads Alice's clinical summary
`GET /api/v1/patients/6486017e-ff3d-498a-bfe7-d53cbdf7e9dd/summary` as **doctor2**

**→ 404**

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Resource not found",
    "requestId": "200ef07f-6070-41a4-9090-4f9be0332ca5"
  }
}
```

## 8. Receptionist tries to read audit logs (role boundary)
`GET /api/v1/audit-logs` as **reception**

**→ 403**

```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have permission to perform this action",
    "requestId": "722097b6-c621-4fc6-be9b-dbb85e142b30"
  }
}
```

## 9. CAPSTONE C: doctor tries to start care without treatment consent
Doctor first needs a care relationship; join the care team (audited), then consent is still required.

`POST /api/v1/encounters` as **doctor1**

```json
{"patientId":"6486017e-ff3d-498a-bfe7-d53cbdf7e9dd"}
```

**→ 404**

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Resource not found",
    "requestId": "21c37930-866b-4f3d-9dcb-1e9513dea0a0"
  }
}
```

## 9a. Doctor joins Alice's care team (audited)
`POST /api/v1/patients/6486017e-ff3d-498a-bfe7-d53cbdf7e9dd/care-assignments` as **doctor1**

```json
{"staffId":"e9f50308-206c-4fc3-b4cf-c01547c28bb9"}
```

**→ 201**

```json
{
  "data": {
    "ok": true
  }
}
```

## 9b. Clinical summary is blocked: no active consent
`GET /api/v1/patients/6486017e-ff3d-498a-bfe7-d53cbdf7e9dd/summary` as **doctor1**

**→ 403**

```json
{
  "error": {
    "code": "CONSENT_REQUIRED",
    "message": "Patient consent is required for this access",
    "requestId": "f9e41779-b5d7-4a72-8fe7-55c43874fb4b"
  }
}
```

## 10. Alice grants treatment consent
`POST /api/v1/patients/6486017e-ff3d-498a-bfe7-d53cbdf7e9dd/consents` as **alice**

```json
{"scope":"treatment"}
```

**→ 201**

```json
{
  "data": {
    "id": "a208470c-99f6-43d0-a6a9-367474586c39",
    "scope": "treatment",
    "status": "active"
  }
}
```

## 10b. Doctor can now read the clinical summary
`GET /api/v1/patients/6486017e-ff3d-498a-bfe7-d53cbdf7e9dd/summary` as **doctor1**

**→ 200**

```json
{
  "data": {
    "encounters": [],
    "diagnoses": [],
    "medications": [],
    "labs": []
  }
}
```

## 11. Alice revokes consent
`POST /api/v1/consents/a208470c-99f6-43d0-a6a9-367474586c39/revoke` as **alice**

**→ 200**

```json
{
  "data": {
    "id": "a208470c-99f6-43d0-a6a9-367474586c39",
    "status": "revoked"
  }
}
```

## 11b. Access is blocked immediately
`GET /api/v1/patients/6486017e-ff3d-498a-bfe7-d53cbdf7e9dd/summary` as **doctor1**

**→ 403**

```json
{
  "error": {
    "code": "CONSENT_REQUIRED",
    "message": "Patient consent is required for this access",
    "requestId": "b1ab1962-6d6c-4e96-b1a4-557b3d32b83f"
  }
}
```

## 12. Alice sees who accessed her record (roles only, no staff identity)
`GET /api/v1/me/access-history?pageSize=5` as **alice**

**→ 200**

```json
{
  "data": [
    {
      "id": "25",
      "actorRole": "doctor",
      "action": "ACCESS_DENIED",
      "outcome": "denied",
      "createdAt": "2026-11-27T21:32:26.287Z"
    },
    {
      "id": "22",
      "actorRole": "doctor",
      "action": "CLINICAL_SUMMARY_VIEWED",
      "outcome": "success",
      "createdAt": "2026-11-27T21:32:26.007Z"
    },
    {
      "id": "19",
      "actorRole": "doctor",
      "action": "ACCESS_DENIED",
      "outcome": "denied",
      "createdAt": "2026-11-27T21:32:25.978Z"
    },
    {
      "id": "18",
      "actorRole": "doctor",
      "action": "CARE_ASSIGNMENT_CHANGED",
      "outcome": "success",
      "createdAt": "2026-11-27T21:32:25.961Z"
    },
    {
      "id": "17",
      "actorRole": "doctor",
      "action": "ACCESS_DENIED",
      "outcome": "denied",
      "createdAt": "2026-11-27T21:32:25.949Z"
    }
  ],
  "meta": {
    "page": 1,
    "pageSize": 5,
    "total": 7
  }
}
```

## 13. Admin queries denied access events
`GET /api/v1/audit-logs?outcome=denied&pageSize=5` as **admin**

**→ 200**

```json
{
  "data": [
    {
      "id": "25",
      "requestId": "b1ab1962-6d6c-4e96-b1a4-557b3d32b83f",
      "actorId": "7675b300-1924-43f0-9395-a4ba10ffc4aa",
      "actorRole": "doctor",
      "action": "ACCESS_DENIED",
      "resourceType": "patient",
      "resourceId": "6486017e-ff3d-498a-bfe7-d53cbdf7e9dd",
      "patientId": "6486017e-ff3d-498a-bfe7-d53cbdf7e9dd",
      "outcome": "denied",
      "ip": "::1",
      "meta": {
        "reason": "consent_missing_or_revoked",
        "attempted": "CLINICAL_SUMMARY_VIEWED"
      },
      "createdAt": "2026-11-27T21:32:26.287Z"
    },
    {
      "id": "19",
      "requestId": "f9e41779-b5d7-4a72-8fe7-55c43874fb4b",
      "actorId": "7675b300-1924-43f0-9395-a4ba10ffc4aa",
      "actorRole": "doctor",
      "action": "ACCESS_DENIED",
      "resourceType": "patient",
      "resourceId": "6486017e-ff3d-498a-bfe7-d53cbdf7e9dd",
      "patientId": "6486017e-ff3d-498a-bfe7-d53cbdf7e9dd",
      "outcome": "denied",
      "ip": "::1",
      "meta": {
        "reason": "consent_missing_or_revoked",
        "attempted": "CLINICAL_SUMMARY_VIEWED"
      },
      "createdAt": "2026-11-27T21:32:25.978Z"
    },
    {
      "id": "17",
      "requestId": "21c37930-866b-4f3d-9dcb-1e9513dea0a0",
      "actorId": "7675b300-1924-43f0-9395-a4ba10ffc4aa",
      "actorRole": "doctor",
      "action": "ACCESS_DENIED",
      "resourceType": "encounter",
   
```

## 14. Validation error format
`POST /api/v1/patients` as **reception**

```json
{"firstName":"","dateOfBirth":"yesterday"}
```

**→ 400**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "requestId": "ec0dfa1d-cde4-458f-9879-161c6bcec77c",
    "details": [
      {
        "path": "firstName",
        "message": "String must contain at least 1 character(s)"
      },
      {
        "path": "lastName",
        "message": "Required"
      },
      {
        "path": "dateOfBirth",
        "message": "Invalid date"
      },
      {
        "path": "sex",
        "message": "Required"
      }
    ]
  }
}
```

## 15. Unauthenticated request
`GET /api/v1/patients`

**→ 401**

```json
{
  "error": {
    "code": "UNAUTHENTICATED",
    "message": "Authentication required",
    "requestId": "f9ab693f-1c6d-4a3b-9f6d-7974238e6df1"
  }
}
```

## 16. Analytics report via Express (proxied to FastAPI with service token)
Groups smaller than 5 are suppressed.

`GET /api/v1/analytics/population` as **admin**

**→ 200**

```json
{
  "data": {
    "total": 5,
    "bySex": {
      "female": null,
      "male": null,
      "other": null,
      "unknown": null
    },
    "byAgeBand": {
      "40-64": null,
      "18-39": null
    },
    "byStatus": {
      "active": 5
    }
  },
  "meta": {
    "suppressionThreshold": 5
  }
}
```

## 17. FHIR export without patient consent is refused
`GET /api/v1/fhir/Patient/3293643b-fd7e-40fa-a7a7-2e112aa4f5f5` as **admin**

**→ 403**

```json
{
  "error": {
    "code": "CONSENT_REQUIRED",
    "message": "Patient has not consented to data sharing",
    "requestId": "e50e0d92-d5a9-444d-b33a-718f93ff342b"
  }
}
```
