import { defineConfig } from 'tsup';

// Workspace packages ship as TypeScript sources, so they must be bundled; npm dependencies stay external.
export default defineConfig({
  entry: ['src/server.ts', 'src/db/migrate.ts', 'src/db/seed.ts', 'src/db/bootstrap-admin.ts'],
  format: ['cjs'], clean: true, sourcemap: false,
  noExternal: [/^@medicore\//],
});
