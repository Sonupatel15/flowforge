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
| **Build Command** | `pnpm install --frozen-lockfile --filter @flowforge/web... --filter @flowforge/worker... && pnpm build:web` |
| **Deploy Command** | `pnpm cf:deploy` (applies `db/migrations` to the production D1, then `wrangler deploy`) |
| **Builds for non-production branches** | **On** (using **Worker Previews** on the same `flowforge` Worker, with its own `flowforge-preview` D1 and isolated `BoardRoom` Durable Object per PR — see [Section 0B](#0b-database-migrations-and-pr-previews-separate-database)) |
| **Preview Command** | `pnpm cf:deploy:preview` (applies `db/migrations` to `flowforge-preview` D1, then `wrangler preview`) |
| **pnpm** | Pinned in `package.json` → `"packageManager": "pnpm@10.34.10"` |
| **Custom Domain** | `flowforge.sonupatel.dev` (`*.flowforge.sonupatel.dev` for previews) — Type: **Production and Preview**, Zone: `sonupatel.dev` |
| **Default `*.workers.dev` URLs** | Disabled (traffic served exclusively via `flowforge.sonupatel.dev`) |
| **API / Database** | Worker [`apps/worker`](./apps/worker) on `/api/*`, Cloudflare **D1** (binding `DB`), Durable Object `BoardRoom` (binding `BOARD_ROOMS`) for live updates — see [Section 0A](#0a-cloud-database-sign-in--email--what-to-configure-and-where) |
| **SPA Routing** | Handled by `not_found_handling = "single-page-application"` in [`wrangler.toml`](./wrangler.toml) (legacy `apps/web/public/_redirects` removed to avoid Workers error `[code: 100324]`) |

### Current [`wrangler.toml`](./wrangler.toml)

See the file itself — it now also declares `main` (the API Worker), the `DB` D1 binding, the `BOARD_ROOMS` Durable Object and `[vars] APP_URL`. It also has a `[env.preview]` block for PR builds. The only values you must edit are the two `database_id` lines (Section 0A, Step 1).

### Deploying Future Updates
Every push to `main` on GitHub automatically runs the build and deploys to `https://flowforge.sonupatel.dev`:
```powershell
git add .
git commit -m "Describe your change"
git push
```
*(Do not commit local temporary logs like `temp/`.)*

## 0A. Cloud Database, Sign-in & Email — What to Configure and Where

The Worker now does two things:

- **`/api/*`** goes to the API in [`apps/worker/src/index.ts`](./apps/worker/src/index.ts). It handles accounts, cloud sheets, sharing and live updates.
- **Every other path** serves the static web app from `apps/web/dist`, the same as before.

Signed-out visitors keep the old behaviour: sheets stay in the browser (IndexedDB). Once someone signs in, their sheets are stored in **Cloudflare D1** and they can share them with other people by email.

### Where every value lives (best practice)

| Kind of value | Where | Why |
| --- | --- | --- |
| Resource IDs and plain settings (D1 IDs, `APP_URL`, `GOOGLE_CLIENT_ID`) | [`wrangler.toml`](./wrangler.toml), committed | Not secrets. They are reviewed in PRs and identical on every deploy. |
| Secrets (`MAIL_SENDERS`, which holds the Gmail app passwords) | Cloudflare dashboard, type **Secret**, once per Worker | Encrypted by Cloudflare, never in Git. Deploys do not remove them. |
| Build settings (build/deploy commands, `NODE_VERSION`) | Cloudflare dashboard → Worker → Settings → Build | Belong to the CI pipeline, not the app |

> **Important:** every `wrangler deploy` replaces the Worker's plain-text variables with the `[vars]` list in `wrangler.toml`. A **Text** variable added only in the dashboard is deleted on the next deploy; **Secrets are kept**. So put plain values in `wrangler.toml` and add only Secrets in the dashboard.

### Values for this deployment

| What | Value | Where it is set |
| --- | --- | --- |
| Production Worker | `flowforge` → `https://flowforge.sonupatel.dev` | `name` in `wrangler.toml` |
| PR Previews (same Worker) | `flowforge` Worker Previews → `https://<branch>.flowforge.sonupatel.dev` | `[previews]` block in `wrangler.toml` |
| Production D1 | name `flowforge`, ID `b68575fa-ccfa-4d83-b108-4f2dd8e9eab8` | `wrangler.toml` → `[[d1_databases]]` ✅ already filled in |
| Preview D1 | name `flowforge-preview`, ID `350e6e71-fb72-4317-9b59-f4017c2e915c` | `wrangler.toml` → `[[previews.d1_databases]]` & `wrangler.preview-migrations.toml` ✅ already filled in |
| `APP_URL` (links in emails) | `https://flowforge.sonupatel.dev` (previews: empty, so each PR uses its own address) | `wrangler.toml` → `[vars]` & `[previews.vars]` ✅ already filled in |
| `GOOGLE_CLIENT_ID` | your OAuth client ID, e.g. `1234567890-abc.apps.googleusercontent.com` | `wrangler.toml` → `[vars]` **and** `[previews.vars]`, currently `""` (Google button hidden until set) |
| `MAIL_SENDERS` | JSON below, with display name `FlowForge` | Dashboard Secret on `flowforge` (Production **and** Previews Base configuration) |

What the names in `wrangler.toml` mean:

| Line | Meaning |
| --- | --- |
| `name = "flowforge"` | The Worker's name in Cloudflare (the dashboard entry the custom domain points at) |
| `[env.preview] name = "flowforge-preview"` | A second, separate Worker for PRs, built from the same code |
| `binding = "DB"` | The name the code uses for the database (`env.DB`). It is the same in both environments, so the code never knows which database it has. Do not rename it. |
| `database_name` / `database_id` | Which D1 database that binding points at (`flowforge` or `flowforge-preview`) |
| `[[durable_objects.bindings]] name = "BOARD_ROOMS"`, `class_name = "BoardRoom"` | **Live updates:** one small "room" per open sheet that pushes changes and cursors to everyone viewing it. `BoardRoom` is the class in `apps/worker/src/boardRoom.ts`, and `BOARD_ROOMS` is how the code reaches it. |
| `[[migrations]] tag = "v1"` | Tells Cloudflare to create the `BoardRoom` Durable Object class (this is *not* the database schema, which is in `db/migrations/`) |
| `[assets]` | Serves the built web app (`apps/web/dist`). `run_worker_first = ["/api/*"]` sends API calls to the Worker code. |

### Step 1 — D1 databases (done)

Both databases exist, and their IDs are in [`wrangler.toml`](./wrangler.toml):

```toml
[[d1_databases]]                       # PRODUCTION (builds of main)
binding = "DB"
database_name = "flowforge"
database_id = "b68575fa-ccfa-4d83-b108-4f2dd8e9eab8"
migrations_dir = "db/migrations"

[[env.preview.d1_databases]]           # PREVIEW (pull requests)
binding = "DB"
database_name = "flowforge-preview"
database_id = "350e6e71-fb72-4317-9b59-f4017c2e915c"
migrations_dir = "db/migrations"
```

The tables are created by the first deploy: `pnpm cf:deploy` / `pnpm cf:deploy:preview` apply [`db/migrations/`](./db/migrations) (Section 0B). To look at the data, open **Storage & Databases → D1 → flowforge → Console**, or run:

```powershell
npx wrangler d1 execute flowforge --remote --command "SELECT email, name, email_verified, created_at FROM users"
```

### Step 2 — `APP_URL` (done)

`APP_URL = "https://flowforge.sonupatel.dev"` in `[vars]` is the address used in the links inside emails. It is `https://` plus the host, with no trailing slash. The preview sets `APP_URL = ""`, so its emails link to the preview's own address.

### Step 3 — `MAIL_SENDERS` secret (registration, password reset and share emails)

Add this **on both Workers**: `flowforge` and `flowforge-preview`.

1. Open **dash.cloudflare.com → Workers & Pages → flowforge → Settings → Variables and Secrets → + Add**.
2. Fill in the fields:
   - **Type:** `Secret`
   - **Variable name:** `MAIL_SENDERS`
   - **Value** (one line; put each account's 16-character Google App Password where shown):
     ```json
     [{"email":"itfstorage2@jtdfoundation.org","appPassword":"<APP PASSWORD OF itfstorage2>","displayName":"FlowForge"},{"email":"itfstorage3@jtdfoundation.org","appPassword":"<APP PASSWORD OF itfstorage3>","displayName":"FlowForge"}]
     ```
3. Click **Deploy**. Secrets take effect immediately, without a rebuild.
4. Repeat on **Workers & Pages → flowforge-preview → Settings → Variables and Secrets**.

> 🔒 The app passwords go **only** into the dashboard field (or `npx wrangler secret put MAIL_SENDERS`, which prompts for the value). They are deliberately not written in this guide or any committed file, because anyone who can read the repository could then send mail as those accounts. The two passwords shared earlier in a chat should be revoked and replaced: Google Account of each sender → **Security → App passwords**.

| Field | Required | Format |
| --- | --- | --- |
| `email` | Yes | The Gmail / Google Workspace address that sends the mail |
| `appPassword` | Yes | The 16-character Google **App Password** (not the normal password). Spaces are allowed; they are removed automatically. |
| `displayName` | No | Sender name shown in the inbox. Defaults to `FlowForge`. |

Requirements on the Google side, for each sender account:

- **2-Step Verification is on** (App passwords only appear then): Google Account → Security → 2-Step Verification.
- **App password created:** Google Account → Security → App passwords → name it "FlowForge".
- `jtdfoundation.org` is a Google Workspace domain, so a **Workspace admin** may first need to allow it:
  - **admin.google.com → Security → Authentication → 2-Step Verification:** allow users to turn it on.
  - **Security → Less secure apps / App passwords:** app passwords must not be blocked.
- **Sending limits:** Workspace allows about 2,000 messages per day per account. Each email starts at a random sender and falls back to the other if one fails.

Which emails are sent:

| When | Email | Notes |
| --- | --- | --- |
| Someone registers with email + password | "Confirm your email for FlowForge" with a link (valid 24 h) | Until confirmed they can use their own sheets, but not sheets shared with them. Google sign-ups are confirmed automatically, so no email is sent. **No password is ever emailed.** |
| "Forgot password" | "Reset your FlowForge password" with a one-time link (valid 1 h) | The form gives the same answer for unknown emails. A reset signs out other devices. |
| Email change requested (Account settings → Email) | "Confirm your new email for FlowForge" to the **new** address, with a one-time link (valid 24 h) | The email changes only when it is clicked. At most one per minute per account |
| Email changed | "Your FlowForge email was changed" to the **old** address | Security notice |
| Password changed (Account settings) or reset | "Your FlowForge password was changed" | Security notice with a pointer to "Forgot password" in case it was not them |
| An owner shares a sheet | "Ada shared "Plan" with you" with a link to the sheet | Sent to new members only |
| "Resend confirmation email" (banner / account menu) | The confirmation email again | At most one per minute per account |

Behaviour without the secret:

- If `MAIL_SENDERS` is missing or invalid JSON, sign-in still works, but no emails are sent:
  - New accounts count as confirmed right away.
  - "Forgot password" tells people to ask the administrator for a reset link. Make one with `pnpm admin reset-link someone@example.com --d1 --url https://flowforge.sonupatel.dev`: it prints a `wrangler d1 execute` command to run, then the link to give to that person privately (valid 24 h, works once). The person chooses the new password themselves.
  - Changing the account email is not available (it needs the confirmation email).
  - The Worker log (**flowforge → Logs**) explains why.

### Step 4 — `GOOGLE_CLIENT_ID` (Sign in with Google)

1. Go to **console.cloud.google.com → APIs & Services**:
   1. **OAuth consent screen:** choose **External**, with app name *FlowForge* and your support email. Then **Publish app**; otherwise only listed test users can sign in.
   2. **Credentials → + Create credentials → OAuth client ID**, with application type **Web application** and name *FlowForge*.
   3. Under **Authorized JavaScript origins**, add:
      - `https://flowforge.sonupatel.dev`
      - `https://flowforge-preview.<your-account>.workers.dev` (the preview URL shown on the flowforge-preview Worker after its first deploy)
      - `http://localhost:5173` and `http://localhost:4000` (local development)
   4. Leave **Authorized redirect URIs** empty. No client secret is used.
2. Copy the **Client ID**.
3. Paste it into [`wrangler.toml`](./wrangler.toml) **in both places**, and commit:
   ```toml
   [vars]
   APP_URL = "https://flowforge.sonupatel.dev"
   GOOGLE_CLIENT_ID = "1234567890-abc123def456.apps.googleusercontent.com"

   [env.preview.vars]
   APP_URL = ""
   GOOGLE_CLIENT_ID = "1234567890-abc123def456.apps.googleusercontent.com"
   ```
   The client ID is public by design (every visitor's browser receives it), so committing it is safe. Do **not** add it in the dashboard as Text, because the next deploy would remove it. While it is `""`, the "Continue with Google" button is hidden and email + password still works.

### Optional variables (defaults are fine; if needed, add them to `[vars]` in `wrangler.toml`)

| Key | Default | When to change it |
| --- | --- | --- |
| `PASSWORD_HASH_ITERATIONS` | `20000` | Raise it (maximum `100000`) on the Workers **Paid** plan. The free plan's 10 ms CPU limit is why the default is lower. Existing passwords keep working after a change. |
| `MAIL_SMTP_HOST` | `smtp.gmail.com` | Only for a different mail provider that supports implicit TLS |
| `MAIL_SMTP_PORT` | `465` | Must be an implicit-TLS port. Port 587/STARTTLS is not supported. |
| `AUTH_ENABLED` | `true` | Set it to `false` to hide sign-in and turn the site back into browser-only mode |

### Build settings for the production Worker (`flowforge`)

In **Workers & Pages → flowforge → Settings → Build**:

| Field | Value |
| --- | --- |
| **Build command** | `pnpm install --frozen-lockfile --filter @flowforge/web... --filter @flowforge/worker... && pnpm build:web` |
| **Deploy command** | `pnpm cf:deploy` |
| **Builds for non-production branches** | **Off**. PRs deploy through the preview Worker in Section 0B, never this one. |
| **Build variables** | `NODE_VERSION` = `24`. Delete any `PNPM_VERSION` variable, because `packageManager` in `package.json` now pins pnpm `10.34.10`. If your build image ignores that field, set `PNPM_VERSION` = `10.34.10`. |

`pnpm cf:deploy` runs `wrangler d1 migrations apply DB --remote` against the **production** database, then `wrangler deploy`. If a migration fails, nothing is deployed.

Nothing is needed for the Durable Object (`BoardRoom`, which handles live updates between collaborators). `wrangler deploy` creates it from the `[[migrations]]` block in `wrangler.toml`, and SQLite-backed Durable Objects are available on the free plan.

### How sign-in and sharing behave

- The **Sign in** button is at the top right. It offers two options: **email + password**, and **Continue with Google**. If the same email is used both ways, it is one account.
- **Only signed-in users can share.** In the **Share** dialog, signed-in owners invite people by email as *Can view*, *Can comment* or *Can edit*. Signed-out users get the old read-only link share and a prompt to sign in.
- **The invitee gets an email** ("Ada shared "Plan" with you") with a link to the sheet, when `MAIL_SENDERS` is set. They sign in with that email, and the sheet appears in their list.
- Until a new email/password account confirms its address, a **yellow banner** offers to resend the confirmation email. A shared link opened before confirming shows the same button.
- **Owners can transfer a sheet** with the crown button next to a member who has an account. The old owner stays on as an editor.
- **Activity:** the Share dialog's *Activity* section shows who created, renamed, edited (counted per person per 10 minutes), shared or transferred the sheet. The last 500 entries are kept per sheet.
- **Account menu → Profile** edits the display name, job title and organization, and shows the email, whether it is confirmed, the sign-in methods and when the account was created.
- **Account menu → Change email** asks for the new address (and the password, for accounts that have one) and mails a confirmation link to it. The account moves only when that link is clicked: sign-in then uses the new address, sheets shared with the old address move with it, and the old address gets a notice.
- **Show password:** every password field has an eye button to show or hide what was typed.
- **Account menu → Change password** asks for the current password and signs out every other device. Google-only accounts see **Add a password**, which emails a set-password link (the same one-time link as "Forgot password").
- **Account menu → Signed-in devices** lists every browser where the account is signed in. You can sign out one of them, or use **Sign out everywhere else**.
- **Account menu → Delete account** asks for the password (Google-only accounts type their email instead). It then deletes the account, every sheet it owns, and its access to other people's sheets.
- **Saving:** each autosave is one request, however many items changed. If two people edit different parts of the same text field at the same time, both edits are kept. If they change the same words, the later save wins.
- Sheets made before signing in stay in that browser. To move them into the account, use **Account menu → Copy sheets from this browser to my account**.
- **Passwords are stored as salted PBKDF2-SHA256 hashes, never in plain text.** Nobody, including the database owner, can read them. This is invisible in the UI and adds no setup.
- Reset links expire after 1 hour and can be used only once. A reset signs out all other devices.

### Free plan notes

- **D1 free plan:** 5 GB of storage, 5 million rows read and 100,000 rows written per day. FlowForge saves are row-level, so normal use stays well within that.
- **Workers free plan:** 100,000 requests per day and 10 ms of CPU per request. Hashing is tuned to fit, as explained under `PASSWORD_HASH_ITERATIONS`.
- **Live updates:** each open sheet keeps a connection to its `BoardRoom` Durable Object, and Durable Object duration is billed while connections are open. To limit this, a tab that stays hidden for 60 seconds closes its connections and reconnects (and refreshes) when shown again. Check **Workers & Pages → Durable Objects → Metrics** now and then; the paid plan's included duration covers normal team use.
- **Security headers:** `apps/web/public/_headers` sends a Content-Security-Policy and other headers for the site, and the API sends its own. If you add an external script, font or image host, add it to `packages/backend/src/securityHeaders.ts` **and** `_headers`. A test checks that the two stay identical.

---

## 0B. Database Migrations and PR Previews (Separate Database)

### Schema changes are SQL files in `db/migrations/`

```text
db/migrations/
├─ 0001_initial_schema.sql        sheets, accounts, sharing
└─ 0002_devices_and_activity.sql  signed-in devices, sheet activity log
```

- **Every build applies the files that have not run yet**, in number order, before the new code goes live. Production builds apply them to the production D1, and PR builds to the preview D1. Each database records what has run in its `d1_migrations` table, so each file runs once per database.
- **Locally**, `pnpm dev` / `pnpm start` apply the same files to `data/flowforge.db` on start-up. The tests build their database from them too.
- **To change the schema**, add the next file (for example `0003_add_archive.sql`), keep the change additive, and never edit a file that has been merged. The rules are in [`db/README.md`](./db/README.md).

| Command | What it does |
| --- | --- |
| `pnpm cf:deploy` | Migrates the **production** D1, then deploys the `flowforge` Worker (used by the production Worker's build) |
| `pnpm cf:deploy:preview` | Migrates the **preview** D1, then deploys the `flowforge-preview` Worker (used by PR builds) |
| `pnpm db:migrate:prod` / `pnpm db:migrate:preview` | Applies pending migrations without deploying |
| `pnpm db:migrate:local` | Applies them to the local D1 used by `npx wrangler dev` |

### One-time setup: Worker Previews for pull requests (same `flowforge` Worker)

PR builds run as **Cloudflare Worker Previews** on the **same `flowforge` Worker**, bound to the separate `flowforge-preview` D1 database (`[[previews.d1_databases]]`) with an automatically isolated `BoardRoom` Durable Object namespace per PR. No second Worker is needed (you can delete any old `flowforge-preview` Worker).

1. The preview D1 database already exists, and its ID is in `wrangler.toml` (`[[previews.d1_databases]]`) and `wrangler.preview-migrations.toml`.
2. Open **dash.cloudflare.com → Workers & Pages → `flowforge` → Settings → Build**.
3. If you see the **Set up Worker Previews** banner (for existing Workers previously using `wrangler versions upload`), click **Set up → Switch to Worker Previews**.
4. Set the build settings:

   | Field | Value |
   | --- | --- |
   | **Build command** | `pnpm install --frozen-lockfile --filter @flowforge/web... --filter @flowforge/worker... && pnpm build:web` |
   | **Deploy command** | `pnpm cf:deploy` |
   | **Enable Preview Builds** (non-production branches) | **On** |
   | **Preview command** | `pnpm cf:deploy:preview` *(if Cloudflare requires `wrangler preview` literally in the command field, use `pnpm db:migrate:preview && pnpm --filter @flowforge/worker exec wrangler preview --config ../../wrangler.toml`)* |
   | **Build variables** | `NODE_VERSION` = `24` |

5. Add `MAIL_SENDERS` to the **Previews Base configuration** so every new PR Preview inherits it:
   - In the dashboard: **Workers & Pages → `flowforge` → Settings → Variables and Secrets → Previews (Base)** → **+ Add** (Type: **Secret**, Name: `MAIL_SENDERS`), **or**
   - Via CLI: `npx wrangler preview base-config secret put MAIL_SENDERS`.
   - `APP_URL` and `GOOGLE_CLIENT_ID` come automatically from `[previews.vars]` in `wrangler.toml`.

Every PR push now creates its own isolated Preview URL (`https://<branch>.flowforge.sonupatel.dev` and `https://<branch>-flowforge.<your-account>.workers.dev`) and posts the link in the PR comment — using `flowforge-preview` D1 so PRs never touch production data.

---

## 0C. Checklist: Exactly What to Set Where

Do these once on the **`flowforge`** Worker (dash.cloudflare.com → Workers & Pages → **flowforge**).

**A. Build & Preview settings (`flowforge`)**

| # | Where | What |
| --- | --- | --- |
| 1 | Settings → **Build** → **Set up Worker Previews** banner | Click **Set up → Switch to Worker Previews** (one-time switch from `wrangler versions upload`) |
| 2 | Settings → **Build** → Build command | `pnpm install --frozen-lockfile --filter @flowforge/web... --filter @flowforge/worker... && pnpm build:web` |
| 3 | Settings → **Build** → Deploy command | `pnpm cf:deploy` |
| 4 | Settings → **Build** → Enable Preview Builds | **On** |
| 5 | Settings → **Build** → Preview command | `pnpm cf:deploy:preview` *(or `pnpm db:migrate:preview && pnpm --filter @flowforge/worker exec wrangler preview --config ../../wrangler.toml`)* |
| 6 | Settings → **Build** → Variables | `NODE_VERSION` = `24`; delete `PNPM_VERSION` (pnpm is pinned in `package.json`) |
| 7 | Settings → **Variables and Secrets** (Production) | Add Secret `MAIL_SENDERS` (Section 0A, Step 3); remove any old **Text** `GOOGLE_CLIENT_ID` / `APP_URL` entries |
| 8 | Settings → **Variables and Secrets** (Previews Base) | Add Secret `MAIL_SENDERS` (same value, so every PR preview inherits it) |

*(If you previously created a separate `flowforge-preview` Worker, you can delete it now.)*

**B. Google** (optional, for "Continue with Google")

| # | Where | What |
| --- | --- | --- |
| 9 | console.cloud.google.com → APIs & Services → Credentials | Create the Web OAuth client (Section 0A, Step 4) |
| 10 | `wrangler.toml` → `[vars]` and `[previews.vars]` | `GOOGLE_CLIENT_ID = "…apps.googleusercontent.com"`, committed |

**C. Google Workspace** (each sender: `itfstorage2@…`, `itfstorage3@jtdfoundation.org`)

| # | Where | What |
| --- | --- | --- |
| 11 | myaccount.google.com → Security | 2-Step Verification on, then create a new App password "FlowForge", and put it into `MAIL_SENDERS` |

**After merging, check:**

1. **flowforge → Deployments → build log:** shows `0001_initial_schema.sql ✅`, `0002_devices_and_activity.sql ✅`, then the deploy.
2. **Registration:** on `https://flowforge.sonupatel.dev`, sign up with a real address. The "Confirm your email" message arrives, and its link returns with "Email confirmed".
3. **Password reset:** "Forgot password" sends the reset email, and the link lets you set a new password.
4. **Sharing:** share a sheet with a second address. That address gets the "shared with you" email.
5. **If no email arrives:** open **flowforge → Logs**. A line like `Sending mail via … failed: 535` means the app password is wrong or blocked by the Workspace admin.

---

## 1. Executive Summary

- **Do you already have the required files?** **Yes.** [`wrangler.toml`](./wrangler.toml) is now configured for **Cloudflare Workers (Static Assets)** with `[assets]` and `not_found_handling = "single-page-application"`, and the web app uses Vite root base `/` and zero-backend IndexedDB storage by default.
- **Do you need to change any application code?** **No.** Only the dashboard settings in the checklist below, plus `GOOGLE_CLIENT_ID` in `wrangler.toml` once you have it.
- **Do you need a backend server or API Worker?** It is included: [`apps/worker`](./apps/worker) serves `/api/*` with D1. Signed-out visitors still run 100% in the browser using IndexedDB and `#state=...` share URLs; signed-in users get cloud sheets and sharing.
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
| Shared API (`packages/backend`) | **Ready** | [`packages/backend`](./packages/backend) | Hono routes + database-neutral `SqlDatabase` interface; used by both runtimes below. |
| Cloudflare API Worker | **Ready** | [`apps/worker`](./apps/worker) | D1 adapter ([`d1Database.ts`](./apps/worker/src/d1Database.ts)) + Durable Object live updates ([`boardRoom.ts`](./apps/worker/src/boardRoom.ts)). |
| Local Node server (`apps/server`) | **Local / VPS only** | [`apps/server/src/sqliteDatabase.ts`](./apps/server/src/sqliteDatabase.ts) | Same API on Node with a local `better-sqlite3` file. Not deployed to Cloudflare. |

---

## 3. Do You Need to Change Anything?

> **Note:** Sections 3 and 4 describe the original static-only setup and are kept for reference. Accounts, cloud sheets and sharing need the **Workers** deployment from Section 0A. **Cloudflare Pages (Option B) cannot run the API Worker**: it deploys a browser-only site with no Sign in button.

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
     pnpm install --frozen-lockfile --filter @flowforge/web... --filter @flowforge/worker... && pnpm build:web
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

## 7. Local Setup and Moving to Another Database Later

### Local development (unchanged: local SQLite file)
`pnpm dev` / `pnpm start` run [`apps/server`](./apps/server) with a local SQLite file (`DB_PATH`, default `./data/flowforge.db`). On start-up it applies the same SQL files in `db/migrations/` that Cloudflare uses. To try sign-in and email locally, add these keys to your **`.env`** file in the repository root (same names and formats as in Cloudflare; all optional):

```dotenv
GOOGLE_CLIENT_ID=1234567890-abc123def456.apps.googleusercontent.com
MAIL_SENDERS=[{"email":"sender1@yourdomain.org","appPassword":"abcd efgh ijkl mnop","displayName":"FlowForge"}]
APP_URL=http://localhost:5173
# ALLOW_ANONYMOUS_SHEETS=true   # default locally: sheets without an owner work without signing in
# AUTH_ENABLED=true
```

`.env` is git-ignored — keep real app passwords only there. To test the Worker itself with a local D1, run `pnpm build:web` and then `npx wrangler dev`. Put local secrets for that in a git-ignored **`.dev.vars`** file using the same `KEY=value` lines.

### Migrating to Postgres, AWS (RDS/Aurora) or another platform
All SQL goes through one small interface: `SqlDatabase` in [`packages/backend/src/db/types.ts`](./packages/backend/src/db/types.ts), which provides `all`, `first`, `run`, `batch` and `insertMany`. The routes and the repository never touch D1 or better-sqlite3 directly. To move to another database:

1. Write an adapter that implements `SqlDatabase`, for example with `pg` or `postgres.js`. Convert the `?` placeholders to `$1, $2…` and run `batch` in a transaction.
2. Port the DDL in [`packages/backend/src/db/schema.ts`](./packages/backend/src/db/schema.ts). These SQLite-specific bits need Postgres equivalents:
   - `INSERT OR IGNORE` → `ON CONFLICT DO NOTHING`
   - `PRAGMA table_info` → `information_schema.columns`
   - `json_each` in `insertMany` → `jsonb_to_recordset` or a multi-row `VALUES`
   - `ORDER BY rowid` → an explicit ordering column
   - `TEXT` timestamps → `timestamptz`, if you want them
3. Copy the data: `npx wrangler d1 export flowforge --remote --output flowforge.sql`, then load it into the new database.
4. Host the API wherever you like. On Node, use `createServerApp` in [`apps/server`](./apps/server) with the new adapter. On Workers, put **Hyperdrive** in front of Postgres and pass the adapter to `createApiApp`. For live updates across several servers, replace `MemoryEventHub` with a shared bus such as Redis pub/sub.

---

## 8. Troubleshooting

| Issue | Likely Cause | Fix |
| --- | --- | --- |
| `Invalid _redirects configuration: Line 1: Infinite loop detected [code: 100324]` | Legacy Pages `apps/web/public/_redirects` (`/* /index.html 200`) conflicts with Workers Static Assets | Delete `apps/web/public/_redirects` and push; `not_found_handling = "single-page-application"` in [`wrangler.toml`](./wrangler.toml) handles SPA routing |
| `The Cloudflare application detection logic has been run in the root of a workspace` | `npx wrangler deploy` ran while `wrangler.toml` still used `pages_build_output_dir` instead of `[assets]` | Ensure [`wrangler.toml`](./wrangler.toml) uses `[assets]` (`directory = "apps/web/dist"`) and push it to GitHub |
| `wrangler preview` fails with unknown command | `wrangler preview` was removed in modern Wrangler (v3/v4) | Use `npx wrangler versions upload` as the Preview / Non-production branch deploy command |
| Build fails compiling `better-sqlite3` | Cloudflare ran root `pnpm install` including `apps/server` | Ensure prebuilt binaries or filtered install (`pnpm install --filter @flowforge/web... --frozen-lockfile && pnpm build:web`) is used |
| Build fails on Node version | Default Cloudflare build image Node version is older | Set `NODE_VERSION=24` (or `22`) in Build Variables |
| `pnpm` lockfile error | A different `pnpm` version in CI | `package.json` pins `pnpm@10.34.10`; remove `PNPM_VERSION` or set it to `10.34.10` |
| `no such table: users` (or any table) in Worker logs | Migrations were not applied to that database | Run `pnpm db:migrate:prod` (or `:preview`); check the deploy command is `pnpm cf:deploy` / `pnpm cf:deploy:preview` |
| Deploy fails in `d1 migrations apply` | A SQL file has an error, or an applied file was edited | Fix it in a **new** migration file; never edit a file that already ran |
| Print / PDF export opens but no print dialog | Pop-up blocked | Allow pop-ups for the site; otherwise the printable HTML is downloaded instead |
| Refreshing `/board/:id` gives 404 | SPA fallback not enabled | Confirm `not_found_handling = "single-page-application"` is set under `[assets]` in [`wrangler.toml`](./wrangler.toml) |
| Deploy fails: `database_id` invalid / not found | Placeholder still in `wrangler.toml`, or the ID belongs to another account | Paste the UUID from `npx wrangler d1 list` into `database_id` (Section 0A, Step 1) |
| No **Sign in** button on the live site | `DB` binding missing, `AUTH_ENABLED=false`, or the Worker failed to start | Check `wrangler.toml` `[[d1_databases]]`, and the logs under **Workers & Pages → flowforge → Logs** |
| "Password reset emails are not set up on this server yet." on Forgot password | `MAIL_SENDERS` secret missing or not valid JSON | Re-add it as one-line JSON (Section 0A, Step 3); the Worker log names the problem |
| Reset email never arrives | Wrong App Password, 2-Step Verification off, or Gmail quota reached | Create a new App Password; add another sender to `MAIL_SENDERS`; check the spam folder |
| "Continue with Google" missing or shows `origin_mismatch` | `GOOGLE_CLIENT_ID` not set, or the site origin is not in **Authorized JavaScript origins** | Add `https://flowforge.sonupatel.dev` to the OAuth client (Section 0A, Step 4) |
| Subdomain stuck on "Initializing" | Conflicting existing DNS record for `flowforge` | Check Cloudflare DNS tab for duplicate `A`/`AAAA`/`CNAME` records named `flowforge` |
