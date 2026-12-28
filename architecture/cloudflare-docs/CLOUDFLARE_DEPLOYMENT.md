# FlowForge – Complete Cloudflare Deployment Analysis & Guide

> **Target subdomain example:** `https://flowforge.sonupatel.dev`  
> *(If your purchased domain spelling or desired subdomain differs—for example `sonopatel.dev` or `flowforce.sonupatel.dev`—substitute your exact domain and subdomain wherever `flowforge.sonupatel.dev` appears below.)*

---

## 0. Production Deployment Summary (Live Configuration)

This project is deployed to **Cloudflare Workers (Static Assets / Workers Builds)** at **`https://flowforge.sonupatel.dev`**.

| Setting | Value |
| --- | --- |
| **Platform** | Cloudflare Workers (Static Assets) via GitHub integration (`Sonupatel15/flowforge`) |
| **Worker Name** | `flowforge` |
| **Production Branch** | `main` |
| **Root Directory** | `/` |
| **Build Command** | `pnpm install --filter @flowforge/web... --frozen-lockfile && pnpm build:web` *(or `pnpm build:web` since Cloudflare runs `pnpm install --frozen-lockfile` automatically)* |
| **Deploy Command** | `npx wrangler deploy` |
| **Preview / Non-Production Command** | `npx wrangler versions upload` |
| **Custom Domain** | `flowforge.sonupatel.dev` (`*.flowforge.sonupatel.dev` for previews) — Type: **Production and Preview**, Zone: `sonupatel.dev` |
| **Default `*.workers.dev` URLs** | Disabled (traffic served exclusively via `flowforge.sonupatel.dev`) |
| **SPA Routing** | Handled by `not_found_handling = "single-page-application"` in [`wrangler.toml`](./wrangler.toml) (legacy `apps/web/public/_redirects` removed to avoid Workers error `[code: 100324]`) |

### Current [`wrangler.toml`](./wrangler.toml)

```toml
name = "flowforge"
compatibility_date = "2025-01-01"

[assets]
directory = "apps/web/dist"
not_found_handling = "single-page-application"
```

### Deploying Future Updates
Every push to `main` on GitHub automatically runs the build and deploys to `https://flowforge.sonupatel.dev`:
```powershell
git add .
git commit -m "Describe your change"
git push
```
*(Do not commit local temporary logs like `temp/`.)*

---

## 1. Executive Summary

- **Do you already have the required files?** **Yes.** [`wrangler.toml`](./wrangler.toml) is now configured for **Cloudflare Workers (Static Assets)** with `[assets]` and `not_found_handling = "single-page-application"`, and the web app uses Vite root base `/` and zero-backend IndexedDB storage by default.
- **Do you need to change any application code?** **No code changes are required** to deploy FlowForge to a subdomain.
- **Do you need a backend server or API Worker?** **No.** In its default mode (`VITE_STORAGE_MODE` unset / not `'server'`), FlowForge runs 100% in the browser using IndexedDB and `#state=...` share URLs.
- **Existing doc in this repo:** A shorter Pages-only guide also exists at [`architecture/deploy-flowforge-subdomain.md`](./architecture/deploy-flowforge-subdomain.md).

---

## 2. Codebase Audit: What You Already Have

| Requirement | Status | File(s) in Repo | Notes |
| --- | --- | --- | --- |
| Cloudflare Workers Static Assets config | **Ready** | [`wrangler.toml`](./wrangler.toml) | Sets `name = "flowforge"`, `compatibility_date = "2025-01-01"`, `[assets] directory = "apps/web/dist"`, and `not_found_handling = "single-page-application"`. |
| SPA routing fallback | **Ready** | [`wrangler.toml`](./wrangler.toml), [`apps/web/public/_redirects`](./apps/web/public/_redirects) | Handled natively on Workers by `not_found_handling = "single-page-application"` (and `_redirects` is also present for Pages). |
| Browser-only storage (no backend needed) | **Ready** | [`apps/web/src/lib/api.ts`](./apps/web/src/lib/api.ts), [`apps/web/src/lib/localDb.ts`](./apps/web/src/lib/localDb.ts) | `isLocalStorageMode()` returns `import.meta.env.VITE_STORAGE_MODE !== 'server'` (defaults to `true`). |
| Local tab sync (no SSE `/api` calls) | **Ready** | [`apps/web/src/lib/syncEngine.ts`](./apps/web/src/lib/syncEngine.ts) | Uses `subscribeLocalBoardEvents(...)` in local mode instead of opening an `EventSource` to `/api/boards/:id/events`. |
| Subdomain-safe routing & assets | **Ready** | [`apps/web/vite.config.ts`](./apps/web/vite.config.ts), [`apps/web/index.html`](./apps/web/index.html), [`apps/web/public/manifest.webmanifest`](./apps/web/public/manifest.webmanifest) | Default Vite `base: '/'`, root-relative `/favicon.svg`, `/manifest.webmanifest`, and `start_url: "/"`. Ideal for a subdomain root. |
| Shareable URLs on custom domain | **Ready** | [`apps/web/src/lib/shareUrl.ts`](./apps/web/src/lib/shareUrl.ts) | Builds `${window.location.origin}/#state=...`, so links automatically use `https://flowforge.sonupatel.dev/#state=...`. |
| Web build script | **Ready** | [`package.json`](./package.json), [`apps/web/package.json`](./apps/web/package.json) | `pnpm build:web` runs `pnpm --filter @flowforge/web build` and outputs to `apps/web/dist`. |
| Optional backend (`apps/server`) | **Not deployable as-is to Workers** | [`apps/server/package.json`](./apps/server/package.json), [`apps/server/src/db.ts`](./apps/server/src/db.ts) | Uses Express, `node:fs`, and native `better-sqlite3`. Not needed for static deployment. |

---

## 3. Do You Need to Change Anything?

### A. Required Changes for Cloudflare Pages
**None.** You can deploy as-is using the build settings in Section 4.

### B. Strongly Recommended Build Setting (Avoids CI Failures)
Because [`pnpm-workspace.yaml`](./pnpm-workspace.yaml) includes both `apps/*` and `packages/*` and enables native builds for `better-sqlite3`:

- **Avoid** running plain `pnpm install && pnpm build:web` in Cloudflare Pages if you want fast, reliable builds, because it installs `apps/server` and compiles `better-sqlite3` (C++ native module).
- **Use this Build Command instead:**
  ```bash
  pnpm install --filter @flowforge/web... --frozen-lockfile && pnpm build:web
  ```
  The trailing `...` installs `@flowforge/web` and its workspace dependency `@flowforge/shared`, while completely skipping `apps/server` and `better-sqlite3`.

### C. Choosing Between **Cloudflare Pages** vs. **Cloudflare Workers (Workers Builds)**
In the Cloudflare Dashboard, both live under **Workers & Pages → Create**, and the fields they ask for are different:

| Dashboard Screen | Fields Shown | `wrangler.toml` Required |
| --- | --- | --- |
| **Cloudflare Pages** *(click "Looking to deploy Pages? Get started" or the Pages tab)* | **Build command** + **Build output directory** *(no Deploy or Preview command)* | Current [`wrangler.toml`](./wrangler.toml) works **as-is** (`pages_build_output_dir = "apps/web/dist"`). |
| **Cloudflare Workers (Workers Builds)** *(default when importing a Git repo)* | **Build command** + **Deploy command** + **Preview / Non-production branch deploy command** | Must update [`wrangler.toml`](./wrangler.toml) to use `[assets]` instead of `pages_build_output_dir` (see below). |

If you deploy via the **Cloudflare Workers (Workers Builds)** screen, update [`wrangler.toml`](./wrangler.toml) to:

```toml
name = "flowforge"
compatibility_date = "2025-01-01"

[assets]
directory = "apps/web/dist"
not_found_handling = "single-page-application"
```

> **Important:** Do **not** run `npx wrangler deploy` while [`wrangler.toml`](./wrangler.toml) still has `pages_build_output_dir`—that field is only valid for `wrangler pages deploy`, so a Workers Build will fail unless you switch `wrangler.toml` to `[assets]`.

### D. Optional Polish (Not Required to Deploy)
1. **Excalidraw export source URL:** [`apps/web/src/lib/excalidrawInterop.ts`](./apps/web/src/lib/excalidrawInterop.ts) (line 353) sets `source: 'https://flowforge.app'` in exported `.excalidraw` JSON metadata. You can optionally change it to `'https://flowforge.sonupatel.dev'` or `window.location.origin`.
2. **Security headers (`apps/web/public/_headers`):** Not currently present. You can optionally add an `apps/web/public/_headers` file for Cloudflare Pages with headers like `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
3. **Social / Open Graph meta tags:** You can optionally add `og:title`, `og:description`, and `og:url` meta tags in [`apps/web/index.html`](./apps/web/index.html) for rich previews when sharing `https://flowforge.sonupatel.dev`.

---

## 4. Step-by-Step Deployment on Cloudflare (Workers & Pages)

### Prerequisites
1. Your code is pushed to a **GitHub** (or GitLab) repository.
2. Your domain (`sonupatel.dev`) is added to **Cloudflare** as an active DNS zone (your domain registrar's nameservers point to Cloudflare).
3. *(Optional for local test)* Node.js 24+ and `pnpm` 9/10 installed locally.

### Step 1: Test the Production Build Locally (Optional but Recommended)
Run from the repository root:

```powershell
pnpm install --filter @flowforge/web...
pnpm build:web
pnpm --filter @flowforge/web preview
```

Verify that:
- `apps/web/dist/index.html` exists.
- `apps/web/dist/_redirects` exists and contains `/* /index.html 200`.

### Step 2: Deploy via Cloudflare Dashboard (Git Integration)

Pick the option that matches the screen you are on in the Cloudflare Dashboard:

#### Option A: Cloudflare Workers (Workers Builds) — *Has Build, Deploy, and Preview Commands*
Use this if you clicked **Workers & Pages → Create → Import a repository** and see **Build command**, **Deploy command**, and **Non-production branch deploy / Preview command**:

1. **First**, update [`wrangler.toml`](./wrangler.toml) to use `[assets]` (see Section 3C) and push that commit to GitHub.
2. Fill in the three command fields:
   - **Build command:** *(installs web dependencies and builds `apps/web/dist`)*
     ```bash
     pnpm install --filter @flowforge/web... --frozen-lockfile && pnpm build:web
     ```
   - **Deploy command:** *(publishes production pushes from `main`)*
     ```bash
     npx wrangler deploy
     ```
   - **Non-production branch deploy / Preview command:** *(creates preview URLs for PRs and non-`main` branches)*
     ```bash
     npx wrangler versions upload
     ```
   - **Root directory:** *(leave blank / `/`)*
3. Under **Build variables and secrets**, add:
   - `NODE_VERSION` = `24` *(or `22` if your Cloudflare build image doesn't support 24 yet)*
   - `PNPM_VERSION` = `10` *(optional; matches `pnpm-lock.yaml` v9)*
   - `VITE_STORAGE_MODE` = `local` *(optional; already the default)*
4. Click **Save and Deploy**.

> **Why are the three commands different?**
> - **Build command** compiles the React/Vite app into `apps/web/dist` (does not upload anything).
> - **Deploy command** (`npx wrangler deploy`) uploads `apps/web/dist` and routes live production traffic to it.
> - **Preview command** (`npx wrangler versions upload`) uploads a staged preview version with a temporary preview URL without touching your live production site.

#### Option B: Cloudflare Pages — *Only Has Build Command & Output Directory (No File Changes Needed)*
Use this if you want to deploy **without editing `wrangler.toml`**:

1. Log in to the **Cloudflare Dashboard**.
2. Go to **Workers & Pages → Create**, then look for **Looking to deploy Pages? Get started** (or the **Pages** tab) → **Connect to Git**.
3. Select your GitHub account and choose your **FlowForge** repository.
4. Configure the build settings:
   - **Project name:** `flowforge`
   - **Production branch:** `main`
   - **Framework preset:** `None` (or `Vite`, then override the fields below)
   - **Build command:**
     ```bash
     pnpm install --filter @flowforge/web... --frozen-lockfile && pnpm build:web
     ```
   - **Build output directory:** `apps/web/dist`
   - **Root directory:** *(leave blank / `/`)*
   - *(There is no Deploy command or Preview command here—Cloudflare Pages automatically publishes `apps/web/dist` to production on `main` and creates preview URLs on PRs/branches.)*
5. Under **Environment variables (advanced)**, add:
   - `NODE_VERSION` = `24` *(matches `engines.node` in `package.json`; if your Cloudflare build image doesn't support 24 yet, `22` works fine for Vite 6 + React 18)*
   - `PNPM_VERSION` = `10` *(optional; ensures compatibility with `pnpm-lock.yaml` v9)*
   - `VITE_STORAGE_MODE` = `local` *(optional; already the default)*
6. Click **Save and Deploy**.

Once the build finishes, Cloudflare publishes your app to `https://flowforge.pages.dev` (Pages) or `https://flowforge.<your-subdomain>.workers.dev` (Workers). Every push to `main` automatically deploys to production.

### Alternative: Deploy Directly from CLI Using Wrangler
If you prefer deploying from your machine instead of connecting Git:

```powershell
pnpm install --filter @flowforge/web...
pnpm build:web
npx wrangler login
# If deploying to Cloudflare Pages (current wrangler.toml):
npx wrangler pages deploy apps/web/dist --project-name flowforge
# OR if deploying to Cloudflare Workers (after switching wrangler.toml to [assets]):
npx wrangler deploy
```

---

## 5. Connect Your Custom Subdomain (`flowforge.sonupatel.dev`)

### Do You Need to "Enable" or Buy Subdomains?
**No.** Because you purchased your domain directly through **Cloudflare Registrar**:
- Your domain is **already active** on Cloudflare DNS (no nameserver changes needed).
- **Unlimited subdomains are free** (`flowforge.sonupatel.dev`, `app2.sonupatel.dev`, `api.sonupatel.dev`, etc.).
- You do **not** need to manually create DNS records before attaching a Custom Domain—Cloudflare creates them for you automatically.
- Each subdomain is **completely independent** of your root domain (`sonupatel.dev`) and any other subdomains, so you can host your portfolio on `sonupatel.dev` and each project on its own `<project>.sonupatel.dev`.

### Step-by-Step: Attach `flowforge.sonupatel.dev` to Your Worker
1. In the **Cloudflare Dashboard**, open **Workers & Pages** → select your **flowforge** Worker.
2. Go to **Settings** → **Domains & Routes**.
3. Click **Add** → choose **Custom Domain** *(not Route)*.
   - **Custom Domain** automatically creates the DNS record and issues an HTTPS certificate.
   - **Route** does *not* create DNS records and is only for intercepting specific paths on an existing site.
4. Enter your subdomain:
   ```text
   flowforge.sonupatel.dev
   ```
   *(Replace with your exact domain/subdomain spelling if different.)*
5. Click **Add domain**.
6. Wait **1–5 minutes** until the status changes from **Initializing** to **Active**.

### What Happens Automatically Behind the Scenes
- **DNS Record Created:** If you open your domain (`sonupatel.dev`) → **DNS → Records**, you will now see a record for `flowforge` pointing to your Worker (proxied through Cloudflare). Do not delete it.
- **Free HTTPS / SSL Certificate:** Cloudflare automatically issues and renews a TLS certificate for `https://flowforge.sonupatel.dev`.

### Recommended Domain Settings to Check (One-Time Setup for New Domains)
In the Cloudflare Dashboard, click your domain (`sonupatel.dev`) in the main sidebar and verify these two free settings:
1. **SSL/TLS → Overview:** Keep encryption mode on **Automatic** or **Full (strict)** *(never `Off` or `Flexible`)*.
2. **SSL/TLS → Edge Certificates:** Turn **Always Use HTTPS** **On**, so anyone typing `http://flowforge.sonupatel.dev` is automatically redirected to `https://flowforge.sonupatel.dev`.

### Optional: Disable the Default `*.workers.dev` URL
Once `https://flowforge.sonupatel.dev` is live and verified, you can optionally go back to **Workers & Pages → `flowforge` → Settings → Domains & Routes** and disable `flowforge.<your-account>.workers.dev` so your app is only accessible via your custom subdomain.

### Adding More Projects on New Subdomains Later
To deploy another app (for example `notes.sonupatel.dev`):
1. Deploy it as a separate Worker (or Pages project).
2. Go to its **Settings → Domains & Routes → Add → Custom Domain**.
3. Enter `notes.sonupatel.dev` → **Add domain**. That's it!

*(If you instead deployed on **Cloudflare Pages**, the menu path is **Workers & Pages → flowforge → Custom domains → Set up a custom domain**.)*

---

## 6. Post-Deployment Verification Checklist

Open `https://flowforge.sonupatel.dev` in an incognito/private window and confirm:

- [ ] **HTTPS loads cleanly** with a valid certificate and no mixed-content errors.
- [ ] **Canvas & assets load** with zero failed requests in DevTools Network/Console.
- [ ] **IndexedDB persistence works:** Create or edit a sheet, reload the page, and confirm changes persist.
- [ ] **SPA routing works:** Navigate to a board URL (`/board/<id>`) and press Refresh — it should return HTTP 200 (not 404).
- [ ] **Share links work:** Generate a `#state=...` share link, open it in a new tab, and verify it uses `https://flowforge.sonupatel.dev/#state=...`.
- [ ] **Exports work:** Test PNG/SVG and `.flowforge.json` export.
- [ ] **Offline works:** After the first visit, DevTools → Application → Service Workers shows `/sw.js` active; tick "Offline" and reload — the app still opens. `sw.js` is regenerated on every build with a new cache name, so a deploy replaces the old cache automatically.

---

## 7. What About Multi-User Cloud Sync (`apps/server`) Later?

Right now, `apps/server` is an Express + `better-sqlite3` Node.js server intended for local or traditional VPS/container hosting (`pnpm start`). It **cannot** be uploaded directly to Cloudflare Workers because Workers do not support native C++ addons (`better-sqlite3`) or local disk persistence (`node:fs`).

If you ever want cloud-backed multi-user boards on Cloudflare in the future, the migration path is:
1. Build a Cloudflare Worker API (e.g. with Hono) at `https://api.sonupatel.dev`.
2. Replace `better-sqlite3` with **Cloudflare D1** (serverless SQLite).
3. Replace in-memory `EventHub` SSE with **Cloudflare Durable Objects** for real-time updates.
4. Set `VITE_STORAGE_MODE=server` (and configure the API base URL + CORS for `https://flowforge.sonupatel.dev`).

---

## 8. Troubleshooting

| Issue | Likely Cause | Fix |
| --- | --- | --- |
| `Invalid _redirects configuration: Line 1: Infinite loop detected [code: 100324]` | Legacy Pages `apps/web/public/_redirects` (`/* /index.html 200`) conflicts with Workers Static Assets | Delete `apps/web/public/_redirects` and push; `not_found_handling = "single-page-application"` in [`wrangler.toml`](./wrangler.toml) handles SPA routing |
| `The Cloudflare application detection logic has been run in the root of a workspace` | `npx wrangler deploy` ran while `wrangler.toml` still used `pages_build_output_dir` instead of `[assets]` | Ensure [`wrangler.toml`](./wrangler.toml) uses `[assets]` (`directory = "apps/web/dist"`) and push it to GitHub |
| `wrangler preview` fails with unknown command | `wrangler preview` was removed in modern Wrangler (v3/v4) | Use `npx wrangler versions upload` as the Preview / Non-production branch deploy command |
| Build fails compiling `better-sqlite3` | Cloudflare ran root `pnpm install` including `apps/server` | Ensure prebuilt binaries or filtered install (`pnpm install --filter @flowforge/web... --frozen-lockfile && pnpm build:web`) is used |
| Build fails on Node version | Default Cloudflare build image Node version is older | Set `NODE_VERSION=24` (or `22`) in Build Variables |
| `pnpm` lockfile error | Older `pnpm` version in CI | Set `PNPM_VERSION=10` in Build Variables |
| Refreshing `/board/:id` gives 404 | SPA fallback not enabled | Confirm `not_found_handling = "single-page-application"` is set under `[assets]` in [`wrangler.toml`](./wrangler.toml) |
| Subdomain stuck on "Initializing" | Conflicting existing DNS record for `flowforge` | Check Cloudflare DNS tab for duplicate `A`/`AAAA`/`CNAME` records named `flowforge` |
