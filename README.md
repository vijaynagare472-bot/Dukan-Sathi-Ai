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

## Next phases

- Firebase Auth integration (phone OTP) alongside password auth
- Hotel/Restaurant module (tables, KOT, menu)
- Gemini-powered assistant on top of the controlled tool registry
- Razorpay subscriptions + admin web panel
- Redis-backed caching and rate limiting
