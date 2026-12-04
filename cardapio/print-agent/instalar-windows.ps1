param([string]$Config = (Join-Path $env:LOCALAPPDATA 'CremeMel\PrintAgent\agent.json'))
$ErrorActionPreference = 'Stop'
$directory = Split-Path -Parent $Config
[IO.Directory]::CreateDirectory($directory) | Out-Null
if (-not (Test-Path -LiteralPath $Config)) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'agent.example.json') -Destination $Config
  Write-Host "Configuracao inicial em $Config. O modo inicial e simulador."
}
& (Join-Path $PSScriptRoot 'credential.ps1') -Directory $directory
$node = (Get-Command node.exe).Source
$entry = Join-Path $PSScriptRoot 'agent.ts'
$account = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute $node -Argument ('"{0}" --config "{1}"' -f $entry,$Config) -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'CremeMelPrintAgent' -Action $action -Trigger $trigger -User $account -RunLevel Limited -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName 'CremeMelPrintAgent'
Write-Host 'Agente registrado para esta conta. Consulte o painel de impressao para verificar o heartbeat.'

