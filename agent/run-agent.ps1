#Requires -Version 5.1
<#
.SYNOPSIS
  WATCHTOWER CCTV agent runner for Windows (HP laptop / Core 2 Duo friendly).

.DESCRIPTION
  - Starts the Node agent from this folder
  - Writes logs under .\logs\
  - Restarts automatically after an unexpected exit (unless -Once)
  - Optional: -Diagnose, -InstallTask, -UninstallTask

.EXAMPLE
  .\run-agent.ps1
  .\run-agent.ps1 -Once
  .\run-agent.ps1 -Diagnose
  .\run-agent.ps1 -InstallTask
#>

[CmdletBinding()]
param(
  [switch]$Once,           # Run once; do not restart after exit
  [switch]$Diagnose,       # Run diagnose.js instead of the agent loop
  [switch]$InstallTask,    # Register a Task Scheduler job to start at boot
  [switch]$UninstallTask,  # Remove the Task Scheduler job
  [int]$RestartDelaySec = 10,
  [string]$TaskName = 'WATCHTOWER CCTV Agent'
)

$ErrorActionPreference = 'Stop'
$AgentRoot = $PSScriptRoot
Set-Location -LiteralPath $AgentRoot

function Write-LogLine {
  param([string]$Message, [string]$Level = 'INFO')
  $ts = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
  $line = "[$ts] [$Level] $Message"
  Write-Host $line
}

function Ensure-LogsDir {
  $dir = Join-Path $AgentRoot 'logs'
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir | Out-Null
  }
  return $dir
}

function Test-Node {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) {
    Write-LogLine 'Node.js is not on PATH. Install Node.js 20 LTS (64-bit) and reopen this window.' 'ERROR'
    exit 1
  }
  $ver = (& node -v 2>$null)
  Write-LogLine "Node $ver at $($node.Source)"
}

function Test-EnvFile {
  $envPath = Join-Path $AgentRoot '.env'
  if (-not (Test-Path -LiteralPath $envPath)) {
    Write-LogLine 'agent\.env is missing. Copy .env.example to .env and set WATCHTOWER_API_URL, AGENT_TOKEN, and V380 credentials.' 'ERROR'
    exit 1
  }
}

function Invoke-Diagnose {
  Test-Node
  Test-EnvFile
  Write-LogLine 'Running diagnose…'
  & node diagnose.js
  exit $LASTEXITCODE
}

function Start-AgentLoop {
  Test-Node
  Test-EnvFile

  $logs = Ensure-LogsDir
  $logFile = Join-Path $logs 'agent.log'

  Write-LogLine "Agent root: $AgentRoot"
  Write-LogLine "Log file:   $logFile"
  if ($Once) {
    Write-LogLine 'Mode: once (no auto-restart)'
  } else {
    Write-LogLine "Mode: supervised (restart after $RestartDelaySec s on exit)"
  }

  do {
    $stamp = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    $banner = "`r`n===== agent start $stamp =====`r`n"
    Add-Content -LiteralPath $logFile -Value $banner -Encoding UTF8
    Write-LogLine 'Starting node index.js…'

    # cmd.exe redirection works reliably on Windows PowerShell 5.1 and keeps both streams in one file.
    $cmd = "node index.js >> `"$logFile`" 2>&1"
    $p = Start-Process -FilePath 'cmd.exe' `
      -ArgumentList '/c', $cmd `
      -WorkingDirectory $AgentRoot `
      -NoNewWindow `
      -PassThru `
      -Wait

    $code = $p.ExitCode
    if ($null -eq $code) { $code = 0 }

    $exitBanner = "===== agent exit code $code at $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ====="
    Add-Content -LiteralPath $logFile -Value $exitBanner -Encoding UTF8
    Write-LogLine "Agent process exited with code $code" $(if ($code -eq 0) { 'INFO' } else { 'WARN' })

    if ($Once) { exit $code }
    Write-LogLine "Restarting in $RestartDelaySec seconds (Ctrl+C to stop)…"
    Start-Sleep -Seconds $RestartDelaySec
  } while ($true)
}

function Install-AgentTask {
  Test-Node
  $scriptPath = Join-Path $AgentRoot 'run-agent.ps1'
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$scriptPath`"" `
    -WorkingDirectory $AgentRoot
  $trigger = New-ScheduledTaskTrigger -AtStartup
  # Delay so Wi-Fi is up (Task Scheduler XML delay)
  $trigger.Delay = 'PT30S'
  $settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero)
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
  Write-LogLine "Scheduled task '$TaskName' registered (At startup + 30s delay)."
  Write-LogLine "Start it now:  Start-ScheduledTask -TaskName '$TaskName'"
  Write-LogLine "View logs:     Get-Content '$(Join-Path $AgentRoot 'logs\agent.log')' -Tail 50 -Wait"
}

function Uninstall-AgentTask {
  $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($existing) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-LogLine "Scheduled task '$TaskName' removed."
  } else {
    Write-LogLine "No scheduled task named '$TaskName' found."
  }
}

# --- entry ---
if ($Diagnose) { Invoke-Diagnose }
if ($UninstallTask) { Uninstall-AgentTask; exit 0 }
if ($InstallTask) { Install-AgentTask; exit 0 }

try {
  Start-AgentLoop
} catch {
  Write-LogLine $_.Exception.Message 'ERROR'
  exit 1
}
