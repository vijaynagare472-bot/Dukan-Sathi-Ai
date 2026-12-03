# Dukan Sathi AI

AI-powered Business Operating System for Indian small businesses:
NestJS + PostgreSQL backend, Flutter mobile app, and a Next.js admin panel.

## Parts of this repo

| Directory | What |
|---|---|
| `/` (root) | NestJS backend (`api/v1`) |
| `mobile/` | Flutter app (Android/iOS) - see [mobile/README.md](mobile/README.md) |
| `admin-panel/` | Next.js super-admin panel |

## Mobile app (ready)

- `flutter analyze`: 0 issues
- Release APK is built automatically by GitHub Actions on every push/PR
  (Actions tab -> latest run -> artifact `dukan-sathi-apk`)

---

# Dukan Sathi AI - Backend

NestJS + PostgreSQL (Prisma) backend for the Dukan Sathi AI Business Operating System.
This is the Phase 2 core foundation: multi-tenant auth, billing/POS, inventory,
purchases, expenses, customers, suppliers, staff/salary, and an AI assistant
foundation with permission-controlled tools and audit logging.

## Architecture

- **Multi-tenant**: every business-scoped table carries `businessId`; all queries are scoped by it (enforced in services).
- **Auth**: JWT (phone/email + password), per-business roles: OWNER, MANAGER, ACCOUNTANT, CASHIER, STAFF.
- **Financial integrity**: sales, payments, stock movements and dues update inside single DB transactions.
- **Audit**: every create/update/delete/cancel/AI action is recorded in `audit_logs`.
- **AI**: read-only tool registry (Hindi intent matching) + propose/approve flow for write actions. AI can never execute a financial write without explicit approval.

## Run locally

```bash
docker compose up -d          # PostgreSQL + Redis
npm install
cp .env.example .env
npx prisma migrate dev        # create schema
npm run start:dev             # http://localhost:3000/api/v1
```

Health check: `GET /api/v1/health`

## API overview (all under /api/v1)

| Module | Endpoints |
|---|---|
| auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/businesses` |
| businesses | `GET /businesses`, `GET /businesses/dashboard` |
| products | CRUD + `lowStock=true`, `/valuation`, `/:id/movements`, `/:id/adjust-stock` |
| customers | CRUD + `/:id/ledger` |
| suppliers | CRUD + `/:id/ledger` |
| sales | create bill, list, `:id`, `:id/payments`, `:id/cancel`, `daily-report` |
| purchases | create purchase, list, `:id/payments` |
| expenses | CRUD + `summary` |
| staff | create, attendance, salaries |
| ai | `GET /ai/tools`, `POST /ai/chat`, propose/approve write actions |

## Implemented modules

- **Firebase Auth**: `POST /auth/firebase` with a Firebase ID token (phone OTP from the mobile app); falls back to password login
- **Hotel/Restaurant**: `POST /restaurant/tables`, KOT create/open/close/cancel (`/restaurant/kots`), daily closing with food-cost % (`GET /restaurant/daily-closing?date=`)
- **Gemini AI assistant**: set `GEMINI_API_KEY` and `/ai/chat` answers in Hindi using real database data through the controlled tool registry; without a key it falls back to the rule-based matcher
- **AI usage limits per plan**: FREE 20/day, STARTER 100, PRO 300, PREMIUM_AI 1000
- **Razorpay subscriptions**: `POST /subscriptions/checkout` (order creation), `POST /subscriptions/verify` (HMAC signature verification), `POST /webhooks/razorpay` (webhook signature verified against raw body)
- **Admin APIs**: `GET /admin/overview`, `/admin/businesses`, `/admin/users`, `/admin/ai-usage`, `/admin/audit-logs` - protected by a `SuperAdminGuard` (user.isSuperAdmin)
- **Admin panel**: `admin-panel/` Next.js app (`npm run dev` on port 3001, proxies `/api` to the backend)

## Next phases

- Redis-backed caching, rate limiting, offline sync endpoints
- Invoice PDF generation and WhatsApp sharing
- Voice command entry and OCR invoice scanning
- Multi-branch support and additional business categories
