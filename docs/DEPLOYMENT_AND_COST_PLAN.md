# Dukan Saathi — Production Deployment & Cost Plan (`ap-south-1` + Cloudflare Pages)

## 1. Cost-Effective Architecture (`ap-south-1` Mumbai)

- **Compute (NestJS API):** Amazon EC2 `t3.micro` (Amazon Linux 2023 + Docker/Node 22 + Caddy HTTPS reverse proxy) — **750 hrs/month covered under 12-month AWS Free Tier**; post-Free Tier ~$7.50/month (~₹650/month) or `t4g.micro` ~$6.10–$7.30/month. *Note: AWS App Runner is NOT recommended initially because it has no permanent free tier (~$20–$25+/mo minimum idle+active billing).*
- **Database (PostgreSQL):** Amazon RDS `db.t3.micro` Single-AZ, 20 GB gp3, private subnet / security-group access from EC2 only — **750 hrs/month + 20 GB storage covered under 12-month AWS Free Tier**; post-Free Tier ~$18–$21/month (~₹1,550–₹1,800/month). Automatic daily snapshots (7-day retention) enabled.
- **Object Storage & Backups:** Amazon S3 (`dukan-sathi-media-<account>-ap-south-1`) — Private bucket (Block Public Access ON, SSE-S3 AES256, Versioning ON, Lifecycle transition to Standard-IA after 30 days). S3 5 GB standard storage covered in 12-month Free Tier; typically <$1–$3/month at early scale.
- **Redis:** **NOT provisioned ($0)** — code audit confirmed zero Redis usage in NestJS modules (`ThrottlerModule` runs in-memory on single-node deployment).
- **Secrets & Logs:** AWS Systems Manager Parameter Store (Standard parameters: free) + CloudWatch Logs (`5 GB/mo` ingestion free tier, 30-day retention).
- **Admin Panel:** Cloudflare Pages (`admin-panel/dist` built via `tsc -b && vite build`) — **$0/month** on Cloudflare Pages Free plan (`*.pages.dev` preview/production URL until custom domain is mapped).

*All paid AWS charges in India (AISPL) attract 18% GST (claimable with valid GSTIN).*

## 2. Manual Pre-Requisites / Blockers Before Live Provisioning

1. **AWS Credentials:** Run `aws login` (or configure IAM profile) in `ap-south-1` and confirm billing/Free Tier status.
2. **Cost Approval:** Confirm estimated post-Free-Tier monthly spend before running CloudFormation/EC2/RDS provisioning.
3. **Cloudflare CLI:** Install Wrangler (`npm i -g wrangler`) and run `wrangler login`.
4. **Production Secrets (`.env` / SSM Parameter Store):**
   - `JWT_SECRET` (random >= 32 chars)
   - `GOOGLE_CLIENT_ID` (from Google Cloud Console OAuth Web Client ID)
   - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
   - `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, Meta access tokens per shop (or platform default)
   - `CORS_ORIGINS` (Cloudflare Pages `https://<project>.pages.dev` origin)

## 3. Flutter Production Build & Integration Commands

Pass runtime cloud configuration cleanly via `--dart-define` (offline mode remains active automatically when `API_BASE_URL` is omitted or offline):

```powershell
flutter build apk --release `
  --dart-define=API_BASE_URL=https://api.yourdomain-or-aws.nip.io/api/v1 `
  --dart-define=GOOGLE_SERVER_CLIENT_ID=<YOUR_WEB_OAUTH_CLIENT_ID> `
  --dart-define=RAZORPAY_KEY=<YOUR_RAZORPAY_KEY_ID>
```
