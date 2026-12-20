# 운영 DB(Supabase clement, 서울) 첫 준비: 테이블 만들기 → 기본값 → 클레망 분류 → 관리자 계정
# 사용법 (shop 폴더에서):  powershell -ExecutionPolicy Bypass -File scripts/setup-prod-db.ps1
# 비밀번호는 화면에 보이지 않게 묻고, 파일에 저장하지 않는다. 여러 번 실행해도 결과가 같다.
$ErrorActionPreference = "Stop"
$ref = "bqscwhyfkjfokzbsfapo"
$poolerHost = "aws-0-ap-northeast-2.pooler.supabase.com"

function Read-Secret([string]$prompt) {
  $s = Read-Host $prompt -AsSecureString
  [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}

$dbPw = Read-Secret "Supabase DB 비밀번호"
$enc = [Uri]::EscapeDataString($dbPw)
# 마이그레이션·시드는 session 풀러(5432)로 한다
$env:DATABASE_URL = "postgres://postgres.${ref}:${enc}@${poolerHost}:5432/postgres"

$env:ADMIN_EMAIL = Read-Host "관리자 로그인 이메일"
$env:ADMIN_PASSWORD = Read-Secret "관리자 비밀번호 (10자 이상)"
$env:ADMIN_NAME = "대표"

Push-Location (Split-Path $PSScriptRoot -Parent)
try {
  npx tsx scripts/migrate.ts
  if ($LASTEXITCODE) { throw "마이그레이션 실패" }
  npx tsx scripts/seed-defaults.ts
  if ($LASTEXITCODE) { throw "기본값 넣기 실패" }
  npx tsx scripts/seed-clement.ts
  if ($LASTEXITCODE) { throw "분류 넣기 실패" }
  npx tsx scripts/create-admin.ts
  if ($LASTEXITCODE) { throw "관리자 계정 만들기 실패" }
  Write-Host "`n✓ 운영 DB 준비 끝" -ForegroundColor Green
} finally {
  Pop-Location
  Remove-Item Env:DATABASE_URL, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
}
