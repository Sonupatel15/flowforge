import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db.js';
import { BoardRepository } from './repository.js';
import { seedDatabase } from './seed.js';

function main(): void {
  const db = openDatabase(config.dbPath);
  const repo = new BoardRepository(db);

  if (repo.isEmpty()) {
    seedDatabase(repo);
    console.log('[flowforge] Empty database – loaded the "Org Overview" seed board.');
  }

  const app = createApp({ repo, staticDir: config.webDistDir });
  const server = app.listen(config.port, () => {
    console.log(`[flowforge] API listening on http://localhost:${config.port}`);
    console.log(`[flowforge] Database: ${config.dbPath}`);
  });

  function shutdown(): void {
    server.close();
    db.close();
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
