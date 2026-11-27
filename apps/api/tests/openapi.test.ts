import { afterAll, describe, expect, it } from 'vitest';
import { app, api, closeDb } from './helpers';
import { buildOpenApi, buildPostman } from '../src/docs/spec';

afterAll(closeDb);

/** Express 4 stores mount paths as regexes; turn the simple static ones back into strings. */
function mountPath(layer: any): string {
  const src: string = layer.regexp.source;
  if (src === '^\\/?(?=\\/|$)') return '';
  return src.replace('\\/?(?=\\/|$)', '').replace(/^\^/, '').split('\\/').join('/');
}

/** Walks the Express router tree and returns every "method /path" mounted under /api/v1. */
function routes(): string[] {
  const out: string[] = [];
  const walk = (stack: any[], prefix: string) => {
    for (const l of stack) {
      if (l.route) for (const m of Object.keys(l.route.methods)) out.push(`${m} ${prefix}${l.route.path}`);
      else if (l.name === 'router') walk(l.handle.stack, prefix + mountPath(l));
    }
  };
  walk((app as any)._router.stack, '');
  return out.filter((r) => r.includes('/api/v1')).map((r) => r.replace('/api/v1', '').replace(/:(\w+)/g, '{$1}').replace(/\/$/, ''));
}

describe('API documentation', () => {
  const spec = buildOpenApi();
  const documented = new Set(Object.entries<any>(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m} ${p}`)));

  it('documents every route that actually exists (no drift)', () => {
    const real = routes();
    expect(real.length).toBeGreaterThan(80);
    expect(real.filter((r) => !documented.has(r))).toEqual([]);
  });

  it('documents only routes that exist', () => {
    const real = new Set(routes());
    expect([...documented].filter((d) => !real.has(d))).toEqual([]);
  });

  it('every operation lists roles, error responses and a request example where a body exists', () => {
    for (const [p, ops] of Object.entries<any>(spec.paths)) {
      for (const [m, op] of Object.entries<any>(ops)) {
        expect(op['x-roles'], `${m} ${p}`).toBeTruthy();
        expect(op.responses['500'], `${m} ${p}`).toBeTruthy();
        if (op.requestBody) expect(op.requestBody.content['application/json'].example, `${m} ${p}`).toBeTruthy();
      }
    }
  });

  it('serves the spec and Swagger UI; Postman collection covers all operations', async () => {
    expect((await api().get('/api/openapi.json')).body.openapi).toBe('3.0.3');
    expect((await api().get('/api/docs/')).status).toBe(200);
    const pm = buildPostman();
    expect(pm.item.flatMap((f: any) => f.item).length).toBe(documented.size);
  });
});
