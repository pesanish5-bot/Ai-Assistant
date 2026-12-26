# Runs on the PC: puts another Gemini key on the server. The key is typed in this window only.
#   powershell -ExecutionPolicy Bypass -File server/key.ps1 -Address study-room-27.indiasouthcentral.cloudapp.azure.com
param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9.-]+$')][string]$Address, [string]$User = 'azureuser', [string]$Key = "$HOME\.ssh\bakshi_college")
$ErrorActionPreference = 'Stop'
scp -q -i $Key (Join-Path $PSScriptRoot 'key.sh') "${User}@${Address}:key.sh"
if ($LASTEXITCODE) { throw 'The server could not be reached.' }
ssh -t -i $Key "${User}@${Address}" "sudo bash key.sh; result=`$?; rm -f key.sh; exit `$result"
if ($LASTEXITCODE) { throw 'The key was not changed.' }
