param(
  [string]$Region = 'ap-southeast-2',
  [string]$StackName = 'dukan-sathi-prod',
  [string]$PagesProject = 'dukan-sathi-admin',
  [string]$GoogleWebClientId = '',
  [string]$RazorpayKeyId = ''
)

$ErrorActionPreference = 'Stop'

# Discover existing default VPC & public subnet in ap-southeast-2
$VpcId = aws ec2 describe-vpcs --region $Region --filters "Name=isDefault,Values=true" --query "Vpcs[0].VpcId" --output text
$SubnetId = aws ec2 describe-subnets --region $Region --filters "Name=vpc-id,Values=$VpcId" "Name=availability-zone,Values=${Region}a" --query "Subnets[0].SubnetId" --output text

if (-not $VpcId -or $VpcId -eq 'None' -or -not $SubnetId -or $SubnetId -eq 'None') {
  throw "Could not find default VPC/public subnet in $Region"
}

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

$OutputsJson = aws cloudformation describe-stacks --region $Region --stack-name $StackName --query "Stacks[0].Outputs" --output json | ConvertFrom-Json
$Out = @{}
foreach ($item in $OutputsJson) { $Out[$item.OutputKey] = $item.OutputValue }

$BackendIp = $Out['BackendPublicIp']
$RdsEndpoint = $Out['RdsEndpoint']
$BucketName = $Out['MediaBucketName']
$ApiOrigin = "https://$($BackendIp.Replace('.', '-')).nip.io"
$PagesOrigin = "https://$PagesProject.pages.dev"
$DbUrl = "postgresql://dukanadmin:$DbPass@${RdsEndpoint}:5432/dukan_sathi?schema=public&sslmode=require"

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

Write-Host "Starting NestJS API container on EC2 via SSM..."
$InstanceId = aws ec2 describe-instances --region $Region --filters "Name=tag:Name,Values=dukan-sathi-prod-api" "Name=instance-state-name,Values=running" --query "Reservations[0].Instances[0].InstanceId" --output text
aws ssm send-command `
  --region $Region `
  --instance-ids $InstanceId `
  --document-name "AWS-RunShellScript" `
  --parameters 'commands=["/usr/local/bin/start-dukan-api.sh"]' | Out-Null

Write-Host "Building & deploying Admin Panel to Cloudflare Pages..."
Push-Location "$PSScriptRoot\..\admin-panel"
$env:VITE_API_BASE_URL = "$ApiOrigin/api/v1"
npm run build
wrangler pages project create $PagesProject --production-branch main 2>$null
wrangler pages deploy dist --project-name $PagesProject --branch main
Pop-Location

Write-Host "Deployment triggered! Backend URL: $ApiOrigin | Admin Panel: $PagesOrigin"
