import fs from 'node:fs';
import path from 'node:path';

import type { ApiErrorBody } from '@flowforge/shared';
import cors from 'cors';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { ZodError } from 'zod';

import { HttpError } from './errors.js';
import { EventHub } from './events.js';
import type { BoardRepository } from './repository.js';
import { createBoardRouter } from './routes/boards.js';
import { createElementRouter } from './routes/elements.js';

export interface AppOptions {
  repo: BoardRepository;
  hub?: EventHub;
  /** Folder with the built web app. When present, Express serves it (used by `pnpm start`). */
  staticDir?: string;
}

const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof ZodError) {
    const body: ApiErrorBody = {
      error: 'Some fields are invalid.',
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
    res.status(400).json(body);
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message } satisfies ApiErrorBody);
    return;
  }
  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: 'Request body is not valid JSON.' } satisfies ApiErrorBody);
    return;
  }
  console.error('[flowforge] Unexpected error:', error);
  res.status(500).json({ error: 'Something went wrong on the server.' } satisfies ApiErrorBody);
};

export function createApp({ repo, hub = new EventHub(), staticDir }: AppOptions): Express {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/boards', createBoardRouter(repo, hub));
  app.use('/api', createElementRouter(repo, hub));
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' } satisfies ApiErrorBody);
  });

  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
