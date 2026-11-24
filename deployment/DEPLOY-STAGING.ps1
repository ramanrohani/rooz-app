$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
 $confirm = Read-Host 'Type STAGING to deploy rooz-staging using the current local build'
 if ($confirm -cne 'STAGING') { throw 'Cancelled' }
 node deployment/deploy-staging.mjs
 if ($LASTEXITCODE -ne 0) { throw 'Staging deploy failed' }
 $health = Invoke-RestMethod -Uri 'https://therealraman.shop/health'
 if ($health.status -ne 'ok' -or $health.environment -ne 'staging') { throw 'Remote health check failed' }
 Write-Host 'Staging health passed.'
} finally {
 Pop-Location
}
