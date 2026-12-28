import { BoardRepository, createSmtpMailer, seedDatabase } from '@flowforge/backend';
import { serve } from '@hono/node-server';

import { createServerApp } from './app.js';
import { config, readBackendConfig, readMailSenders } from './config.js';
import { openNodeTlsSocket } from './nodeTls.js';
import { SqliteDatabase } from './sqliteDatabase.js';

async function main(): Promise<void> {
  const db = new SqliteDatabase(config.dbPath);
  const backendConfig = readBackendConfig();
  const mailer = createSmtpMailer(
    { senders: readMailSenders(), smtpHost: config.smtpHost, smtpPort: config.smtpPort },
    openNodeTlsSocket,
  );

  const app = await createServerApp({
    db,
    config: backendConfig,
    mailer,
    staticDir: config.webDistDir,
  });

  const repo = new BoardRepository(db);
  if (await repo.isEmpty()) {
    await seedDatabase(repo);
    console.log('[flowforge] Empty database – loaded the "Org Overview" seed board.');
  }

  const server = serve({ fetch: app.fetch, port: config.port }, () => {
    console.log(`[flowforge] API listening on http://localhost:${config.port}`);
    console.log(`[flowforge] Database: ${config.dbPath}`);
    console.log(
      `[flowforge] Accounts: ${backendConfig.authEnabled ? 'on' : 'off'} · Google sign-in: ${
        backendConfig.googleClientId ? 'on' : 'off'
      } · Emails: ${mailer ? 'on' : 'off (set MAIL_SENDERS to send reset / confirmation emails)'}`,
    );
  });

  function shutdown(): void {
    server.close();
    db.close();
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  console.error('[flowforge] Server failed to start:', error);
  process.exit(1);
});
