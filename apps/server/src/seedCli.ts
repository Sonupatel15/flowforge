import { BoardRepository, seedDatabase } from '@flowforge/backend';

import { config } from './config.js';
import { applyMigrations } from './migrations.js';
import { SqliteDatabase } from './sqliteDatabase.js';

const db = new SqliteDatabase(config.dbPath);
applyMigrations(db, config.migrationsDir);
const repo = new BoardRepository(db);

await repo.deleteEverything();
const board = await seedDatabase(repo);
db.close();

console.log(`[flowforge] Database reset: ${config.dbPath}`);
console.log(
  `[flowforge] Seeded "${board.name}" with ${board.nodes.length} roles and ${board.edges.length} connections.`,
);
