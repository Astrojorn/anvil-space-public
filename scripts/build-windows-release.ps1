param(
    [Parameter(Mandatory)][string]$OutputDirectory,
    [Parameter(Mandatory)][uri]$UpdateEndpoint,
    [Parameter(Mandatory)][uri]$ReleaseBaseUrl,
    [string]$Tag
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$output = [IO.Path]::GetFullPath($OutputDirectory)
if ($UpdateEndpoint.Scheme -ne 'https' -or $ReleaseBaseUrl.Scheme -ne 'https') {
    throw 'O atualizador e os arquivos da versão precisam de URLs HTTPS.'
}
if ([string]::IsNullOrWhiteSpace($env:ANVIL_UPDATER_PUBLIC_KEY) -or
    [string]::IsNullOrWhiteSpace($env:TAURI_SIGNING_PRIVATE_KEY)) {
    throw 'Configure a chave pública do atualizador e a chave privada de assinatura do Tauri.'
}
if (Test-Path -LiteralPath $output) { throw 'Escolha uma pasta de saída nova.' }

Push-Location -LiteralPath $repo
$tempConfig = Join-Path (Get-Item -LiteralPath $repo).FullName "target\anvil-updater-$([guid]::NewGuid()).json"
try {
    $meta = cargo metadata --locked --no-deps --format-version 1 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Cargo metadata falhou.' }
    $version = ($meta.packages | Where-Object name -eq 'tela').version
    if ($Tag -and $Tag -ne "v$version") { throw "A tag não corresponde à versão $version do app." }

    $config = @{
        bundle = @{ createUpdaterArtifacts = $true }
        plugins = @{
            updater = @{
                endpoints = @($UpdateEndpoint.AbsoluteUri)
                pubkey = $env:ANVIL_UPDATER_PUBLIC_KEY.Trim()
                requireSignedVersion = $true
                windows = @{ installMode = 'passive' }
            }
        }
    }
    if ($env:ANVIL_WINDOWS_SIGN_COMMAND) {
        $config.bundle.windows = @{ signCommand = $env:ANVIL_WINDOWS_SIGN_COMMAND }
    }
    [IO.Directory]::CreateDirectory((Split-Path -Parent $tempConfig)) | Out-Null
    $config | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $tempConfig -Encoding utf8NoBOM
    cargo tauri build --bundles nsis --config $tempConfig --ci -- --locked
    if ($LASTEXITCODE -ne 0) { throw 'A compilação do instalador falhou.' }

    $release = Join-Path $meta.target_directory 'release'
    $installer = Join-Path $release "bundle\nsis\Anvil Space_${version}_x64-setup.exe"
    $signature = (Get-Content -LiteralPath "$installer.sig" -Raw).Trim()
    if (-not $signature) { throw 'A assinatura do instalador está vazia.' }
    if ($env:ANVIL_WINDOWS_SIGN_COMMAND) {
        foreach ($binary in @($installer, (Join-Path $release 'Anvil Space.exe'), (Join-Path $release 'anvil-space-mcp.exe'))) {
            if ((Get-AuthenticodeSignature -LiteralPath $binary).Status -ne 'Valid') {
                throw "Não foi possível verificar a assinatura Authenticode de $binary."
            }
        }
    }

    [IO.Directory]::CreateDirectory($output) | Out-Null
    $name = "Anvil-Space-$version-Windows-x64-setup.exe"
    $artifact = Join-Path $output $name
    Copy-Item -LiteralPath $installer -Destination $artifact
    Copy-Item -LiteralPath "$installer.sig" -Destination "$artifact.sig"

    $notes = "Anvil Space $version"
    $changelog = Get-Content -LiteralPath (Join-Path $repo 'CHANGELOG.md') -Raw
    $heading = [regex]::Escape($version)
    $entry = [regex]::Match($changelog, "(?ms)^##\s+\[?$heading\]?(?=\s|$)[^\r\n]*\r?\n(.*?)(?=^##\s|\z)")
    if ($entry.Success -and $entry.Groups[1].Value.Trim()) { $notes = $entry.Groups[1].Value.Trim() }

    @{
        version = $version
        notes = $notes
        pub_date = [DateTimeOffset]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
        platforms = @{
            'windows-x86_64' = @{
                signature = $signature
                url = $ReleaseBaseUrl.AbsoluteUri.TrimEnd('/') + '/' + $name
            }
        }
    } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $output 'latest.json') -Encoding utf8NoBOM
    $hash = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $name" | Set-Content -LiteralPath (Join-Path $output 'SHA256SUMS.txt') -Encoding ascii
    Write-Output "Versão $version empacotada em $output"
} finally {
    if (Test-Path -LiteralPath $tempConfig) { Remove-Item -LiteralPath $tempConfig }
    Pop-Location
}
