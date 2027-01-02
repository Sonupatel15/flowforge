# FlowForge – Multi-Sheet System Design & Workflow Whiteboard

FlowForge is a browser-based whiteboard for **System Design**, **org/role mapping**, **database schemas**, and **brainstorming**. It saves unlimited sheets locally in your browser (IndexedDB) and deploys as a static site on **Cloudflare Pages**.

## Key Features

- **Unlimited Browser-Saved Sheets**: Create, rename, reorder, color-code, duplicate, and delete sheets in the bottom tab bar, with built-in Version History checkpoints.
- **Component Library & Multi-Use-Case Templates**: Searchable drag-and-drop stencils (AWS, GCP, Azure, Cloudflare, Kubernetes, Docker, PostgreSQL, MongoDB, Redis, Kafka, Vector DB, etc.) plus templates for System Design, Org & Roles, Agile Delivery, Customer Funnels, Incident Runbooks, ER Database Schemas, Sticky Brainstorms, and business / people / product processes (purchase approval, support escalation, sales pipeline, hiring, employee onboarding, user journey map, OKR tree, content publishing, CI/CD release). New sheets from a template are spread out so every arrow and its label stays readable.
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
  - Installable app with offline support (service worker generated at build time); in server mode, edits made offline are kept in the browser and synced on reconnect. The top-bar _Install app_ button is hidden for now; turn it on with `APP_CONFIG.features.showInstallApp` in `packages/shared/src/appConfig.ts`.
  - Undo history panel: a list of recent changes you can click to jump back (or forward) to.

## Deploy to Cloudflare (Workers + D1)

Signed-out visitors keep using browser storage (IndexedDB) with no backend. Signed-in users (email + password or Google) get cloud sheets in **Cloudflare D1** and can share them by email as _view_, _comment_ or _edit_. The Worker in `apps/worker` serves `/api/*`, and everything else is the static web app.

1. Create the databases with `npx wrangler d1 create flowforge` (production) and `npx wrangler d1 create flowforge-preview` (pull requests), then paste each printed `database_id` into `wrangler.toml`.
2. In the Cloudflare dashboard, add the secret `MAIL_SENDERS`. Put `GOOGLE_CLIENT_ID` and `ADMIN_EMAILS` (your own address) in `wrangler.toml` `[vars]`; a text variable added only in the dashboard is removed by the next deploy.
3. Set the build command to `pnpm install --frozen-lockfile --filter @flowforge/web... --filter @flowforge/worker... && pnpm build:web` and the deploy command to `pnpm cf:deploy`. This applies the SQL files in `db/migrations/` to the production database, then deploys. Pull requests deploy to a separate `flowforge-preview` Worker with its own database (`pnpm cf:deploy:preview`).

Limits (sheets without signing in, the default plan's sheet count, rate limits, link lifetimes) are in [`packages/shared/src/appConfig.ts`](./packages/shared/src/appConfig.ts). Extra plans (e.g. "Pro" with 50 sheets) are created and granted to people in **Account menu → Admin console**, which also shows whether emails are working and why not.

The full guide, covering every key name, value format and dashboard location, is in [CLOUDFLARE_DEPLOYMENT.md](./CLOUDFLARE_DEPLOYMENT.md).

> To import any previously backed-up `.flowforge.json` boards from your local `temp/` folder, click **Import → Import file…** in the top bar.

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

| Tool             | Version                        | Notes                                                                                               |
| ---------------- | ------------------------------ | --------------------------------------------------------------------------------------------------- |
| Node.js          | 20, 22 or 24 (LTS recommended) | <https://nodejs.org> – use the Windows installer (x64)                                              |
| pnpm             | 9 or newer                     | Enabled through Corepack (see below)                                                                |
| A modern browser | Chrome, Edge or Firefox        | The full 3D view needs WebGL 2 (hardware acceleration on); without it a lightweight 3D view is used |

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

| Command                         | What it does                                                                                                                                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                  | Installs all packages in the monorepo                                                                                                                                                         |
| `pnpm dev`                      | Runs the server (:4000) and the web app (:5173) together; the web app proxies `/api` to the server                                                                                            |
| `pnpm build`                    | Builds the web app (`apps/web/dist`) and the server (`apps/server/dist`)                                                                                                                      |
| `pnpm start`                    | Serves the built web app and the API from Express on :4000                                                                                                                                    |
| `pnpm seed`                     | **Resets the database** and loads the “Org Overview” seed board again                                                                                                                         |
| `pnpm admin reset-link <email>` | Prints a one-time password-reset link (24 h) for an account, for servers without email. Add `--d1 --url https://your.site` for Cloudflare: it prints the `wrangler d1 execute` command to run |
| `pnpm lint`                     | ESLint for the whole repo                                                                                                                                                                     |
| `pnpm format`                   | Formats everything with Prettier                                                                                                                                                              |
| `pnpm typecheck`                | Strict TypeScript check of every package                                                                                                                                                      |
| `pnpm test`                     | Unit tests (Vitest) for the shared schemas, the editor store and the API routes (Supertest)                                                                                                   |

### Configuration (`.env`)

| Variable                 | Default               | Meaning                                                                                                                                                 |
| ------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                   | `4000`                | Port of the API server (and of the app after `pnpm build`)                                                                                              |
| `DB_PATH`                | `./data/flowforge.db` | SQLite file. Relative paths are resolved from the repository root                                                                                       |
| `GOOGLE_CLIENT_ID`       | _(empty)_             | Google OAuth Web client ID. Shows "Continue with Google" when set                                                                                       |
| `MAIL_SENDERS`           | _(empty)_             | JSON list of Gmail senders for password-reset emails, for example `[{"email":"a@x.org","appPassword":"abcd efgh ijkl mnop","displayName":"FlowForge"}]` |
| `APP_URL`                | request origin        | Base URL used in email links                                                                                                                            |
| `ALLOW_ANONYMOUS_SHEETS` | `true`                | Sheets without an owner work without signing in (the local default)                                                                                     |
| `AUTH_ENABLED`           | `true`                | Set to `false` to hide sign-in                                                                                                                          |
| `ADMIN_EMAILS`           | _(empty)_             | Comma-separated administrators (Admin console). Counts once the address is confirmed, so sign up with it before relying on it on a server without email |

If port 4000 is in use, change `PORT` in `.env` **and** the proxy target in `apps/web/vite.config.ts`.

---

## Using FlowForge

### Layout

- **Top bar** – board selector, search (cards, connections, comments and replies, story steps, plus features, library components, templates and other sheets), Guide, **Collaborate** (people, @attention, dot voting and the workshop timer in one place; a running vote or timer also shows as a chip), screenshot, 2D/3D toggle, Preview, Import, Export, Share, More, your name.
- **Left toolbar** – add element (the _Connect_ tool and _Swimlane_ are in this group), draw (pen, highlighter, whole-stroke or partial eraser), comments (every comment thread on the sheet with replies and a red badge for comments that are new since you last looked; click one to jump to it), lasso select (**Shift + V**: draw any shape around cards to select them, e.g. what belongs to one lane; Shift adds to the selection), auto-layout (top-down / left-right), filters & legend, fit to view, undo/redo and the undo history panel.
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

More editing tools:

- **Quick insert** (**Ctrl + /**) – search shapes, system-design components and your templates, then press Enter.
- **Tab / Shift + Tab** walks through the roles in flow order; a quick tap on **Space** opens a preview of the selected role.
- **Layers panel** (More menu or command palette) – items in stacking order, grouped by frame / lane: show or hide, lock, multi-select, drag to change the stacking order.
- **Linked copies (masters)** – right-click → _Make instance (linked copy)_. Instances follow the master's look and text on the same sheet; _Reset to master_ and _Detach_ are in the same menu.
- **Connections** – connect a role to itself (_Connect to itself (loop)_), lock a connection (right-click or the Details panel), set **Via** to the role a flow passes through, and drag the middle segment of a right-angled line to move it.
- **Spacing handles** – select 3 or more roles in a row or column and drag the handle between two of them to change every gap at once.
- **Radial and swimlane layouts** – right-click the canvas, the selection toolbar or the command palette.
- **Comment here** – right-click the canvas to pin a comment to a spot. The comments button in the left toolbar lists all comment threads (open / resolved) and jumps to the one you click. Its _Show_ choice decides where comments appear: **On canvas** (pins and card badges, plus the lists), **List only** (only in that list and the details panel) or **Hidden**. **Reply** under any comment (in that list, the details panel or a canvas pin) to keep a conversation together; type **@** to mention someone. Deleting the first comment of a thread deletes its replies.
- **Swimlanes and frames** – right-click one to select it with everything inside (or only what is inside), fit lanes to their contents or add a lane below. Dragging a lane's side handles resizes the whole stack of lanes together.
- **Code blocks** – pick the language and the box colour on the block itself; text stays readable on light and dark colours.
- **Route arrows around cards** (left toolbar → Canvas options, off by default): curved and straight arrows that would cross a card bend around it instead. Arrows with a hand-placed bend keep it.
- **Scroll & zoom** setting (left toolbar → Canvas options): _Auto_, _Mouse_ (wheel zooms) or _Trackpad_ (two fingers pan, pinch zooms).
- **Folders in the sheet tabs** collapse into a chip; the open sheet's folder always stays open.

### Architecture panel (model-based work)

Open it from **More → Architecture** or the command palette. Tabs:

- **Model** – roles with the same model element appear once in a catalogue across all sheets. _Make model element_, _Place on this sheet_ and _Sync copies_ keep them in step. A switch shows **implied connections** (frame-to-frame and cross-sheet roll-ups) as dashed lines.
- **Views** – saved perspectives by tag and category that highlight matches or hide the rest.
- **Deps** – upstream and downstream dependencies of the selected role (1–3 hops), including flows that pass _via_ it; export as Markdown.
- **ADRs** – architecture decision records linked to roles and connections; export one or all as Markdown.
- **Drafts** – branch the sheet into a future-state draft, compare it with the original and merge it back (a checkpoint is saved first).
- **Code** – the sheet as Mermaid-style flowchart text; edit it and apply the changes as one undo step.
- **Styles** – a tag-based style theme as JSON: apply it to the sheet, import or export it.

### Explaining

- **Focus** (details panel or right-click) highlights a role and its direct connections.
- **What reaches this?** highlights everything that eventually flows into a role.
- **Filters** (funnel icon) hide role categories or connection types.
- **3D view** (press **G**) – click a sphere to fly the camera to it and see a floating card; hover a line to see what flows; use _Auto-rotate_ and _Reset camera_ at the bottom left. When the browser cannot use WebGL 2 (hardware acceleration off), a lightweight 3D view drawn without WebGL opens instead: drag to rotate, scroll to zoom, click a card or line to select it. If an older open tab cannot load the 3D code after an update, it offers to reload.
- **Laser pointer** – the trail fades as before, and the card or arrow under the pointer glows. Click a card or arrow to mark it (click again to unmark); click and drag to draw a solid line that stays on the diagram. A loop marks everything inside it; an open line marks what it passes over. _Keep marks_ in the laser bar sets how long marks stay (until cleared, 1, 5 or 10 minutes, with a countdown), and _Clear all_ removes them. Marks stay when you put the laser away (a chip at the top offers to clear them) and never appear in exports.

### Presenting a story

1. **Preview → Arrange preview order & stories…** – create a story and add steps. Each step points at a role or a connection and has a title and a caption. _Add current selection_ adds whatever is selected on the canvas. _Include_ limits a generated story to the whole sheet, the selected items or one flow, and _Add one story per flow_ creates a story for every separate flow on the sheet. A flow that branches is told main path first, then each branch; arrows that go back are shown as loops.
   The **Preview** menu can also play the selected items, or each flow on the sheet, directly.
   **Save & show on canvas** (story editor) or the route icon next to a story in the Preview menu draws the story on the sheet: numbered steps joined by a line, the main path in blue and each branch in its own colour. The path follows your edits while the story editor is open; hide it from the legend at the bottom of the canvas.
2. **Preview → _story name_** (or press **P** for the first story).
3. Use **→ / Space** and **←** to move between steps; **Esc** exits. You can switch between 2D and 3D while presenting.

The seed board includes the **Revenue Loss Flow** story.

### Sharing, import and export

- **Export → Copy view-only link** gives a link like `/board/<id>?mode=view`. People with the link can look, search, focus and present, but not edit.
- **Export → Save sheet as JSON…** – lossless file with a live size preview, name, contents options and (in Chrome / Edge) a folder picker. Keep the sheet linked to the file and **Ctrl + S** saves back to it; the link is remembered after a reload (the browser asks for permission again on the first save). **Open local file…** does the same for an existing file.
- **Import → Import file…** (also Open local file, Paste JSON, Mermaid, Infrastructure & API code) or drag a `.flowforge.json`, `.excalidraw`, `.drawio`, `.mmd` (and more) file onto the canvas. The Import Preview shows size, canvas size and overlaps, and can auto-layout, fit frames and lanes, or merge into the open sheet.
- **Export → Export Center** – PNG / SVG / JPG / WebP of the **entire diagram**, the **current screen** or the **selection**, with resolution, margin, theme (light / dark), background (no dots / dots / grid) and badge options. Exports never include connection dots, selection rings or other editor controls. PNG and SVG can embed the editable diagram: drop the image back onto FlowForge to re-open it. The camera button in the top bar copies or downloads a screenshot in one click.
- **Slides and code** – Export → _Frames as PowerPoint (.pptx)_ / _Frames as PDF deck_, a story as PowerPoint or a Mermaid / PlantUML sequence diagram (story editor), and _Structurizr DSL_ (all sheets) or _C4-PlantUML_. Image, SVG and report exports carry alt text; _Copy alt text_ is in the Export Center. Version history can export a **diff image**.
- **Recorded walkthroughs** – More → _Recorded walkthroughs_ (or _Record walkthrough_ in the story editor and while presenting): record your voice and optionally your camera while you step through a story or move around the canvas, then play it back in the app with the canvas following along. Recordings stay in this browser (up to 30 minutes each) and can be downloaded as the media file plus a timeline `.json`.
- **Find & replace** across the workbook saves a checkpoint on every changed sheet first; the toast offers **Restore**.
- **Lock** – the padlock in the top bar (or **Ctrl + Shift + L**) locks the whole sheet; single items can be locked from the right-click menu, the Details panel or the Outline.
- When someone else changes the board you are looking at, it updates automatically and a small notification shows who did it.

### Keyboard shortcuts

Press **?** in the app to see them all.

| Key                                             | Action                                      |
| ----------------------------------------------- | ------------------------------------------- |
| `?`                                             | Keyboard help                               |
| `Ctrl + K` or `/`                               | Search roles                                |
| `N`                                             | Add a role                                  |
| `Ctrl + /`                                      | Quick insert                                |
| `Tab` / `Shift + Tab`                           | Next / previous role in flow order          |
| `Space` (tap)                                   | Quick preview of the selected role          |
| `Del` / `Backspace`                             | Delete selection                            |
| `Ctrl + D`                                      | Duplicate selected roles                    |
| `Ctrl + Z` / `Ctrl + Y` (or `Ctrl + Shift + Z`) | Undo / redo                                 |
| `L` / `Shift + L`                               | Auto-layout top-down / left-right           |
| `Alt + T` / `Alt + Shift + T`                   | Tidy selection / tidy entire sheet          |
| `Alt` + drag                                    | Drag a copy                                 |
| `F2`                                            | Rename the selected item                    |
| `Ctrl + Alt + C` / `Ctrl + Alt + V`             | Copy / paste style                          |
| `Ctrl + H`                                      | Find & replace                              |
| `Ctrl + S`                                      | Save to the linked local file               |
| `Ctrl + Shift + L`                              | Lock / unlock the sheet                     |
| `F`                                             | Fit everything in view                      |
| `Shift + 0` / `Shift + 2`                       | Zoom to 100% / zoom to selection            |
| `G`                                             | Switch between 2D and 3D                    |
| `P`                                             | Present the first story                     |
| `→` `Space` / `←`                               | Next / previous step while presenting       |
| `Esc`                                           | Clear selection and focus / stop presenting |

---

## Adding a new board

**From the app:** click the board name in the top bar → **New board…**, type a name, press Enter. Boards can be renamed or deleted from the same menu.

**From a JSON file:** export any board (Export → Export board as JSON), edit the file if you like, then **Import → Import file…**. Imported boards always get fresh ids, so you can import the same file many times.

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
| `modelId`     | string \| null  | Shared model element across sheets (optional)                         |
| `masterId`    | string \| null  | Master this role mirrors (linked copy, optional)                      |
| `hidden`      | boolean         | Hidden from the canvas via the Layers panel (optional)                |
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
| `via`                    | role id \| null | Role the flow passes through (optional)                                                |
| `locked`                 | boolean         | Locked connections cannot be edited or deleted (optional)                              |
| `createdBy`, `updatedAt` | string          |                                                                                        |

### Board

`id`, `name`, `description`, `nodes[]`, `edges[]`, `stories[]`, `createdAt`, `updatedAt`, plus optional sheet settings such as `perspectives[]`, `decisions[]` (ADRs), `tagStyles[]` and `draftOf` (the sheet a draft branches from).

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
| 3D view says it could not start   | Turn on _Use hardware acceleration_ in the browser settings, then reload (meanwhile the lightweight 3D view is used)                                                    |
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
│        ├─ lib/actions/          User actions shared by toolbar, menus and shortcuts, one module per
│        │                        concern (editing, arrange, boards, importing, exportData,
│        │                        imageExport, presentation, model, …) behind index.ts (`@/lib/actions`)
│        ├─ lib/model/            Model elements, implied connections, perspectives, drafts, ADRs
│        ├─ lib/codeSync/         Diagram-as-code text ↔ graph diff
│        ├─ lib/export/           Zip/PPTX writer, deck capture, SVG icons/fonts, size estimates
│        ├─ lib/interop/          Structurizr / C4-PlantUML and sequence-diagram exporters
│        ├─ lib/layoutAlgorithms/ Radial and swimlane layouts
│        ├─ lib/walkthrough/      Recorded walkthrough timeline and browser storage
│        ├─ lib/highlight.ts      Focus / "what reaches this" / filters
│        ├─ lib/layout.ts         dagre auto-layout
│        ├─ components/editor/    2D editor (React Flow): role cards, floating edges, context menu
│        ├─ components/view3d/    3D view (react-force-graph-3d), floating card
│        ├─ components/details/   Right panel: role/connection editors, chips, markdown
│        ├─ components/present/   Presentation overlay and story editor
│        ├─ components/model/     Architecture panel and its tabs
│        ├─ components/walkthrough/ Walkthrough recorder, player and library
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
