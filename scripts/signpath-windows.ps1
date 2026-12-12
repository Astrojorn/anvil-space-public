param(
    [Parameter(Mandatory)][ValidateSet('Prepare', 'Package', 'Finalize')][string]$Phase,
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$state = Join-Path $repo 'target/signpath'
$release = Join-Path $repo 'target/release'
$nsis = Join-Path $release 'nsis/x64'
$appFiles = @('Anvil Space.exe', 'anvil-space-mcp.exe')
$installerName = "Anvil-Space-$Version-Windows-x64-setup.exe"

function Assert-SignedFile([string]$Path) {
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.Status -ne 'Valid' -or
        $signature.SignerCertificate.Thumbprint -ne $env:SIGNPATH_CERT_THUMBPRINT -or
        !$signature.TimeStamperCertificate) {
        throw "Unexpected Authenticode signature or timestamp for $Path"
    }
    $metadata = (Get-Item -LiteralPath $Path).VersionInfo
    if ($metadata.ProductName -ne 'Anvil Space' -or $metadata.ProductVersion -notin @($Version, "$Version.0")) {
        throw "Unexpected PE product metadata for $Path"
    }
}

function Expand-AppExecutables([string]$Installer, [string]$Destination) {
    $sevenZip = Join-Path $env:ProgramFiles '7-Zip/7z.exe'
    & $sevenZip e -y "-o$Destination" $Installer @appFiles | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not extract the embedded executables.' }
    foreach ($name in $appFiles) {
        if (!(Test-Path -LiteralPath (Join-Path $Destination $name) -PathType Leaf)) {
            throw "Missing embedded executable: $name"
        }
    }
}

Push-Location -LiteralPath $repo
try {
    if ($Phase -eq 'Prepare') {
        if (Test-Path -LiteralPath $state) { throw 'Use a clean signing workspace.' }
        if (!$env:ANVIL_UPDATER_PUBLIC_KEY -or $env:DISTRIBUTION_REPOSITORY -notmatch '^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$') {
            throw 'Configure the updater public key and distribution repository.'
        }
        $payload = New-Item -ItemType Directory -Path "$state/unsigned-app"
        $config = @{
            bundle = @{ createUpdaterArtifacts = $false }
            plugins = @{ updater = @{
                endpoints = @("https://github.com/$env:DISTRIBUTION_REPOSITORY/releases/latest/download/latest.json")
                pubkey = $env:ANVIL_UPDATER_PUBLIC_KEY.Trim()
                requireSignedVersion = $true
                windows = @{ installMode = 'passive' }
            } }
        }
        $config | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath "$state/tauri.json" -Encoding utf8NoBOM
        cargo tauri build --bundles nsis --config "$state/tauri.json" --ci -- --locked
        if ($LASTEXITCODE -ne 0) { throw 'Tauri build failed.' }
        # Tauri restores its source executable after bundling. Extract the exact
        # NSIS-patched application and MCP bytes from its first installer.
        $firstInstaller = Join-Path $release "bundle/nsis/Anvil Space_${Version}_x64-setup.exe"
        Expand-AppExecutables $firstInstaller $payload.FullName
    } elseif ($Phase -eq 'Package') {
        foreach ($name in $appFiles) {
            $signed = "$state/signed-app/$name"
            Assert-SignedFile $signed
            Copy-Item -LiteralPath $signed -Destination "$release/$name" -Force
        }
        # Tauri patched the main executable before the first NSIS build. Reuse the
        # generated template so the signed application bytes are never patched again.
        $makensis = Join-Path $env:LOCALAPPDATA 'tauri/NSIS/makensis.exe'
        if (!(Test-Path -LiteralPath $makensis -PathType Leaf)) { throw 'Tauri NSIS tools are missing.' }
        Push-Location -LiteralPath $nsis
        try {
            & $makensis -INPUTCHARSET UTF8 -OUTPUTCHARSET UTF8 -V2 installer.nsi
            if ($LASTEXITCODE -ne 0) { throw 'NSIS repackaging failed.' }
        } finally {
            Pop-Location
        }
        $payload = New-Item -ItemType Directory -Path "$state/unsigned-installer"
        Copy-Item -LiteralPath "$nsis/nsis-output.exe" -Destination (Join-Path $payload.FullName $installerName)
    } else {
        $installer = "$state/signed-installer/$installerName"
        Assert-SignedFile $installer
        $extract = New-Item -ItemType Directory -Path "$state/extracted"
        Expand-AppExecutables $installer $extract.FullName
        foreach ($name in $appFiles) {
            $embedded = Join-Path $extract.FullName $name
            Assert-SignedFile $embedded
            if ((Get-FileHash -LiteralPath $embedded).Hash -ne (Get-FileHash -LiteralPath "$state/signed-app/$name").Hash) {
                throw "Embedded executable differs from the reviewed signed bytes: $name"
            }
        }

        if (!$env:TAURI_SIGNING_PRIVATE_KEY) { throw 'Configure the updater signing key.' }
        $output = New-Item -ItemType Directory -Path "$state/verified"
        $artifact = Join-Path $output.FullName $installerName
        Copy-Item -LiteralPath $installer -Destination $artifact
        cargo tauri signer sign --app-version $Version $artifact
        if ($LASTEXITCODE -ne 0) { throw 'Updater signing failed.' }
        $signature = (Get-Content -LiteralPath "$artifact.sig" -Raw).Trim()
        if (!$signature) { throw 'Updater signature is empty.' }
        @{
            version = $Version
            notes = "Anvil Space $Version"
            pub_date = [DateTimeOffset]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
            platforms = @{ 'windows-x86_64' = @{
                signature = $signature
                url = "https://github.com/$env:DISTRIBUTION_REPOSITORY/releases/download/v$Version/$installerName"
            } }
        } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $output.FullName "latest.json") -Encoding utf8NoBOM
        $hash = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $installerName" | Set-Content -LiteralPath (Join-Path $output.FullName "SHA256SUMS.txt") -Encoding ascii
    }
} finally {
    Pop-Location
}
