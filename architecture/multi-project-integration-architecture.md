# Multi-Project Integration Architecture

This document explains how to integrate FlowForge (this repository) and future interactive projects with the main portfolio website at `sonupatel.dev`.

The design prioritizes four goals:

1. Keep each interactive project in its own Git repository.
2. Use a single domain (`sonupatel.dev`) with zero extra domain purchases.
3. Allow visitors to use apps immediately without login today, while supporting optional login and cloud saving in the future.
4. Keep the main portfolio fast and static as more projects are added.

---

## 1. Repository Strategy: One Repository Per Project

Each standalone web application lives in its own repository rather than inside the portfolio repository:

| Repository | Stack | Hosting target | Public URL |
| --- | --- | --- | --- |
| Portfolio (`sonupatel-dev`) | Static Astro 7, plain CSS, `npm` | Cloudflare Workers Static Assets | `https://sonupatel.dev` |
| FlowForge (`flowforge`) | `pnpm` monorepo, React 18, Vite 6, Tailwind, React Flow, Three.js | Cloudflare Pages (`apps/web/dist`) | `https://flowforge.sonupatel.dev` |
| Future apps (`app2`, `app3`, ...) | Any stack (React, Vue, Go, Python, etc.) | Independent Cloudflare Pages or Worker/container | `https://<app>.sonupatel.dev` |
| Future shared backend (optional) | Cloudflare Workers + D1/R2, or Supabase, or Go API | Independent service | `https://api.sonupatel.dev` |

### Why separate repositories work better than combining them

- **No bundle or toolchain conflict:** The portfolio stays a small static Astro build with strict JavaScript budgets and no React runtime, while FlowForge uses `pnpm`, React, Vite, React Flow, and Three.js.
- **Independent releases and failure isolation:** Deploying an update to FlowForge cannot break `sonupatel.dev`, and editing portfolio text never triggers a rebuild of heavy frontend apps.
- **Clean project history:** Each repository maintains its own README, issue tracker, tests, and deployment pipeline.

---

## 2. Domain and Routing Model: Subdomains Under One Domain

Once `sonupatel.dev` is active in Cloudflare DNS, subdomains such as `flowforge.sonupatel.dev` are free DNS records under that same domain. No additional domain registration is needed.

### Recommended URL topology

```text
https://sonupatel.dev                  -> Static portfolio (Home, About, Projects/Apps, Posts, Resume, Contact)
https://flowforge.sonupatel.dev        -> FlowForge whiteboard (this repository, apps/web/dist)
https://<future-app>.sonupatel.dev     -> Future interactive web apps (each from its own repository)
https://api.sonupatel.dev              -> Optional shared auth and cloud sync API (future phase)
```

### Why subdomains are preferred over alternatives

| Option | Pros | Tradeoffs |
| --- | --- | --- |
| **Subdomain (`flowforge.sonupatel.dev`)** (Recommended) | Free under one domain; clean browser origin isolation for IndexedDB and localStorage; zero reverse-proxy overhead; standard `/` root in Vite; supports shared `.sonupatel.dev` login cookies later. | Address bar shows `flowforge.sonupatel.dev` instead of `sonupatel.dev/apps/flowforge`. |
| **Subpath (`sonupatel.dev/apps/flowforge`)** | Address bar stays under `sonupatel.dev/apps/...`. | Requires a Cloudflare Worker reverse proxy, custom Vite `base` config in every app, and shared browser storage origin (apps must namespace every IndexedDB/localStorage key). |
| **Iframe embed** | Renders inside a portfolio page frame. | Breaks `#state=...` share links, conflicts with keyboard shortcuts (`Ctrl+K`, `Alt+Z`), degrades mobile layout, and hits third-party cookie limits for future auth. |
| **Separate `*.pages.dev` URL only** | Works immediately before attaching a custom domain. | Looks like an external site and cannot share first-party session cookies with `sonupatel.dev`. |

---

## 3. Current FlowForge Architecture and Extension Boundary

FlowForge is already structured as a `pnpm` workspace with clear boundaries:

- [apps/web](../apps/web): React 18 + Vite 6 single-page application, built to `apps/web/dist`.
- [apps/server](../apps/server): Optional Express + SQLite (`better-sqlite3`) backend for local/LAN server mode.
- [packages/shared](../packages/shared): Shared TypeScript types and Zod schemas used by both `apps/web` and `apps/server`.
- [wrangler.toml](../wrangler.toml): Configures Cloudflare Pages output at `apps/web/dist`.
- [apps/web/public/_redirects](../apps/web/public/_redirects): Routes SPA paths (`/* /index.html 200`) cleanly on Cloudflare Pages.

### Local-first storage boundary already in place

In [apps/web/src/lib/api.ts](../apps/web/src/lib/api.ts), `isLocalStorageMode()` checks `import.meta.env.VITE_STORAGE_MODE !== 'server'`.

- **Default production mode (browser-only):** All boards, sheet order, and custom logos are stored locally in IndexedDB (`flowforge-workspace-v1`) with `localStorage` fallbacks inside [apps/web/src/lib/localDb.ts](../apps/web/src/lib/localDb.ts). Visitors can open `flowforge.sonupatel.dev` and work immediately with no account and zero backend cost.
- **Future cloud sync mode:** The same `api.ts` boundary can route requests to a remote sync API when a user chooses to sign in, without rewriting the canvas or Zustand store.

---

## 4. Integrating With the Portfolio (`sonupatel.dev`)

To keep adding new projects simple and maintainable on the portfolio side:

1. **Maintain a typed app registry in the portfolio repository:**
   Store project metadata in one structured file (for example `src/content/apps.ts` or alongside project entries) with consistent fields:
   - `name` (for example `FlowForge`)
   - `slug` (for example `flowforge`)
   - `summary` (plain description of what the app does)
   - `liveUrl` (`https://flowforge.sonupatel.dev`)
   - `repoUrl` (GitHub repository URL, when public)
   - `status` (`live`, `beta`, or `archived`)
   - `storageMode` (`Browser local (no login required)` or `Optional cloud sync`)
   - `stack` (key technologies)
2. **Expose a dedicated section on the portfolio:**
   Start with an **Interactive Apps** section inside `/projects/` (or a dedicated `/apps/` page once you have two or more live apps). Adding a future project then requires only deploying its repo to `<app>.sonupatel.dev` and adding one object to the portfolio registry.
3. **Keep navigation cohesive across subdomains:**
   Add a lightweight link back to `https://sonupatel.dev` in each app's header (and optionally match light/dark theme defaults) so visitors can move naturally between the portfolio and any app.

---

## 5. Future Architecture: Optional Login and Cloud Persistence

When you are ready to let users sign in and save work across devices, keep anonymous local-first usage working by default and layer authentication on top as an opt-in feature.

### 5.1 User experience flow

1. **Anonymous visitor (default):** Opens `flowforge.sonupatel.dev`, creates sheets, saves automatically to local IndexedDB, and can export/import backups at any time.
2. **Optional sign-in:** Clicks **Sign in to sync** in the top bar (using OAuth such as GitHub or Google, or passkeys/magic links so you never store passwords).
3. **First-login migration:** After sign-in, if local IndexedDB sheets exist, prompt the user to upload/merge their local sheets into their cloud workspace or keep them local.
4. **Signed-in usage:** Reads and writes sync through the cloud adapter while keeping IndexedDB as a fast local cache for offline resilience.

### 5.2 Shared identity across all `*.sonupatel.dev` apps (SSO)

Because all apps share the parent domain `sonupatel.dev`, you only need to build authentication once:

- **Cookie-based SSO:** An auth service at `https://api.sonupatel.dev` (or `https://auth.sonupatel.dev`) sets a session cookie with `HttpOnly; Secure; SameSite=Lax; Domain=.sonupatel.dev`. Signing in once on `flowforge.sonupatel.dev` automatically authenticates the user on `app2.sonupatel.dev` and `sonupatel.dev`.
- **Per-app data isolation:** Share one `users` and `sessions` table across all projects, but isolate each app's data in its own tables or schema namespace (for example `flowforge_boards`, `flowforge_revisions`, `app2_items`), all keyed by `user_id`.

### 5.3 Backend options when you add login

| Option | Components | Best fit |
| --- | --- | --- |
| **Cloudflare-native** | Cloudflare Workers (`api.sonupatel.dev`) + D1 (SQLite for users and board metadata) + R2 (object storage for large board snapshots and uploads) + OAuth/Better Auth | Lowest ongoing cost and stays completely inside the Cloudflare ecosystem you already use. |
| **Managed all-in-one (Supabase)** | Supabase Auth + Postgres (Row Level Security per `user_id`) + Storage | Fastest way to ship OAuth, database, and file storage without writing custom auth boilerplate. |
| **Custom Go API** | Standalone Go service (`api.sonupatel.dev`) + Postgres | Good fit if you later want heavy server-side compute, background jobs, or custom Go services. |

### 5.4 Security basics for the login phase

- Restrict CORS on `api.sonupatel.dev` to an explicit allowlist of your origins (`https://sonupatel.dev`, `https://flowforge.sonupatel.dev`, and future app subdomains).
- Validate all incoming payloads with Zod (reusing [packages/shared](../packages/shared) schemas) and enforce `user_id` ownership checks on every read and write.
- Enforce per-user payload size limits and rate limiting on write endpoints.

---

## 6. Phased Rollout Plan

1. **Phase 1 (Current):** Deploy FlowForge from this repository to Cloudflare Pages at `https://flowforge.sonupatel.dev` in local-first mode (zero backend cost). Link it from `sonupatel.dev`.
2. **Phase 2 (Scaling to multiple projects):** Create a new repository for each new app, deploy it to `https://<app>.sonupatel.dev`, add a back-link to `sonupatel.dev`, and register it in the portfolio app list.
3. **Phase 3 (Optional accounts and cloud save):** Deploy one shared auth and sync service at `https://api.sonupatel.dev`, add a cloud sync adapter behind [apps/web/src/lib/api.ts](../apps/web/src/lib/api.ts), and keep local-only anonymous usage working as the default.
