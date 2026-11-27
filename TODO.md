# TODO

## Done
- [x] P0 planning · P1 scaffold · P2 DB + auth + audit · P3 backend modules · P4 frontend · P5 analytics · P6 FHIR + notifications (mock) · P7 tests + security · P8 local + Docker files · P9 CI files · P10 deployment docs · P11 evidence · P12 review

## Needs your accounts / infrastructure (cannot be done from the dev machine)
- [ ] Create GitHub repo; push `main`, `develop`; run `scripts/setup-github-protection.sh OWNER/REPO`; replace `@OWNER-*` in CODEOWNERS
- [ ] Get CI green (first run); attach logs → evidence 09, 10, 11
- [ ] Configure `staging` / `production` Environments (secrets: SSH_HOST, SSH_USER, SSH_KEY, ENV_FILE; vars: STAGING_HOST, PRODUCTION_HOST; production required reviewers)
- [ ] Provision VM + DNS + HTTPS; first deploy; bootstrap admin → evidence 14 checklist
- [ ] Run `backup.sh` + `restore-validate.sh`; exercise a real DB restart during traffic (INC-4)
- [ ] Optional: public FHIR test server; real email/SMS sandbox account

## Engineering backlog
- [ ] Waiting-list offer accept/decline → auto-book
- [ ] Map validated lab results to FHIR Observation; FHIR Bundle import
- [ ] MFA (TOTP); break-glass access with mandatory justification + alerts
- [ ] Separate DB roles for migrations vs runtime; shared rate-limit store; queue-age metric/alerts
- [ ] axe accessibility pass; demo recording; load test of booking endpoint
- [ ] Audit-log partitioning + retention job (reviewed migration)
