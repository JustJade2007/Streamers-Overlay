param(
    [string]$LauncherDir = "",
    [string]$KeyPath = ""
)

$ErrorActionPreference = "Stop"

function Invoke-Checked {
    param([scriptblock]$Command)
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "Command exited with code $LASTEXITCODE."
    }
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

if ([string]::IsNullOrWhiteSpace($LauncherDir)) {
    if (-not [string]::IsNullOrWhiteSpace($env:JADE_LAUNCHER_DIR)) {
        $LauncherDir = $env:JADE_LAUNCHER_DIR
    } else {
        $LauncherDir = Join-Path (Split-Path -Parent $RepoRoot) "Jade's Launcher"
    }
}

if ([string]::IsNullOrWhiteSpace($KeyPath)) {
    if (-not [string]::IsNullOrWhiteSpace($env:JADE_SIGNING_KEY_PATH)) {
        $KeyPath = $env:JADE_SIGNING_KEY_PATH
    } else {
        $KeyPath = Join-Path $LauncherDir ".keys\ed25519.priv"
    }
}

$PkgPath = Join-Path $RepoRoot "package.json"
$Pkg = Get-Content $PkgPath -Raw | ConvertFrom-Json
$Version = [string]$Pkg.version

$ExePath = Join-Path $RepoRoot "dist\StreamChatOverlay.exe"
$ProjectConfig = Join-Path $RepoRoot "jade-project.json"
$JadeAdmin = Join-Path $LauncherDir "dist\JadeAdmin.exe"
$JadeUpdater = Join-Path $LauncherDir "dist\JadeUpdater.exe"
$StandaloneOut = Join-Path $RepoRoot "dist\standalone"

if (-not (Test-Path $ExePath)) {
    throw "Executable not found at '$ExePath'. Run 'npm run build' first."
}
if (-not (Test-Path $ProjectConfig)) {
    throw "Project config not found at '$ProjectConfig'."
}
if (-not (Test-Path $JadeAdmin)) {
    throw "JadeAdmin.exe not found at '$JadeAdmin'. Pass -LauncherDir <path> or set JADE_LAUNCHER_DIR."
}
if (-not (Test-Path $JadeUpdater)) {
    throw "JadeUpdater.exe not found at '$JadeUpdater'. Pass -LauncherDir <path> or set JADE_LAUNCHER_DIR."
}
if (-not (Test-Path $KeyPath)) {
    throw "Signing private key not found at '$KeyPath'. Pass -KeyPath <path> or set JADE_SIGNING_KEY_PATH."
}

Write-Host "==> Signing release manifest for v$Version..."
Invoke-Checked {
    & $JadeAdmin release sign `
        --exe $ExePath `
        --project-config $ProjectConfig `
        --version $Version `
        --key $KeyPath `
        --out (Join-Path $RepoRoot "dist")
}

Write-Host "==> Verifying signed release manifest..."
Invoke-Checked {
    & $JadeAdmin release verify `
        --manifest (Join-Path $RepoRoot "dist\jade-release.json") `
        --exe $ExePath
}

Write-Host "==> Wrapping standalone auto-updating bundle in dist\standalone..."
Invoke-Checked {
    & $JadeAdmin wrap `
        --exe $ExePath `
        --project-config $ProjectConfig `
        --version $Version `
        --key $KeyPath `
        --updater $JadeUpdater `
        --website "https://github.com/JustJade2007/Streamers-Overlay" `
        --auto-update true `
        --out $StandaloneOut
}

Write-Host "==> Verifying wrapped standalone bundle..."
Invoke-Checked {
    & $JadeAdmin release verify `
        --manifest (Join-Path $StandaloneOut "jade-release.json") `
        --exe (Join-Path $StandaloneOut "StreamChatOverlay.exe") `
        --dir $StandaloneOut
}
Invoke-Checked {
    & (Join-Path $StandaloneOut "JadeUpdater.exe") --verify --silent --manifest $StandaloneOut
}

Write-Host ""
Write-Host "Signed release and standalone bundle ready:"
Write-Host "  - $ExePath"
Write-Host "  - $(Join-Path $RepoRoot 'dist\jade-release.json') (+ .sig)"
Write-Host "  - $StandaloneOut"
