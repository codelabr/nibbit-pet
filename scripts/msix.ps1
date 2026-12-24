# Pack the Microsoft Store build (plan M3-14): the portable exe plus
# store/AppxManifest.xml plus the tile images, into one .msix.
#
#   pwsh scripts/msix.ps1 -Version 1.0.0 -Exe src-tauri/target/release/nibbit-pet.exe -Out out/NibbitPet-1.0.0-x64.msix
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
if ($Version -match '^0\.') {
    throw "The Store refuses a version that begins with 0, got $Version"
}
if (-not $Identity) { $Identity = 'NibbitPet' }
if (-not $Publisher) { $Publisher = 'CN=NibbitPet' }
if (-not $PublisherName) { $PublisherName = 'Nibbit' }

$sdk = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe' -ErrorAction SilentlyContinue |
    Sort-Object FullName | Select-Object -Last 1
if (-not $sdk) {
    throw 'makeappx.exe not found: install the Windows SDK'
}
$makepri = Join-Path $sdk.DirectoryName 'makepri.exe'

# The languages the app itself has, so that there is no second list to forget.
$tags = [regex]::Matches((Get-Content (Join-Path $root 'src/shared/i18n/index.ts') -Raw), "tag: '([A-Za-z-]+)'") |
    ForEach-Object { $_.Groups[1].Value }
if ($tags.Count -lt 2 -or $tags[0] -ne 'en') {
    throw 'LANGS in src/shared/i18n/index.ts is not where it was, or English is not first'
}
$languages = ($tags | ForEach-Object {
    $tag = switch ($_) { 'en' { 'en-us' } 'pt' { 'pt-br' } default { $_.ToLowerInvariant() } }
    "    <Resource Language=`"$tag`" />"
}) -join "`n"

$stage = Join-Path ([IO.Path]::GetTempPath()) ("nibbit-msix-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path (Join-Path $stage 'Assets') | Out-Null
try {
    Copy-Item $Exe (Join-Path $stage 'nibbit-pet.exe')

    # The Store's fourth number must be 0: it keeps it for itself.
    $manifest = Get-Content (Join-Path $root 'store/AppxManifest.xml') -Raw
    $manifest = $manifest.Replace('$IDENTITY$', $Identity).
        Replace('$PUBLISHER$', [Security.SecurityElement]::Escape($Publisher)).
        Replace('$PUBLISHER_NAME$', [Security.SecurityElement]::Escape($PublisherName)).
        Replace('$VERSION$', "$Version.0").
        Replace('$LANGUAGES$', $languages)
    [IO.File]::WriteAllText((Join-Path $stage 'AppxManifest.xml'), $manifest, (New-Object Text.UTF8Encoding $false))

    # The tiles, drawn from the same source as every other icon.
    $icons = Join-Path $stage 'icons'
    Push-Location $root
    try {
        npx tauri icon src-tauri/icons/source.svg -o $icons | Out-Null
        npx tauri icon src-tauri/icons/source.svg -o $icons -p 16,24,32,48,88,100,256,300 | Out-Null
    } finally {
        Pop-Location
    }
    foreach ($name in 'StoreLogo.png', 'Square44x44Logo.png', 'Square150x150Logo.png') {
        Copy-Item (Join-Path $icons $name) (Join-Path $stage "Assets/$name")
    }
    # Twice the size, for screens at 200%.
    foreach ($pair in @(100, 'StoreLogo'), @(88, 'Square44x44Logo'), @(300, 'Square150x150Logo')) {
        Copy-Item (Join-Path $icons "$($pair[0])x$($pair[0]).png") (Join-Path $stage "Assets/$($pair[1]).scale-200.png")
    }
    # The taskbar and the Start menu: "unplated" is the frog by itself, where
    # Windows would otherwise put it on a square of the accent colour.
    foreach ($px in 16, 24, 32, 48, 256) {
        foreach ($form in '', '_altform-unplated', '_altform-lightunplated') {
            Copy-Item (Join-Path $icons "${px}x${px}.png") (Join-Path $stage "Assets/Square44x44Logo.targetsize-$px$form.png")
        }
    }
    Remove-Item -Recurse -Force $icons

    # The index that says which of those files is for what. Everything in one
    # file: the <packaging> part would split it into packages we do not make.
    $config = "$stage.priconfig.xml"
    & $makepri createconfig /cf $config /dq en-US /pv 10.0.0 /o | Out-Null
    $xml = [xml](Get-Content $config -Raw)
    $split = $xml.SelectSingleNode('//packaging')
    if ($split) { [void]$split.ParentNode.RemoveChild($split) }
    $xml.Save($config)
    & $makepri new /pr $stage /cf $config /mn (Join-Path $stage 'AppxManifest.xml') /of (Join-Path $stage 'resources.pri') /o | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "makepri failed with $LASTEXITCODE"
    }

    $dir = Split-Path -Parent $Out
    if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    & $sdk.FullName pack /d $stage /p $Out /o
    if ($LASTEXITCODE -ne 0) {
        throw "makeappx failed with $LASTEXITCODE"
    }
    Write-Host "packed $Out"
} finally {
    Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
    Remove-Item -Force "$stage.priconfig.xml" -ErrorAction SilentlyContinue
}
