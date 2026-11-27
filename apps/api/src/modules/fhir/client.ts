import { config } from '../../config';

export class FhirError extends Error {
  /** retryable = timeouts, network errors and 5xx/429. 4xx (bad resource) will never succeed on retry. */
  constructor(message: string, public retryable: boolean, public status?: number) { super(message); }
}

export interface FhirClient {
  name: string;
  put(type: string, id: string, resource: object): Promise<{ id: string }>;
  get(type: string, id: string): Promise<unknown>;
}

/**
 * HTTP client for a FHIR R4 server. With the bundled mock (apps/worker/mock/fhir-server.ts) this is a MOCK integration;
 * pointing FHIR_BASE_URL at a public test server (e.g. HAPI) uses the same code path.
 * PUT with a client-chosen id is idempotent by definition, so retrying an export can never create duplicates.
 */
export class HttpFhirClient implements FhirClient {
  name = 'http-fhir';
  constructor(private baseUrl = config.FHIR_BASE_URL, private timeoutMs = 4000) {}

  private async call(method: string, url: string, body?: object) {
    let res: Response;
    try {
      res = await fetch(url, { method, headers: { 'Content-Type': 'application/fhir+json', Accept: 'application/fhir+json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      throw new FhirError(`FHIR server unreachable or timed out (${(e as Error).name})`, true);
    }
    if (!res.ok) throw new FhirError(`FHIR server returned ${res.status}`, res.status >= 500 || res.status === 429, res.status);
    return res.json().catch(() => ({}));
  }

  async put(type: string, id: string, resource: object) {
    await this.call('PUT', `${this.baseUrl}/${type}/${encodeURIComponent(id)}`, resource);
    return { id };
  }
  get(type: string, id: string) { return this.call('GET', `${this.baseUrl}/${type}/${encodeURIComponent(id)}`); }
}

let client: FhirClient = new HttpFhirClient();
export const getFhirClient = () => client;
export const setFhirClient = (c: FhirClient) => { client = c; };
