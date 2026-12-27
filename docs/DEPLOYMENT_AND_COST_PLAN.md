# Dukan Saathi — Production Deployment & Cost Plan (`ap-southeast-2` Sydney + Cloudflare Pages)

## 1. Region Resolution (`ap-south-1` vs `ap-southeast-2`)
- **`ap-south-1` (Mumbai) Blocked:** Calling `ec2:DescribeInstances` in `ap-south-1` failed with an explicit AWS Organizations Service Control Policy deny (`arn:aws:organizations::358563824694:policy/o-naji4xynnj/service_control_policy/p-hdj2wijy`).
- **`ap-southeast-2` (Sydney) Verified:** Home region (`ap-southeast-2a/2b/2c`), default VPC (`vpc-024f9b874bca5e0cb`), private subnets, RDS PostgreSQL `db.t3.micro` (Postgres 11–18), CloudFormation, SSM, CloudWatch Logs, and S3 are authorized.
- Template adapted and AWS-validated at [aws-sydney-production.yaml](file:///C:/projects/newonline/Dukan-Sathi-Ai/Dukan-Sathi-Ai/infra/aws-sydney-production.yaml).

## 2. Estimated Monthly Cost (`ap-southeast-2` Sydney)
`aws freetier get-free-tier-usage` returned `[]` for this Organizations member account, so **we do NOT assume Free Tier applies**:

- **EC2 `t3.micro` (24/7):** ~$9.64/mo + **Public IPv4** (~$3.65/mo) + **20 GB gp3 EBS** (~$2.20/mo) ≈ **$15.49/mo**
- **RDS PostgreSQL `db.t3.micro` Single-AZ (private, encrypted, 7-day backups):** ~$20.00/mo + **20 GB gp3 SSD** (~$2.20/mo) ≈ **$22.20/mo**
- **S3 Private Bucket + CloudWatch Logs:** ~$1.00–$2.00/mo at initial load
- **Redis:** **Not provisioned ($0/mo)** — zero Redis dependency in NestJS modules
- **Cloudflare Pages (`dukan-sathi-admin`):** **$0/mo** (Free plan)
- **Estimated Total (without Free Tier):** **~$38–$41 USD/mo** before tax (**~$45–$48 USD/mo** including 18% GST if billed to an Indian entity; if 12-month Free Tier credits are active on your Organizations payer account, compute/RDS base charges drop accordingly leaving IPv4 + egress ~$3.65–$5/mo).

## 3. One-Command Execution After Budget Approval
Run [deploy-sydney-and-pages.ps1](file:///C:/projects/newonline/Dukan-Sathi-Ai/Dukan-Sathi-Ai/deploy/deploy-sydney-and-pages.ps1) locally, then populate `RAZORPAY_*` and `WHATSAPP_*` directly into `/dukan-sathi/prod/*` via AWS SSM Parameter Store (never paste secrets in chat).
