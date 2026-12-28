# Database migrations

`db/migrations/` holds the database schema as numbered SQL files (SQLite dialect). The same files are used everywhere:

| Where | Who applies them | When |
| --- | --- | --- |
| Cloudflare production (D1 `flowforge`) | `pnpm cf:deploy` (`wrangler d1 migrations apply DB --remote`) | Every build of `main`, before the new code goes live |
| Cloudflare preview (D1 `flowforge-preview`) | `pnpm cf:deploy:preview` | Every build of a PR / non-`main` branch |
| Local Node server (`pnpm dev`, `pnpm start`, tests) | `apps/server/src/migrations.ts` | On start-up |
| Local `wrangler dev` | `pnpm db:migrate:local` | By hand |

Applied files are recorded in the `d1_migrations` table (the same table Wrangler uses), so each file runs once per database.

## Changing the schema

1. Add a new file with the next number, e.g. `0003_add_board_archive.sql`:
   ```powershell
   npx wrangler d1 migrations create DB add_board_archive
   ```
   Wrangler names the file for you, or you can create it by hand.
2. Write plain SQL. Do **not** use `BEGIN` / `COMMIT`, because D1 manages transactions itself.
3. Keep changes **additive**, for example new tables, new columns with a default, or new indexes. The migration runs *before* the new code is deployed, so the version still live must keep working for a moment.
4. **Never edit or rename a file that has been merged.** It has already run on production. To fix one, add another file.
5. Run `pnpm test`. The server tests build a fresh database from these files.
