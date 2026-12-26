import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

/** Repository root. Works from both `src/` (tsx) and `dist/` (built) because both sit one level below apps/server. */
export const ROOT_DIR = path.resolve(currentDir, '..', '..', '..');

dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });

const DEFAULT_PORT = 4000;
const DEFAULT_DB_PATH = './data/flowforge.db';

function readPort(): number {
  const rawPort = process.env.PORT;
  if (!rawPort) {
    return DEFAULT_PORT;
  }
  const port = Number.parseInt(rawPort, 10);
  if (Number.isNaN(port) || port <= 0) {
    throw new Error(`Invalid PORT value "${rawPort}" – expected a positive number.`);
  }
  return port;
}

function readDbPath(): string {
  const rawPath = process.env.DB_PATH || DEFAULT_DB_PATH;
  if (rawPath === ':memory:') {
    return rawPath;
  }
  return path.isAbsolute(rawPath) ? rawPath : path.resolve(ROOT_DIR, rawPath);
}

export const config = {
  port: readPort(),
  dbPath: readDbPath(),
  webDistDir: path.join(ROOT_DIR, 'apps', 'web', 'dist'),
};
