import { createFhirMock, MOCK_LABEL } from './fhir-server';

const { app, store } = createFhirMock();
// Seed one synthetic remote patient so "import from FHIR" can be demonstrated immediately.
store.set('Patient/remote-001', {
  resourceType: 'Patient', id: 'remote-001', name: [{ family: 'Remote', given: ['Rita'] }], gender: 'female', birthDate: '1991-02-03',
  telecom: [{ system: 'email', value: 'rita.remote@example.test' }],
});
const port = Number(process.env.FHIR_MOCK_PORT ?? 4010);
app.listen(port, () => console.log(`${MOCK_LABEL} listening on :${port}`));
