import { config } from './config.js';
import { openDatabase } from './db.js';
import { BoardRepository } from './repository.js';
import { seedDatabase } from './seed.js';

const db = openDatabase(config.dbPath);
const repo = new BoardRepository(db);

repo.deleteEverything();
const board = seedDatabase(repo);
db.close();

console.log(`[flowforge] Database reset: ${config.dbPath}`);
console.log(
  `[flowforge] Seeded "${board.name}" with ${board.nodes.length} roles and ${board.edges.length} connections.`,
);
