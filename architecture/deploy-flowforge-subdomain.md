# Deploying FlowForge to `flowforge.sonupatel.dev`

This guide covers deploying the FlowForge web application (`apps/web`) from this repository to **Cloudflare Pages** and attaching the custom subdomain `https://flowforge.sonupatel.dev`.

FlowForge runs completely in the browser by default (saving unlimited sheets in IndexedDB), so no backend server or database is required for this deployment.

---

## 1. Prerequisites

Before starting, confirm you have:

- This repository pushed to GitHub (in its own dedicated repository, separate from the portfolio repository).
- A Cloudflare account with `sonupatel.dev` added as an active DNS zone (nameservers pointed to Cloudflare).
- Local tooling for verification:
  - Node.js 24 (`node -v`)
  - `pnpm` 9 or newer (`pnpm -v`)

---

## 2. Verify the Production Build Locally

From the root of the `flowforge` repository in PowerShell:

```powershell
pnpm install
pnpm typecheck
pnpm test
pnpm build:web
```

Confirm the build output exists:

- `apps/web/dist/index.html` is generated.
- `apps/web/dist/_redirects` is copied from [apps/web/public/_redirects](../apps/web/public/_redirects) and contains:

```text
/* /index.html 200
```

You can also preview the built bundle locally before deploying:

```powershell
pnpm --filter @flowforge/web preview
```

---

## 3. Deploy to Cloudflare Pages

You can deploy either through Git integration (recommended for automatic deploys on every push) or directly from the CLI with Wrangler. Use one primary deployment method per project so builds stay predictable.

### Option A: Git-Connected Cloudflare Pages Project (Recommended)

1. Open the **Cloudflare Dashboard** and go to **Workers & Pages**.
2. Select **Create** > **Pages** > **Connect to Git**.
3. Authorize GitHub and select the FlowForge (`flowforge`) repository.
4. Configure the build settings:
   - **Project name:** `flowforge`
   - **Production branch:** `main`
   - **Framework preset:** `None` (or `Vite`, then override the build command and directory below)
   - **Build command:** `pnpm install && pnpm build:web`
   - **Build output directory:** `apps/web/dist`
5. Expand **Environment variables (advanced)** and add:
   - `NODE_VERSION` = `24`
   - `VITE_STORAGE_MODE` = `local` (optional, since local mode is already the default in [apps/web/src/lib/api.ts](../apps/web/src/lib/api.ts))
6. Click **Save and Deploy**.

Cloudflare builds the site and publishes it to `https://flowforge.pages.dev`. Every push to `main` triggers a production deploy, and pull requests automatically receive preview URLs.

### Option B: Direct CLI Deployment With Wrangler

If you prefer manual or CI-driven CLI deploys instead of Cloudflare's Git builder, run from the repository root:

```powershell
pnpm install
pnpm build:web
npx wrangler login
npx wrangler pages deploy apps/web/dist --project-name flowforge
```

[wrangler.toml](../wrangler.toml) already sets `name = "flowforge"` and `pages_build_output_dir = "apps/web/dist"`.

---

## 4. Attach the Custom Subdomain `flowforge.sonupatel.dev`

Because `sonupatel.dev` is already managed in Cloudflare DNS, adding a subdomain costs $0 and takes under two minutes:

1. In the **Cloudflare Dashboard**, open **Workers & Pages** > **flowforge**.
2. Open the **Custom domains** tab and click **Set up a custom domain**.
3. Enter:
   ```text
   flowforge.sonupatel.dev
   ```
4. Click **Continue** and confirm **Activate domain**.

Cloudflare automatically:

- Creates a proxied `CNAME` record in the `sonupatel.dev` DNS zone:
  - **Type:** `CNAME`
  - **Name:** `flowforge`
  - **Target:** `flowforge.pages.dev`
  - **Proxy status:** Proxied (orange cloud)
- Provisions and renews the TLS/HTTPS certificate for `https://flowforge.sonupatel.dev`.

Wait until the custom domain status changes from **Initializing** / **Verifying** to **Active** (usually 1 to 5 minutes).

---

## 5. Post-Deployment Verification Checklist

Open `https://flowforge.sonupatel.dev` in a private/incognito browser window and verify:

1. **HTTPS works cleanly** with a valid certificate and no mixed-content warnings.
2. **Initial load succeeds:** The canvas loads without console errors or failed asset requests.
3. **Local persistence works:** Create or edit a sheet, reload the page, and confirm the changes remain saved in IndexedDB.
4. **SPA fallback works:** Reloading a non-root path serves `index.html` with HTTP 200 rather than a 404 (via `apps/web/public/_redirects`).
5. **Share links and exports work:** Test generating a `#state=...` share URL and exporting a PNG/SVG or `.flowforge.json` backup.
6. **Responsive check:** Confirm usable layout on both desktop and narrow mobile screens.

---

## 6. Linking FlowForge From `sonupatel.dev`

Once `https://flowforge.sonupatel.dev` is live and verified:

1. In the separate portfolio repository (`sonupatel-dev`), add FlowForge to your Projects or Apps section pointing to `https://flowforge.sonupatel.dev`.
2. Optionally add a small link in FlowForge's header pointing back to `https://sonupatel.dev` so visitors can return to your portfolio easily.
3. For each future project, repeat Sections 3 and 4 with a new repository and a new free subdomain (`https://<project>.sonupatel.dev`), then add one entry to the portfolio.

---

## 7. Rollback and Troubleshooting

- **Rollback a bad deploy:** In Cloudflare Dashboard > **Workers & Pages** > **flowforge** > **Deployments**, open the menu on the previous healthy deployment and choose **Rollback to this deployment**.
- **Build fails on Node version:** Confirm `NODE_VERSION` is set to `24` in Cloudflare Pages environment variables, matching `engines.node` in [package.json](../package.json).
- **`pnpm` version mismatch in CI:** If Cloudflare uses an older `pnpm` version, add `PNPM_VERSION` (for example `10`) or enable Corepack in the build environment.
- **Page refresh returns 404:** Verify `apps/web/dist/_redirects` was included in the build output.
- **Future API/login CORS errors:** When you later add `https://api.sonupatel.dev`, allow origin `https://flowforge.sonupatel.dev` with credentials enabled and set session cookies with `Domain=.sonupatel.dev; Secure; HttpOnly; SameSite=Lax`.
