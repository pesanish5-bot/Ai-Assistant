# Start a separate experimental HUD; the daily Bakshi processes and data are untouched.
param([switch]$PromptKeys)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (!(Test-Path -LiteralPath (Join-Path $root '.next\BUILD_ID'))) {
    throw 'Build this isolated worktree before launching: npm run build'
}
if (Get-NetTCPConnection -LocalPort 3011 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Port 3011 is already in use. Close only the previous Fish preview before retrying.'
}
$env:BAKSHI_FISH_DUPLEX = 'on'
$env:BAKSHI_DATA_DIR = Join-Path $root '.bakshi\fish-preview'
$env:BAKSHI_VAULT_DIR = Join-Path $env:BAKSHI_DATA_DIR 'vault'
$env:BAKSHI_ENABLE_SCREEN_SHARE = '0'
$env:BAKSHI_ENABLE_WINDOW_READ = '0'
$env:BAKSHI_ENABLE_UI_ACTIONS = '0'
$env:BAKSHI_ENABLE_CLIPBOARD_READ = '0'
$env:BAKSHI_ENABLE_PATCH_TOOLS = '0'
$env:BAKSHI_PC_PLANS = 'off'
if ($PromptKeys) {
    # Keys are entered in this private terminal, not in commands or chat. They live only
    # in this process and the preview server's environment for the session.
    $fishSecret = Read-Host 'Paste Fish API key (input hidden)' -AsSecureString
    $brainSecret = Read-Host 'Paste existing Gemini API key (input hidden)' -AsSecureString
    $env:FISH_API_KEY = [System.Net.NetworkCredential]::new('', $fishSecret).Password
    $env:GEMINI_API_KEY = [System.Net.NetworkCredential]::new('', $brainSecret).Password
    $env:BAKSHI_LLM_PROVIDER = 'gemini'
    if (!$env:FISH_API_KEY -or !$env:GEMINI_API_KEY) { throw 'Both keys are required for this prompt mode.' }
}
Write-Host 'Fish preview: http://localhost:3011 (isolated data). Stop with Ctrl+C.'
Write-Host 'Configure Fish and the brain privately in this worktree .env.local first. Use non-sensitive test phrases.'
Push-Location -LiteralPath $root
try {
    & node (Join-Path $root 'node_modules\next\dist\bin\next') start --hostname localhost --port 3011
} finally {
    Pop-Location
    if ($PromptKeys) { Remove-Item Env:FISH_API_KEY, Env:GEMINI_API_KEY -ErrorAction SilentlyContinue }
}
