param([string]$ReleaseRoot)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (-not $ReleaseRoot) { $ReleaseRoot = Split-Path -Parent $repo }
$releaseRoot = [IO.Path]::GetFullPath($ReleaseRoot)
Push-Location -LiteralPath $repo
try {
    $meta = cargo metadata --locked --offline --no-deps --format-version 1 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'cargo metadata failed' }
    $version = ($meta.packages | Where-Object name -eq 'tela').version
    cargo build -p tela --bins --release --features tauri/custom-protocol --locked --offline
    if ($LASTEXITCODE -ne 0) { throw 'Cargo release build failed' }

    $target = Join-Path $meta.target_directory 'release'
    $appBinary = Join-Path $target 'anvil-space.exe'
    $mcpBinary = Join-Path $target 'anvil-space-mcp.exe'
    $appHash = (Get-FileHash -LiteralPath $appBinary).Hash
    $mcpHash = (Get-FileHash -LiteralPath $mcpBinary).Hash
    $stable = Join-Path $releaseRoot 'Anvil Space MCP'
    $versionFolder = Join-Path $releaseRoot "Anvil Space $version"

    function Same-Binary([string]$Path, [string]$Hash) {
        (Test-Path -LiteralPath $Path -PathType Leaf) -and (Get-FileHash -LiteralPath $Path).Hash -eq $Hash
    }
    if ((Test-Path -LiteralPath $versionFolder) -and
        (-not (Same-Binary (Join-Path $versionFolder 'Anvil Space.exe') $appHash) -or
         -not (Same-Binary (Join-Path $versionFolder 'anvil-space-mcp.exe') $mcpHash))) {
        $versionFolder += " ($($appHash.Substring(0, 8))-$($mcpHash.Substring(0, 8)))"
    }

    function Publish-Binary([string]$Source, [string]$Path, [string]$Hash) {
        if (Same-Binary $Path $Hash) { return }
        $temp = "$Path.$([Guid]::NewGuid().ToString('N')).tmp"
        try {
            Copy-Item -LiteralPath $Source -Destination $temp
            [IO.File]::Move($temp, $Path)
        } finally {
            if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
        }
    }

    $mcpFolder = Join-Path (Join-Path $stable 'versions') $mcpHash
    [IO.Directory]::CreateDirectory($mcpFolder) | Out-Null
    [IO.Directory]::CreateDirectory($versionFolder) | Out-Null
    Publish-Binary $appBinary (Join-Path $versionFolder 'Anvil Space.exe') $appHash
    Publish-Binary $mcpBinary (Join-Path $versionFolder 'anvil-space-mcp.exe') $mcpHash
    Publish-Binary $mcpBinary (Join-Path $mcpFolder 'anvil-space-mcp.exe') $mcpHash
    $launcher = Join-Path $stable 'anvil-space-mcp.exe'
    if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) {
        $tempLauncher = Join-Path $stable "launcher-$([Guid]::NewGuid().ToString('N')).exe"
        try {
            rustc --edition 2021 -O -o $tempLauncher (Join-Path $PSScriptRoot 'mcp-launcher.rs')
            if ($LASTEXITCODE -ne 0) { throw 'MCP launcher build failed' }
            [IO.File]::Move($tempLauncher, $launcher)
        } finally {
            if (Test-Path -LiteralPath $tempLauncher) { Remove-Item -LiteralPath $tempLauncher }
        }
    }

    $pointer = Join-Path $stable 'current.txt'
    $tempPointer = "$pointer.$([Guid]::NewGuid().ToString('N')).tmp"
    try {
        [IO.File]::WriteAllText($tempPointer, "$mcpHash" + [Environment]::NewLine)
        if (Test-Path -LiteralPath $pointer) { [IO.File]::Replace($tempPointer, $pointer, [NullString]::Value) }
        else { [IO.File]::Move($tempPointer, $pointer) }
    } finally {
        if (Test-Path -LiteralPath $tempPointer) { Remove-Item -LiteralPath $tempPointer }
    }
    Write-Output "Desktop $versionFolder"
    Write-Output "MCP $launcher"
} finally {
    Pop-Location
}
