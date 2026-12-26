# Runs on the PC: builds the website, copies it to the server and starts it there. Also for every new version.
#   powershell -ExecutionPolicy Bypass -File send.ps1 -Address study-room-27.indiasouthcentral.cloudapp.azure.com
param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9.-]+$')][string]$Address, [string]$User = 'azureuser', [string]$Key = "$HOME\.ssh\bakshi_college")
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Key)) { throw "The key $Key is missing." }
Push-Location (Join-Path $PSScriptRoot '..')
try {
  npm run -s pack
  if ($LASTEXITCODE) { throw 'The website could not be built.' }
  scp -i $Key .next/bakshi-college.tar.gz "${User}@${Address}:bakshi-college.tar.gz"
  if ($LASTEXITCODE) { throw 'The server could not be reached.' }
  ssh -t -i $Key "${User}@${Address}" "rm -rf bakshi-new && mkdir bakshi-new && tar -xzf bakshi-college.tar.gz -C bakshi-new && sudo bash bakshi-new/setup.sh $Address; result=`$?; rm -rf bakshi-new bakshi-college.tar.gz; exit `$result"
  if ($LASTEXITCODE) { throw 'The website was not started. The lines above say why.' }
} finally { Pop-Location }
