param([switch]$Read, [string]$Directory = (Join-Path $env:LOCALAPPDATA 'CremeMel\PrintAgent'))
$ErrorActionPreference = 'Stop'
$path = Join-Path $Directory 'agent.dpapi'
if ($Read) {
  $secret = (Get-Content -LiteralPath $path -Raw) | ConvertTo-SecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try { [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secret.Dispose() }
} else {
  [IO.Directory]::CreateDirectory($Directory) | Out-Null
  $secret = Read-Host 'Credencial emitida em Administracao > Impressao' -AsSecureString
  try { $secret | ConvertFrom-SecureString | Set-Content -LiteralPath $path -Encoding ascii }
  finally { $secret.Dispose() }
  Write-Host 'Credencial protegida para esta conta do Windows.'
}

