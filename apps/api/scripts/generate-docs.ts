import fs from 'node:fs';
import path from 'node:path';
import { buildOpenApi, buildPostman } from '../src/docs/spec';

const out = path.resolve(__dirname, '../../../docs/api');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'openapi.json'), JSON.stringify(buildOpenApi(), null, 2));
fs.writeFileSync(path.join(out, 'medicore.postman_collection.json'), JSON.stringify(buildPostman(), null, 2));
console.log('Wrote docs/api/openapi.json and medicore.postman_collection.json');
