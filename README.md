# BuildLedger

Collections, automated milestone billing, bank email reconciliation, and site inventory management for real-estate builders and contractors.

BuildLedger parses buyer sale agreements (PDF or manual entry), generates GST-compliant demand letters the moment a construction stage is certified, delivers notices via email and WhatsApp (with optional home-loan bank CC), automatically reconciles incoming NEFT/RTGS credit alerts, and keeps site material usage and order requests strictly separated by role.

## Quick start

```bash
cp .env.example .env
# Generate a 32+ byte session signing secret and paste it into .env as AUTH_SECRET:
openssl rand -base64 32

npm install
npm run build
npm start          # serves http://localhost:3000
```

For local HTTP development (`http://localhost:3000`), set `COOKIE_SECURE="false"` in `.env`. Omit it (or set `"true"`) on HTTPS staging and production deployments.

### Initial bootstrap accounts

On first startup with a fresh data file, BuildLedger initializes a starter workspace with three role-separated accounts. Change or replace these immediately after staging bootstrap (you can also set `SEED_ADMIN_PASSWORD` in `.env` before first boot):

| Role | Email | Default password | Access |
| :-- | :-- | :-- | :-- |
| Owner (`ADMIN`) | `owner@meridianbuildcon.in` | `admin123` (or `SEED_ADMIN_PASSWORD`) | Full workspace, Team & settings |
| Finance (`FINANCE`) | `finance@meridianbuildcon.in` | `finance123` | Summary, Contracts, Milestones, Demands, Payment Inbox |
| Site manager (`INVENTORY`) | `inventory@meridianbuildcon.in` | `inventory123` | Inventory, Usage log, Order requests |

## Core capabilities

1. **Contracts** — Upload typed or scanned sale agreement PDFs (or enter details manually). The built-in parser extracts buyer details, unit, carpet area, lender, and payment stages without external API keys; optional `GEMINI_API_KEY` adds OCR/vision support for scanned PDFs. Generates Buyer Statement of Account (SOA) PDFs.
2. **Milestones** — Visual tower elevation per project. Certify a completed stage once to bill every queued buyer their exact stage share + GST in one click, with sequential stage guards and automatic loan-bank CC.
3. **Demands & Payment Inbox** — GST demand letter PDFs, official payment receipt PDFs, Sec 194-IA 1% TDS & Form 16B tracking, RERA delayed payment interest & aging buckets, bulk overdue reminders, Tally/Excel CSV export, and automatic bank email reconciliation (via inbound webhook or pasted email) with duplicate-UTR protection.
4. **Site Inventory** — Track yard stock levels, log materials used with work reason and contractor/floor, add deliveries, one-tap Over / OK / Full flags, owner-approved material order requests (indent → approve → GRN), and stock CSV export.
5. **Role-based access control** — Enforced in navigation, Edge middleware, and every API handler. Finance cannot access Inventory or Admin; Site Managers cannot access Finance or Buyer data. Unauthorized attempts are logged to the owner's Activity feed.

## Environment variables

See [`.env.example`](.env.example) for the complete reference.

| Variable | Required | Purpose |
| :-- | :-- | :-- |
| `AUTH_SECRET` | Yes (prod) | 32+ character random secret for HMAC-signed HTTP-only session cookies. App fails closed in production if missing or weak. |
| `COOKIE_SECURE` | No | Defaults to `true` in production (`NODE_ENV=production`). Set `"false"` only for local HTTP testing. |
| `BUILDLEDGER_DATA_FILE` | No | Path to the JSON datastore (default `data/buildledger-db.json`). |
| `SEED_ADMIN_PASSWORD` | No | Overrides the initial owner password when creating a fresh datastore. When set, Finance & Site Manager starter accounts are disabled with random passwords unless `SEED_FINANCE_PASSWORD` / `SEED_INVENTORY_PASSWORD` are also set. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional | Live email delivery with PDF attachments via [Resend](https://resend.com). Without these, notices are saved in the Demands outbox. |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME` | Optional | Live WhatsApp template delivery via Meta WhatsApp Business Cloud API. |
| `GEMINI_API_KEY` (`GEMINI_MODEL`) | Optional | AI PDF extraction fallback for scanned or non-standard agreements. |
| `INBOUND_EMAIL_WEBHOOK_SECRET` | Optional | Bearer/header secret (`x-webhook-secret`) protecting `POST /api/integrations/email-webhook` for Resend Inbound, Postmark, or SendGrid. |

## Scripts

| Command | Description |
| :-- | :-- |
| `npm run dev` | Start Next.js development server on port 3000 |
| `npm run build` | Production build (includes type & lint verification) |
| `npm start` | Serve production build on port 3000 |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm run check` | Run full end-to-end API, RBAC, PDF, payment, inventory, and security test suite against an isolated temporary server & database |
| `npm run check:reader` | Test the contract PDF parser across 7 real-world layout fixtures (run against a running server or `BASE_URL=...`) |
| `npm run db:reset` | Remove `data/buildledger-db.json` so a fresh datastore is initialized on next request |

## Architecture

- **Framework:** Next.js 14 (App Router, TypeScript strict mode) + Tailwind CSS 3, bundled Geist & Instrument Serif fonts, Lucide icons.
- **PDF engine:** `pdf-lib` for generating GST demand letters, payment receipts, and multi-page statements of account; `unpdf` for layout-aware PDF contract extraction.
- **Storage:** Zero-native-binary atomic JSON store (`src/lib/prisma.ts`) mirroring [`prisma/schema.prisma`](prisma/schema.prisma). Suitable for single-node staging or pilot deployments on a persistent disk; migrate to PostgreSQL via `prisma/schema.prisma` for multi-instance production workloads.
- **Security:** Scrypt salted password hashing (timing-safe verification), HMAC-SHA256 HTTP-only `SameSite=Lax` cookies, sliding-window login/webhook rate limiting, strict HTTP security headers (`next.config.mjs`), CSP-sandboxed email previews, and CSV formula-injection protection.

```text
src/
  app/
    (app)/                 Signed-in pages: overview, finance, contracts, milestones, demands, inventory, admin
    login/, access-denied/ Auth and RBAC boundary pages
    api/                   REST endpoints (auth, contracts, milestones, demands, inventory, integrations, metrics, admin)
  components/
    contracts/             Contract detail drawer
    demands/               Demand detail drawer & payment inbox panel
    inventory/             Stock meter, item detail drawer & modals
    dashboard/             Shared KPI & summary blocks
    ui/                    Reusable primitives (Form, Overlay, Pills, Segmented, Select, Toast, Charts, Messages)
  lib/
    auth.ts, rbac.ts, session-config.ts, rate-limit.ts, audit.ts
    pdf-parser.ts, pdf-generator.ts, stage-linking.ts, demand-engine.ts
    payment-mail-parser.ts, compliance.ts, notifications.ts
    prisma.ts, seed-data.ts, view-models.ts, metrics.ts, http.ts, api-client.ts
prisma/schema.prisma       PostgreSQL schema reference for scaling beyond single-node storage
scripts/                   Automated E2E (`check.mjs`) and PDF parser (`check-reader.mjs`) verification suites
```

## Staging deployment checklist

### Fast staging deploy (Vercel or Render — zero API keys needed)
BuildLedger runs end-to-end in **Outbox mode** with no external messaging keys and automatically switches storage to `os.tmpdir()` on serverless platforms like Vercel (no read-only filesystem errors).

1. Import this GitHub repository in **Vercel** (zero-config preview; resets when serverless function sleeps) or **Render / Railway** (mount a persistent volume at `/app/data` for permanent storage).
2. Add these 4 environment variables in your host's project settings:
   - `AUTH_SECRET` — 32+ random characters (`openssl rand -base64 32`)
   - `SEED_ADMIN_PASSWORD` — strong Owner sign-in password
   - `SEED_FINANCE_PASSWORD` — strong Finance sign-in password
   - `SEED_INVENTORY_PASSWORD` — strong Site Manager sign-in password
   *(Leave `COOKIE_SECURE` unset so HTTPS cookies stay `Secure`.)*
3. Deploy and sign in as Owner to customize company details under **Team & settings → Company**.

### Before full production go-live
1. Connect a persistent PostgreSQL database using [`prisma/schema.prisma`](prisma/schema.prisma) for multi-instance production workloads.
2. Configure Resend, Meta WhatsApp Cloud API, Gemini (optional, for scanned PDFs), and `INBOUND_EMAIL_WEBHOOK_SECRET`, then confirm every connection shows **Live** under **Team & settings → Connections**.
3. Review GST rate, RERA delayed-interest percentage, escrow bank details, and legal wording with your finance team before issuing live buyer notices.
