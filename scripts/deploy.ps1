param(
  [string]$AppName = "acdp-sample-app",
  [string]$RepoUrl = "local-sample",
  [string]$Branch = "main",
  [int]$HostPort = 4000,
  [string]$ControlPlaneUrl = "http://localhost:3000",
  [switch]$SimulatePush
)

$ErrorActionPreference = "Stop"

Write-Host "=== ACDP PowerShell Deployment Helper ===" -ForegroundColor Cyan

if ($SimulatePush) {
  Write-Host "Simulating Git commit & push on local sample repo..." -ForegroundColor Yellow
  $body = @{ appName = $AppName; hostPort = $HostPort; autoDeploy = $true } | ConvertTo-Json
  $res = Invoke-RestMethod -Uri "$ControlPlaneUrl/api/git/simulate-push" -Method Post -ContentType "application/json" -Body $body
  Write-Host "Pushed version $($res.version) ($($res.commit.shortSha)). Triggered deployment $($res.deployment.id)." -ForegroundColor Green
} else {
  Write-Host "Triggering deployment for $AppName ($RepoUrl @ $Branch -> port $HostPort)..." -ForegroundColor Yellow
  $body = @{ appName = $AppName; repoUrl = $RepoUrl; branch = $Branch; hostPort = $HostPort } | ConvertTo-Json
  $res = Invoke-RestMethod -Uri "$ControlPlaneUrl/api/deploy" -Method Post -ContentType "application/json" -Body $body
  Write-Host "Triggered deployment $($res.deployment.id) in $($res.deployment.runtimeMode) mode." -ForegroundColor Green
}

Write-Host "Open dashboard: $ControlPlaneUrl" -ForegroundColor Cyan
