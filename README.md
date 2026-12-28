# FlowForge – Multi-Sheet System Design & Workflow Whiteboard

FlowForge is a browser-based whiteboard for **System Design**, **org/role mapping**, **database schemas**, and **brainstorming**. It saves unlimited sheets locally in your browser (IndexedDB) and deploys as a static site on **Cloudflare Pages**.

## Key Features

- **Unlimited Browser-Saved Sheets**: Create, rename, reorder, color-code, duplicate, and delete sheets in the bottom tab bar, with built-in Version History checkpoints.
- **Component Library & Multi-Use-Case Templates**: Searchable drag-and-drop stencils (AWS, GCP, Azure, Cloudflare, Kubernetes, Docker, PostgreSQL, MongoDB, Redis, Kafka, Vector DB, etc.) plus templates for System Design, Org & Roles, Agile Delivery, Customer Funnels, Incident Runbooks, ER Database Schemas, and Sticky Brainstorms.
- **Flexible Canvas & Typography**:
  - 13 resizable shapes (Rich I/O Card, Rectangle, Diamond, Database Cylinder, Pill, Hexagon, Circle, Auto-growing Sticky Note, Text Label, Cloud Frame, Image, Code Block, ER Table)
  - 5 writing fonts (`Sans`, `Handwritten`, `Cursive`, `Serif`, `Mono`), text sizes (`S–XL`), alignment, custom logo uploads, Excalidraw Sketch Mode, Freehand Pen/Highlighter, and a glowing Laser Pointer
  - Command Palette (`Ctrl+K`), Platform Guide, Workshop Timer (presets + custom minutes), Zen Mode (`Alt+Z`), Copy/Paste (`Ctrl+C`/`Ctrl+V`), Grouping (`Ctrl+G`), and 2D/3D views
- **Exports & Interoperability**:
  - High-resolution PNG (`2×`, `3×`, `4×` + transparent option), Copy PNG to clipboard, and Vector SVG
  - `.excalidraw` export/import, `.drawio` export/import, Mermaid (`.mmd`) export/import, Docker Compose & OpenAPI import
  - Interactive HTML report, single/multi-sheet PDF, Markdown, CSV, WebM walkthrough recording, shareable URLs (`#state=...`), and full workbook backups
- **Sharing, templates & offline**:
  - Share links with a permission (view / comment / edit) and an expiry (1, 7, 30 days or a custom date). There are no accounts, so these limits are enforced by the app, not a server: someone who edits the link can remove them.
  - "Save as template" from any sheet; "My & team templates" in the library (rename, delete, export/import `.flowforge-template.json` files to share with a team). Templates are stored in the browser, also in server mode.
  - Installable app with offline support (service worker generated at build time); in server mode, edits made offline are kept in the browser and synced on reconnect.
  - Undo history panel: a list of recent changes you can click to jump back (or forward) to.

## Deploy to Cloudflare (Workers + D1)

Signed-out visitors keep using browser storage (IndexedDB) with no backend. Signed-in users (email + password or Google) get cloud sheets in **Cloudflare D1** and can share them by email as *view*, *comment* or *edit*. The Worker in `apps/worker` serves `/api/*`, and everything else is the static web app.

1. Create the databases with `npx wrangler d1 create flowforge` (production) and `npx wrangler d1 create flowforge-preview` (pull requests), then paste each printed `database_id` into `wrangler.toml`.
2. In the Cloudflare dashboard, add the secret `MAIL_SENDERS` and the text variable `GOOGLE_CLIENT_ID`.
3. Set the build command to `pnpm install --frozen-lockfile --filter @flowforge/web... --filter @flowforge/worker... && pnpm build:web` and the deploy command to `pnpm cf:deploy`. This applies the SQL files in `db/migrations/` to the production database, then deploys. Pull requests deploy to a separate `flowforge-preview` Worker with its own database (`pnpm cf:deploy:preview`).

The full guide, covering every key name, value format and dashboard location, is in [CLOUDFLARE_DEPLOYMENT.md](./CLOUDFLARE_DEPLOYMENT.md).

> To import any previously backed-up `.flowforge.json` boards from your local `temp/` folder, click **Export → Import (.flowforge.json / .excalidraw / .mmd)…** in the top bar.

---

## Screenshots

| 2D editor                                    | Details panel                                        |
| -------------------------------------------- | ---------------------------------------------------- |
| ![2D editor](docs/screenshots/editor-2d.png) | ![Details panel](docs/screenshots/details-panel.png) |

| 3D explain view                             | Presentation mode                                |
| ------------------------------------------- | ------------------------------------------------ |
| ![3D view](docs/screenshots/explain-3d.png) | ![Presentation](docs/screenshots/present-2d.png) |

| “What reaches this?”                                    | View-only link, dark theme                        |
| ------------------------------------------------------- | ------------------------------------------------- |
| ![What reaches this](docs/screenshots/what-reaches.png) | ![View only](docs/screenshots/view-only-dark.png) |

---

## Requirements

| Tool             | Version                        | Notes                                                  |
| ---------------- | ------------------------------ | ------------------------------------------------------ |
| Node.js          | 20, 22 or 24 (LTS recommended) | <https://nodejs.org> – use the Windows installer (x64) |
| pnpm             | 9 or newer                     | Enabled through Corepack (see below)                   |
| A modern browser | Chrome, Edge or Firefox        | The 3D view needs WebGL (hardware acceleration on)     |

`better-sqlite3` ships ready-made Windows binaries for the Node versions above, so **no C++ build tools are needed** in the normal case.

---

## Setup on Windows (step by step)

Open **PowerShell** (or Windows Terminal) and run:

```powershell
# 1. Check Node.js is installed (should print v20.x, v22.x or v24.x)
node -v

# 2. Enable pnpm (one time). If you get a permission error, run PowerShell as Administrator.
corepack enable
pnpm -v

# 3. Unzip the project and go into the folder
cd C:\path\to\flowforge

# 4. (Optional) create your own settings file
Copy-Item .env.example .env

# 5. Install everything (web, server and shared packages)
pnpm install

# 6. Start the app in development mode
pnpm dev
```

Then open **<http://localhost:5173>** in your browser.

- The first time you open the app it asks for your name (stored in your browser) – it is recorded as `createdBy` on things you add.
- On the first run the database is empty, so the **“Org Overview”** example board is loaded automatically.
- Stop the app with `Ctrl + C` in the terminal.

> If `pnpm install` prints **“Ignored build scripts: better-sqlite3”**, run `pnpm approve-builds`, select `better-sqlite3` and `esbuild` (space bar, then Enter), and run `pnpm install` again. The workspace file already allows these two packages, so you normally won’t see this.

### Running a production build

```powershell
pnpm build      # builds the web app and the server
pnpm start      # serves everything from http://localhost:4000
```

### Sharing with colleagues on your network

`pnpm start` (or `pnpm dev`) listens on all network interfaces. Find your IP with `ipconfig` and share:

- production build: `http://<your-ip>:4000`
- development: `http://<your-ip>:5173`

Windows Firewall may ask you to allow Node.js the first time – allow it on **private** networks.

---

## Scripts

Run all scripts from the repository root.

| Command          | What it does                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm install`   | Installs all packages in the monorepo                                                              |
| `pnpm dev`       | Runs the server (:4000) and the web app (:5173) together; the web app proxies `/api` to the server |
| `pnpm build`     | Builds the web app (`apps/web/dist`) and the server (`apps/server/dist`)                           |
| `pnpm start`     | Serves the built web app and the API from Express on :4000                                         |
| `pnpm seed`      | **Resets the database** and loads the “Org Overview” seed board again                              |
| `pnpm admin reset-link <email>` | Prints a one-time password-reset link (24 h) for an account, for servers without email. Add `--d1 --url https://your.site` for Cloudflare: it prints the `wrangler d1 execute` command to run |
| `pnpm lint`      | ESLint for the whole repo                                                                          |
| `pnpm format`    | Formats everything with Prettier                                                                   |
| `pnpm typecheck` | Strict TypeScript check of every package                                                           |
| `pnpm test`      | Unit tests (Vitest) for the shared schemas, the editor store and the API routes (Supertest)        |

### Configuration (`.env`)

| Variable  | Default             | Meaning                                                           |
| --------- | ------------------- | ----------------------------------------------------------------- |
| `PORT`    | `4000`              | Port of the API server (and of the app after `pnpm build`)        |
| `DB_PATH` | `./data/flowforge.db` | SQLite file. Relative paths are resolved from the repository root |
| `GOOGLE_CLIENT_ID` | *(empty)* | Google OAuth Web client ID. Shows "Continue with Google" when set |
| `MAIL_SENDERS` | *(empty)* | JSON list of Gmail senders for password-reset emails, for example `[{"email":"a@x.org","appPassword":"abcd efgh ijkl mnop","displayName":"FlowForge"}]` |
| `APP_URL` | request origin | Base URL used in email links |
| `ALLOW_ANONYMOUS_SHEETS` | `true` | Sheets without an owner work without signing in (the local default) |
| `AUTH_ENABLED` | `true` | Set to `false` to hide sign-in |

If port 4000 is in use, change `PORT` in `.env` **and** the proxy target in `apps/web/vite.config.ts`.

---

## Using FlowForge

### Layout

- **Top bar** – board selector, search, 2D/3D toggle, Present, Export, theme, keyboard help, your name.
- **Left toolbar** – add role, auto-layout (top-down / left-right), filters & legend, fit to view, undo/redo and the undo history panel.
- **Canvas** – the graph.
- **Right panel** – details of whatever is selected (collapsible). With nothing selected it shows a board overview.

### Building a map (2D editor)

| To…                | Do this                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------- |
| Add a role         | Double-click the canvas, press **N**, use the **+** button, or right-click → _Add role here_ |
| Rename a role      | Double-click its title on the card, or edit the title in the details panel                   |
| Connect two roles  | Hover a role, drag from one of its dots to another role                                      |
| Edit details       | Click a role or a connection – the right panel opens                                         |
| Move               | Drag; hold **Shift** and drag on empty canvas to box-select several                          |
| Duplicate / delete | **Ctrl + D** / **Del** (also in the right-click menu)                                        |
| Tidy up            | **L** (top-down) or **Shift + L** (left-right) auto-layout                                   |
| Undo / redo        | **Ctrl + Z** / **Ctrl + Y**                                                                  |
| Find a role        | **Ctrl + K**, type, press Enter – the view moves to it                                       |

Changes save automatically; the panel header shows **Saving… → Saved**.

### Explaining

- **Focus** (details panel or right-click) highlights a role and its direct connections.
- **What reaches this?** highlights everything that eventually flows into a role.
- **Filters** (funnel icon) hide role categories or connection types.
- **3D view** (press **G**) – click a sphere to fly the camera to it and see a floating card; hover a line to see what flows; use _Auto-rotate_ and _Reset camera_ at the bottom left.

### Presenting a story

1. **Present → Edit stories…** – create a story and add steps. Each step points at a role or a connection and has a title and a caption. _Add current selection_ adds whatever is selected on the canvas.
2. **Present → _story name_** (or press **P** for the first story).
3. Use **→ / Space** and **←** to move between steps; **Esc** exits. You can switch between 2D and 3D while presenting.

The seed board includes the **Revenue Loss Flow** story.

### Sharing, import and export

- **Export → Copy view-only link** gives a link like `/board/<id>?mode=view`. People with the link can look, search, focus and present, but not edit.
- **Export → Export board as JSON / Import board from JSON** – move boards between machines or keep backups.
- **Export → Export as PNG / SVG** saves the current view as an image (SVG is available in 2D).
- When someone else changes the board you are looking at, it updates automatically and a small notification shows who did it.

### Keyboard shortcuts

Press **?** in the app to see them all.

| Key                                             | Action                                      |
| ----------------------------------------------- | ------------------------------------------- |
| `?`                                             | Keyboard help                               |
| `Ctrl + K` or `/`                               | Search roles                                |
| `N`                                             | Add a role                                  |
| `Del` / `Backspace`                             | Delete selection                            |
| `Ctrl + D`                                      | Duplicate selected roles                    |
| `Ctrl + Z` / `Ctrl + Y` (or `Ctrl + Shift + Z`) | Undo / redo                                 |
| `L` / `Shift + L`                               | Auto-layout top-down / left-right           |
| `F`                                             | Fit everything in view                      |
| `G`                                             | Switch between 2D and 3D                    |
| `P`                                             | Present the first story                     |
| `→` `Space` / `←`                               | Next / previous step while presenting       |
| `Esc`                                           | Clear selection and focus / stop presenting |

---

## Adding a new board

**From the app:** click the board name in the top bar → **New board…**, type a name, press Enter. Boards can be renamed or deleted from the same menu.

**From a JSON file:** export any board (Export → Export board as JSON), edit the file if you like, then **Export → Import board from JSON…**. Imported boards always get fresh ids, so you can import the same file many times.

**From the API (PowerShell):**

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/boards `
  -ContentType 'application/json' `
  -Body '{ "name": "Revenue Loss Flow", "description": "How a bug becomes churn risk" }'
```

The body may also include `nodes`, `edges` and `stories` (same shape as the `board` object inside an exported JSON file).

---

## Data model

### Role (node)

| Field         | Type            | Notes                                                                 |
| ------------- | --------------- | --------------------------------------------------------------------- |
| `id`          | string (uuid)   |                                                                       |
| `boardId`     | string          | Board the role belongs to                                             |
| `title`       | string          | e.g. “Senior Product Manager” (required)                              |
| `oneLiner`    | string          | One-line simple definition                                            |
| `description` | markdown string | Detailed explanation                                                  |
| `inputs`      | string[]        | What they receive                                                     |
| `outputs`     | string[]        | What they produce                                                     |
| `outcome`     | string          | Business outcome, e.g. “Protects revenue”                             |
| `category`    | enum            | `revenue`, `customer`, `product`, `delivery`, `engineering`, `custom` |
| `color`       | string \| null  | `null` = automatic colour from the category; otherwise `#rrggbb`      |
| `icon`        | string          | lucide icon name, e.g. `Handshake`                                    |
| `position`    | `{ x, y }`      | Position in the 2D editor                                             |
| `tags`        | string[]        |                                                                       |
| `createdBy`   | string          | Name entered on first visit                                           |
| `updatedAt`   | ISO date string | Set by the server                                                     |

### Connection (edge)

| Field                    | Type            | Notes                                                                                  |
| ------------------------ | --------------- | -------------------------------------------------------------------------------------- |
| `id`                     | string          |                                                                                        |
| `boardId`                | string          |                                                                                        |
| `source` / `target`      | role id         | Must be roles on the same board                                                        |
| `label`                  | string          | Short text on the line, e.g. “bugs”                                                    |
| `whatFlows`              | string          | What is passed along                                                                   |
| `description`            | markdown string |                                                                                        |
| `outcome`                | string          | Result of the interaction                                                              |
| `type`                   | enum            | `planned-work`, `escalation`, `feedback`, `bug`, `revenue`, `custom` (sets the colour) |
| `direction`              | enum            | `one-way`, `two-way`                                                                   |
| `style`                  | enum            | `solid`, `dashed`, `animated`                                                          |
| `createdBy`, `updatedAt` | string          |                                                                                        |

### Board

`id`, `name`, `description`, `nodes[]`, `edges[]`, `stories[]`, `createdAt`, `updatedAt`.

A **story** is `{ id, name, steps[] }`; a **step** is `{ id, targetType: 'node' | 'edge', targetId, title, caption }`.

All schemas live in `packages/shared/src/schemas.ts` (zod) and are used by **both** the server (request validation) and the web app (import validation).

---

## REST API

Base URL: `http://localhost:4000/api`. All input is validated with zod; errors look like
`{ "error": "Some fields are invalid.", "details": [{ "path": "title", "message": "Title is required" }] }`.

| Method & path            | Purpose                                                                        |
| ------------------------ | ------------------------------------------------------------------------------ |
| `GET /boards`            | List boards (with role and connection counts)                                  |
| `POST /boards`           | Create a board (optionally with `nodes`, `edges`, `stories` – used for import) |
| `GET /boards/:id`        | Full board with roles, connections and stories                                 |
| `PUT /boards/:id`        | Update `name`, `description` and/or `stories`                                  |
| `DELETE /boards/:id`     | Delete a board and everything on it                                            |
| `POST /boards/:id/nodes` | Create a role (an `id` may be supplied by the client)                          |
| `PATCH /nodes/:id`       | Update some fields of a role                                                   |
| `DELETE /nodes/:id`      | Delete a role and its connections                                              |
| `POST /boards/:id/edges` | Create a connection                                                            |
| `PATCH /edges/:id`       | Update some fields of a connection                                             |
| `DELETE /edges/:id`      | Delete a connection                                                            |
| `GET /boards/:id/events` | Server-Sent Events stream: `board-updated` / `board-deleted`                   |
| `GET /health`            | Health check                                                                   |

Optional request headers: `X-User-Name` (URI-encoded name used for `createdBy`) and `X-Client-Id` (lets a browser tab ignore live events it caused itself).

---

## How it works (short version)

- The web app keeps the board in a **Zustand** store with snapshot-based **undo/redo** (fast typing in one field is merged into one undo step).
- A small **sync engine** (`apps/web/src/lib/syncEngine.ts`) compares the store with the last saved version every ~0.5 s and sends only the needed `POST/PATCH/DELETE` calls – so undo/redo is saved like any other change.
- The server broadcasts a **Server-Sent Event** after every change; other open tabs fetch the latest board.
- The 3D view is lazy-loaded, so the 2D editor opens fast.

---

## Troubleshooting

| Problem                           | Fix                                                                                                                                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm` is not recognised          | Run `corepack enable` (as Administrator if needed), or `npm install -g pnpm`                                                                                            |
| `better-sqlite3` fails to install | Use Node 20, 22 or 24 (x64). Delete `node_modules` and run `pnpm install` again. As a last resort install “Desktop development with C++” from Visual Studio Build Tools |
| “Ignored build scripts” warning   | `pnpm approve-builds` → select `better-sqlite3` and `esbuild` → `pnpm install`                                                                                          |
| Port 4000 or 5173 already in use  | Change `PORT` in `.env` (and the proxy in `apps/web/vite.config.ts`), or close the other program                                                                        |
| 3D view says it could not start   | Turn on _Use hardware acceleration_ in the browser settings, then reload                                                                                                |
| Want to start over                | `pnpm seed` resets the database to the example board                                                                                                                    |

---

## Folder structure

```
flowforge/
├─ apps/
│  ├─ server/                     Local Node host (Hono + better-sqlite3 file)
│  │  └─ src/
│  │     ├─ index.ts              Starts the server, seeds an empty database
│  │     ├─ app.ts                Mounts the shared API + serves the static web app
│  │     ├─ config.ts             Settings from .env
│  │     ├─ sqliteDatabase.ts     better-sqlite3 adapter for SqlDatabase
│  │     ├─ seedCli.ts            `pnpm seed`
│  │     ├─ adminCli.ts           `pnpm admin reset-link` (password-reset links without email)
│  │     └─ __tests__/            API, auth and mail tests (Supertest)
│  ├─ worker/                     Cloudflare Worker host (D1 adapter, BoardRoom Durable Object)
│  └─ web/                        React 18 + Vite + Tailwind + shadcn/ui
│     └─ src/
│        ├─ App.tsx               Layout, loading states, 2D/3D switch
│        ├─ store/graphStore.ts   Board data, selection, undo/redo
│        ├─ store/uiStore.ts      View mode, theme, filters, focus, presentation
│        ├─ lib/syncEngine.ts     Autosave + live updates
│        ├─ lib/sync.ts           Diff between two graph snapshots → API calls
│        ├─ lib/actions.ts        User actions shared by toolbar, menus and shortcuts
│        ├─ lib/highlight.ts      Focus / "what reaches this" / filters
│        ├─ lib/layout.ts         dagre auto-layout
│        ├─ components/editor/    2D editor (React Flow): role cards, floating edges, context menu
│        ├─ components/view3d/    3D view (react-force-graph-3d), floating card
│        ├─ components/details/   Right panel: role/connection editors, chips, markdown
│        ├─ components/present/   Presentation overlay and story editor
│        ├─ components/layout/    Top bar, board menu, search, left toolbar
│        ├─ components/dialogs/   Name prompt, help, confirm/prompt dialogs
│        ├─ components/ui/        shadcn/ui components
│        └─ __tests__/            Store, sync and highlight tests
├─ db/migrations/                Database schema as numbered SQL files (D1 and local SQLite; see db/README.md)
├─ packages/
│  ├─ backend/                    Runtime- and database-neutral API: routes, repository, auth, mail, schema migrations
│  └─ shared/                     zod schemas + TypeScript types + colour constants
├─ docs/screenshots/              Images used in this README
├─ .env.example                   PORT, DB_PATH
├─ eslint.config.js, .prettierrc.json
└─ pnpm-workspace.yaml
```
