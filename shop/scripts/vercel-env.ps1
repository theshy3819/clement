# Vercel 운영 환경변수 넣기: 값을 Vercel CLI 로 바로 보낸다 (파일·클립보드에 남기지 않는다)
# 사용법 (shop 폴더에서):  powershell -ExecutionPolicy Bypass -File scripts/vercel-env.ps1
# 먼저 이 폴더 전용 로그인이 되어 있어야 한다: npx vercel login --global-config .vercel-auth
# APP_SECRET 은 한 번 정하면 바꾸지 않는다 (바꾸면 관리자 화면에 저장한 결제 키를 다시 넣어야 한다).
$ErrorActionPreference = "Stop"
$ref = "bqscwhyfkjfokzbsfapo"
$poolerHost = "aws-0-ap-northeast-2.pooler.supabase.com"

function Read-Secret([string]$prompt) {
  $s = Read-Host $prompt -AsSecureString
  [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}
function New-RandomHex([int]$bytes) {
  $b = New-Object byte[] $bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { $_.ToString("x2") })
}

$enc = [Uri]::EscapeDataString((Read-Secret "Supabase DB 비밀번호"))
$serviceKey = Read-Secret "Supabase service_role 키 (Project Settings > API Keys)"

$lines = @(
  # 앱은 transaction 풀러(6543)로 접속한다
  "DATABASE_URL=postgres://postgres.${ref}:${enc}@${poolerHost}:6543/postgres",
  "SUPABASE_URL=https://${ref}.supabase.co",
  "SUPABASE_SERVICE_ROLE_KEY=$serviceKey",
  "STORAGE_BUCKET=products",
  "APP_SECRET=$(New-RandomHex 32)",
  "CRON_SECRET=$(New-RandomHex 24)",
  "SETUP_TOKEN=$(New-RandomHex 16)"
)
Push-Location (Split-Path $PSScriptRoot -Parent)
# vercel 은 안내 문구를 stderr 로 쓴다. Windows PowerShell 이 그걸 오류로 보고 멈추지 않게, 성공 여부는 종료 코드로만 본다
$ErrorActionPreference = "Continue"
try {
  foreach ($line in $lines) {
    $name, $value = $line -split "=", 2
    # --force: 이미 있으면 덮어쓴다
    $value | npx -y vercel env add $name --environment production --force --global-config .vercel-auth *> $null
    if ($LASTEXITCODE) { throw "$name 넣기 실패" }
    Write-Host "  · $name"
  }
} finally { Pop-Location }
Write-Host "`n✓ 환경변수 7개를 Vercel 에 넣었습니다." -ForegroundColor Green
Write-Host "  (SITE_URL 은 도메인을 정한 뒤 따로 넣습니다)"
