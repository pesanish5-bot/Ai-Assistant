# Runs on the PC: opens the private link for the owner's account in your browser, without showing it.
#   powershell -ExecutionPolicy Bypass -File server/owner.ps1 -Address study-room-27.indiasouthcentral.cloudapp.azure.com
param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9.-]+$')][string]$Address, [string]$User = 'azureuser', [string]$Key = "$HOME\.ssh\bakshi_college")
$ErrorActionPreference = 'Stop'
$code = ssh -i $Key "${User}@${Address}" "sudo sed -n 's/^OWNER_CODE=//p' /etc/bakshi-college.env"
if ($LASTEXITCODE -or $code -notmatch '^[A-Za-z0-9_=-]{20,}$') { throw 'The link could not be read from the server.' }
Start-Process "https://$Address/join#$code"
Write-Host 'Your browser opens the page. Choose a name and a password there.'
