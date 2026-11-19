@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0DEPLOY-STAGING.ps1"
pause
