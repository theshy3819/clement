# Vercel 환경변수 한 번에 만들기: 실행하면 전체 내용을 클립보드에 복사한다 (파일로 남기지 않는다)
# 사용법 (shop 폴더에서):  powershell -ExecutionPolicy Bypass -File scripts/vercel-env.ps1
# Vercel 프로젝트 가져오기 화면의 Environment Variables 칸에 Ctrl+V 하면 줄마다 나뉘어 들어간다.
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
Set-Clipboard -Value ($lines -join "`n")
Write-Host "`n✓ 환경변수 7개를 클립보드에 복사했습니다. Vercel 화면에 붙여 넣으세요." -ForegroundColor Green
Write-Host "  (SITE_URL 은 도메인을 정한 뒤 따로 넣습니다)"
