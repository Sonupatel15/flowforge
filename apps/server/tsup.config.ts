import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/seedCli.ts', 'src/adminCli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // Bundle the workspace packages (they ship TypeScript source); keep real npm deps external.
  noExternal: ['@flowforge/shared', '@flowforge/backend'],
});
