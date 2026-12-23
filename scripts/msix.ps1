# Pack the Microsoft Store build (plan M3-14): the portable exe plus
# store/AppxManifest.xml plus the tile images, into one .msix.
#
#   pwsh scripts/msix.ps1 -Version 0.2.0 -Exe src-tauri/target/release/nibbit-pet.exe -Out out/NibbitPet-0.2.0.msix
#
# Identity, Publisher and PublisherName come from Partner Center (plan M3-15).
# Until there is a Store account the defaults below make a package that packs
# and validates, which is all a build without an account can show.
#
# ASCII only: Windows PowerShell 5.1 reads a .ps1 without a BOM as cp1252.

param(
    [Parameter(Mandatory = $true)][string]$Version,
    [Parameter(Mandatory = $true)][string]$Exe,
    [Parameter(Mandatory = $true)][string]$Out,
    [string]$Identity = 'NibbitPet',
    [string]$Publisher = 'CN=NibbitPet',
    [string]$PublisherName = 'Nibbit'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

if ($Version -notmatch '^\d+\.\d+\.\d+$') {
    throw "Version must be x.y.z, got $Version"
}
if (-not $Identity) { $Identity = 'NibbitPet' }
if (-not $Publisher) { $Publisher = 'CN=NibbitPet' }
if (-not $PublisherName) { $PublisherName = 'Nibbit' }

$sdk = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe' -ErrorAction SilentlyContinue |
    Sort-Object FullName | Select-Object -Last 1
if (-not $sdk) {
    throw 'makeappx.exe not found: install the Windows SDK'
}

$stage = Join-Path ([IO.Path]::GetTempPath()) ("nibbit-msix-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path (Join-Path $stage 'Assets') | Out-Null
try {
    Copy-Item $Exe (Join-Path $stage 'nibbit-pet.exe')

    # The Store's fourth number must be 0: it keeps it for itself.
    $manifest = Get-Content (Join-Path $root 'store/AppxManifest.xml') -Raw
    $manifest = $manifest.Replace('$IDENTITY$', $Identity).
        Replace('$PUBLISHER$', [Security.SecurityElement]::Escape($Publisher)).
        Replace('$PUBLISHER_NAME$', [Security.SecurityElement]::Escape($PublisherName)).
        Replace('$VERSION$', "$Version.0")
    [IO.File]::WriteAllText((Join-Path $stage 'AppxManifest.xml'), $manifest, (New-Object Text.UTF8Encoding $false))

    # The tiles, drawn from the same source as every other icon.
    $icons = Join-Path $stage 'icons'
    Push-Location $root
    try {
        npx tauri icon src-tauri/icons/source.svg -o $icons | Out-Null
    } finally {
        Pop-Location
    }
    foreach ($name in 'StoreLogo.png', 'Square44x44Logo.png', 'Square150x150Logo.png') {
        Copy-Item (Join-Path $icons $name) (Join-Path $stage "Assets/$name")
    }
    Remove-Item -Recurse -Force $icons

    $dir = Split-Path -Parent $Out
    if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    & $sdk.FullName pack /d $stage /p $Out /o
    if ($LASTEXITCODE -ne 0) {
        throw "makeappx failed with $LASTEXITCODE"
    }
    Write-Host "packed $Out"
} finally {
    Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
}
