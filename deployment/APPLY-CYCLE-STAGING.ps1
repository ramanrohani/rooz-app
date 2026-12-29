# Retain the legacy entry point, but never prompt for a token or run Wrangler.
# This older one-database 0004 plan cannot attest to the current independent witnesses.
# A general migration command could include unrelated pending migrations.
$ErrorActionPreference = 'Stop'
throw 'Live cycle migration is disabled. 0004 is outside the approved three-database backup policy; no change was made. See deployment/release/BACKUP.md.'
