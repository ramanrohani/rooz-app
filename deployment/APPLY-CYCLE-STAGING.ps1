$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$config = Join-Path $PSScriptRoot 'wrangler.staging.json'
$expectedDb = '025e94e3-8371-4dd3-8d61-b5f32070f355'
$settings = Get-Content $config -Raw | ConvertFrom-Json
if ($settings.name -cne 'rooz-staging' -or $settings.vars.APP_ENV -cne 'staging' -or $settings.vars.APP_ORIGIN -cne 'https://therealraman.shop' -or
    $settings.d1_databases.Count -ne 1 -or $settings.d1_databases[0].database_name -cne 'rooz-staging' -or $settings.d1_databases[0].database_id -cne $expectedDb) {
  throw 'Local configuration is not the approved staging Worker and D1.'
}
$token = Read-Host 'Staging Cloudflare API token' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($token)
try { $env:CLOUDFLARE_API_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
try {
  $account = Read-Host 'Cloudflare Account ID'
  if ($account -notmatch '^[a-fA-F0-9]{32}$') { throw 'Invalid account ID' }
  $env:CLOUDFLARE_ACCOUNT_ID = $account
  $headers = @{ Authorization = "Bearer $env:CLOUDFLARE_API_TOKEN" }
  $base = "https://api.cloudflare.com/client/v4/accounts/$account"
  $worker = Invoke-RestMethod -Uri "$base/workers/scripts/rooz-staging/settings" -Headers $headers
  $binding = @($worker.result.bindings | Where-Object { $_.name -ceq 'DB' -and $_.type -ceq 'd1' })
  if ($binding.Count -ne 1 -or $binding[0].id -cne $expectedDb) { throw 'Remote Worker is not bound to the approved staging D1.' }
  $database = Invoke-RestMethod -Uri "$base/d1/database/$expectedDb" -Headers $headers
  if (-not $database.success -or $database.result.name -cne 'rooz-staging') { throw 'Remote D1 identity mismatch.' }
  $appliedRaw = & npx wrangler d1 execute rooz-staging --remote --config $config --command 'SELECT name FROM d1_migrations ORDER BY id' --json
  if ($LASTEXITCODE -ne 0) { throw 'Could not read staging migration history.' }
  $applied = @((($appliedRaw | Out-String | ConvertFrom-Json)[0].results) | ForEach-Object { $_.name })
  foreach ($required in @('0001_multiuser.sql','0002_signup_wizard.sql','0003_telegram_drafts.sql')) {
    if ($applied -cnotcontains $required) { throw "Prior migration $required is not recorded. Stopped before changes." }
  }
  if ($applied -ccontains '0004_period_cycles.sql') { Write-Host 'Cycle migration already applied. No changes.'; exit 0 }
  Write-Host "Verified remote D1: rooz-staging ($expectedDb). Only 0004_period_cycles.sql is expected."
  $pending = & npx wrangler d1 migrations list rooz-staging --remote --config $config
  if ($LASTEXITCODE -ne 0) { throw 'Could not inspect pending migrations.' }
  $names = @($pending | Select-String -Pattern '000[0-9]_.*\.sql' -AllMatches | ForEach-Object { $_.Matches.Value })
  if ($names.Count -ne 1 -or $names[0] -cne '0004_period_cycles.sql') { throw 'Unexpected pending migrations. Nothing changed.' }
  & npx wrangler d1 migrations apply rooz-staging --remote --config $config
  if ($LASTEXITCODE -ne 0) { throw 'Staging migration failed.' }
  Write-Host 'Cycle migration applied to the approved staging D1 only.'
} finally {
  Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:CLOUDFLARE_ACCOUNT_ID -ErrorAction SilentlyContinue
}
