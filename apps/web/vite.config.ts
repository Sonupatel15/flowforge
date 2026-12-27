import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { serviceWorkerPlugin } from './serviceWorkerPlugin';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Vendor groups that change rarely, so browsers keep them cached across deploys. Only libraries
 * the first paint needs are listed here; everything reached through a dynamic import (3D view,
 * markdown, dialogs, export helpers) is left to Rollup so it stays in its own lazy chunk.
 */
const VENDOR_CHUNKS: Record<string, string[]> = {
  'vendor-react': ['react', 'react-dom', 'scheduler', 'zustand', 'use-sync-external-store'],
  'vendor-motion': ['framer-motion', 'motion-dom', 'motion-utils'],
  'vendor-flow': ['@xyflow/react', '@xyflow/system', '@dagrejs/dagre', 'classcat'],
  'vendor-radix': ['@radix-ui', '@floating-ui', 'react-remove-scroll', 'react-remove-scroll-bar'],
  'vendor-three': ['three'],
};

function packageNameOf(id: string): string | null {
  const marker = 'node_modules/';
  const normalized = id.replace(/\\/g, '/');
  const index = normalized.lastIndexOf(marker);
  if (index === -1) return null;
  const parts = normalized.slice(index + marker.length).split('/');
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
}

function vendorChunkFor(id: string): string | undefined {
  const name = packageNameOf(id);
  if (!name) return undefined;
  for (const [chunk, packages] of Object.entries(VENDOR_CHUNKS)) {
    if (packages.some((pkg) => name === pkg || name.startsWith(`${pkg}/`))) return chunk;
  }
  return undefined;
}

export default defineConfig({
  plugins: [react(), serviceWorkerPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(currentDir, 'src'),
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: vendorChunkFor,
      },
    },
  },
});
