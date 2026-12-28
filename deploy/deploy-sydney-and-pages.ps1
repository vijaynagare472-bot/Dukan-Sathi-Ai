param(
  [string]$Region = 'ap-southeast-2',
  [string]$StackName = 'dukan-sathi-prod',
  [string]$PagesProject = 'dukan-sathi-admin',
  [string]$WorkerProxyName = 'dukan-sathi-api',
  [string]$GoogleWebClientId = '',
  [string]$RazorpayKeyId = ''
)

$ErrorActionPreference = 'Stop'
$env:AWS_PAGER = ''

$AccountId = aws sts get-caller-identity --query "Account" --output text
$VpcId = aws ec2 describe-vpcs --region $Region --filters "Name=isDefault,Values=true" --query "Vpcs[0].VpcId" --output text
$SubnetId = aws ec2 describe-subnets --region $Region --filters "Name=vpc-id,Values=$VpcId" "Name=availability-zone,Values=${Region}a" --query "Subnets[0].SubnetId" --output text

if (-not $VpcId -or $VpcId -eq 'None' -or -not $SubnetId -or $SubnetId -eq 'None') {
  throw "Could not find default VPC/public subnet in $Region"
}

# Create/update a $10 USD (~Rs 850) billing budget alert if permitted
$ErrorActionPreference = 'Continue'
$BudgetJson = @{
  BudgetName = "dukan-sathi-hard-cap-10usd"
  BudgetLimit = @{ Amount = "10"; Unit = "USD" }
  TimeUnit = "MONTHLY"
  BudgetType = "COST"
} | ConvertTo-Json -Compress
aws budgets create-budget --account-id $AccountId --budget $BudgetJson 2>$null | Out-Null
$ErrorActionPreference = 'Stop'

# Generate strong credentials locally without printing to stdout
$Bytes1 = New-Object byte[] 24
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($Bytes1)
$DbPass = ([Convert]::ToBase64String($Bytes1) -replace '[^a-zA-Z0-9]', 'A').Substring(0, 24)

$Bytes2 = New-Object byte[] 48
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($Bytes2)
$JwtSecret = [Convert]::ToBase64String($Bytes2)

Write-Host "Deploying CloudFormation stack $StackName in $Region..."
aws cloudformation deploy `
  --region $Region `
  --stack-name $StackName `
  --template-file "$PSScriptRoot\..\infra\aws-sydney-production.yaml" `
  --capabilities CAPABILITY_IAM `
  --parameter-overrides `
    EnvironmentName=prod `
    VpcId=$VpcId `
    BackendSubnetId=$SubnetId `
    DbMasterPassword=$DbPass
if ($LASTEXITCODE -ne 0) { throw "CloudFormation deploy failed" }

$OutputsJson = aws cloudformation describe-stacks --region $Region --stack-name $StackName --query "Stacks[0].Outputs" --output json | ConvertFrom-Json
$Out = @{}
foreach ($item in $OutputsJson) { $Out[$item.OutputKey] = $item.OutputValue }

$BackendIp = $Out['BackendPublicIp']
$RdsEndpoint = $Out['RdsEndpoint']
$BucketName = $Out['MediaBucketName']
$SslipOrigin = "https://$($BackendIp.Replace('.', '-')).sslip.io"
$HttpOrigin = "http://$($BackendIp.Replace('.', '-')).sslip.io"
$PagesOrigin = "https://$PagesProject.pages.dev"
$DbUrl = "postgresql://dukanadmin:$DbPass@${RdsEndpoint}:5432/dukan_sathi?schema=public&sslmode=require"

# Deploy lightweight zero-cost Cloudflare Worker HTTPS proxy so Admin & APK have guaranteed Edge TLS
$WorkerDir = Join-Path $env:TEMP "ds_worker_proxy"
New-Item -ItemType Directory -Force $WorkerDir | Out-Null
$WorkerJs = @"
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const target = '$HttpOrigin' + url.pathname + url.search;
    const headers = new Headers(request.headers);
    headers.set('host', '$($BackendIp.Replace('.', '-')).sslip.io');
    const init = { method: request.method, headers, redirect: 'manual' };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = await request.arrayBuffer();
    }
    return fetch(target, init);
  }
};
"@
Set-Content -Path (Join-Path $WorkerDir 'index.js') -Value $WorkerJs -Encoding UTF8
Set-Content -Path (Join-Path $WorkerDir 'wrangler.toml') -Value "name = `"$WorkerProxyName`"`nmain = `"index.js`"`ncompatibility_date = `"2025-12-01`"`nworkers_dev = true`n" -Encoding UTF8
Push-Location $WorkerDir
$ErrorActionPreference = 'Continue'
$WorkerOut = wrangler deploy 2>&1 | Out-String
$ErrorActionPreference = 'Stop'
Pop-Location
$WorkerUrl = ''
if ($WorkerOut -match 'https://[a-zA-Z0-9._-]+\.workers\.dev') {
  $WorkerUrl = $Matches[0]
}
Write-Host "Cloudflare Worker HTTPS proxy: $WorkerUrl"

Write-Host "Writing runtime config & secrets into AWS SSM Parameter Store (/dukan-sathi/prod/*)..."
$Params = @{
  'PORT' = '3000'
  'NODE_ENV' = 'production'
  'AWS_REGION' = $Region
  'S3_BUCKET' = $BucketName
  'DATABASE_URL' = $DbUrl
  'JWT_SECRET' = $JwtSecret
  'JWT_EXPIRES_IN' = '15m'
  'REFRESH_TOKEN_DAYS' = '30'
  'CORS_ORIGINS' = "$PagesOrigin"
  'FIREBASE_PROJECT_ID' = 'dukaan-saathi-4df36'
  'GOOGLE_CLIENT_ID' = $GoogleWebClientId
  'RAZORPAY_KEY_ID' = $RazorpayKeyId
}

foreach ($kv in $Params.GetEnumerator()) {
  if ([string]::IsNullOrEmpty($kv.Value)) { continue }
  aws ssm put-parameter `
    --region $Region `
    --name "/dukan-sathi/prod/$($kv.Key)" `
    --type SecureString `
    --overwrite `
    --value $kv.Value | Out-Null
}

$InstanceId = aws ec2 describe-instances --region $Region --filters "Name=tag:Name,Values=dukan-sathi-prod-api" "Name=instance-state-name,Values=running" --query "Reservations[0].Instances[0].InstanceId" --output text
Write-Host "Waiting for EC2 ($InstanceId) SSM agent & Docker build..."
$ErrorActionPreference = 'Continue'
for ($i = 0; $i -lt 45; $i++) {
  $Ping = aws ssm describe-instance-information --region $Region --filters "Key=InstanceIds,Values=$InstanceId" --query "InstanceInformationList[0].PingStatus" --output text 2>$null
  if ($Ping -eq 'Online') { break }
  Start-Sleep -Seconds 10
}

for ($i = 0; $i -lt 45; $i++) {
  $CmdId = aws ssm send-command --region $Region --instance-ids $InstanceId --document-name "AWS-RunShellScript" --parameters 'commands=["test -f /opt/dukan-sathi/image_ready && echo READY || echo BUILDING"]' --query "Command.CommandId" --output text 2>$null
  if ($CmdId) {
    Start-Sleep -Seconds 5
    $Inv = aws ssm get-command-invocation --region $Region --command-id $CmdId --instance-id $InstanceId --output json 2>$null | ConvertFrom-Json
    if ($Inv -and $Inv.StandardOutputContent -match 'READY') { break }
  }
  Start-Sleep -Seconds 15
}
$ErrorActionPreference = 'Stop'

Write-Host "Starting NestJS API container & running Prisma migrations on EC2..."
$SsmParamsPath = Join-Path $env:TEMP "ds_ssm_start.json"
'{"commands":["/usr/local/bin/start-dukan-api.sh","sleep 12","curl -fsS http://127.0.0.1:3000/api/v1/health"]}' | Set-Content -Path $SsmParamsPath -Encoding Ascii
$StartCmdId = aws ssm send-command `
  --region $Region `
  --instance-ids $InstanceId `
  --document-name "AWS-RunShellScript" `
  --parameters "file://$SsmParamsPath" `
  --query "Command.CommandId" --output text

for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Seconds 10
  $Inv = aws ssm get-command-invocation --region $Region --command-id $StartCmdId --instance-id $InstanceId --output json 2>$null | ConvertFrom-Json
  if ($Inv.Status -in @('Success','Failed','TimedOut','Cancelled')) {
    Write-Host "EC2 start status: $($Inv.Status)"
    Write-Host $Inv.StandardOutputContent
    if ($Inv.Status -ne 'Success') {
      Write-Host $Inv.StandardErrorContent
      throw "Backend container startup failed on EC2"
    }
    break
  }
}

$EffectiveApiBase = if ($WorkerUrl) { "$WorkerUrl/api/v1" } else { "$SslipOrigin/api/v1" }
Write-Host "Building & deploying Admin Panel to Cloudflare Pages (API: $EffectiveApiBase)..."
Push-Location "$PSScriptRoot\..\admin-panel"
$env:VITE_API_BASE_URL = $EffectiveApiBase
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Admin panel build failed" }
$ErrorActionPreference = 'Continue'
wrangler pages project create $PagesProject --production-branch main --force 2>&1 | Out-Null
$ErrorActionPreference = 'Stop'
wrangler pages deploy dist --project-name $PagesProject --branch main
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Cloudflare Pages deploy failed" }
Pop-Location

Write-Host "=== DEPLOYMENT OUTPUT ==="
Write-Host "EC2 Public IP: $BackendIp"
Write-Host "Direct HTTPS URL (sslip.io): $SslipOrigin/api/v1/health"
Write-Host "Cloudflare Worker HTTPS URL: $EffectiveApiBase/health"
Write-Host "Admin Panel URL: $PagesOrigin"
Write-Host "RDS Endpoint: $RdsEndpoint"
Write-Host "S3 Bucket: $BucketName"
