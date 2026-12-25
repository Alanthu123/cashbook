[CmdletBinding(DefaultParameterSetName = 'Signed')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Signed')] [string] $KeyStore,
    [Parameter(Mandatory, ParameterSetName = 'Unsigned')] [switch] $UnsignedOnly,
    [string] $SdkRoot = $env:ANDROID_HOME,
    [string] $JavaHome = $env:JAVA_HOME,
    [string] $VersionFile = (Join-Path $PSScriptRoot 'version.properties'),
    [string] $Output
)

$ErrorActionPreference = 'Stop'
if (-not $SdkRoot -or -not $JavaHome) {
    throw 'Set ANDROID_HOME and JAVA_HOME or pass -SdkRoot and -JavaHome.'
}
$SdkRoot = (Resolve-Path -LiteralPath $SdkRoot).Path
$JavaHome = (Resolve-Path -LiteralPath $JavaHome).Path
if (-not $UnsignedOnly) { $KeyStore = (Resolve-Path -LiteralPath $KeyStore).Path }
$versions = ConvertFrom-StringData (Get-Content -Raw -LiteralPath $VersionFile)
[xml] $manifest = Get-Content -Raw -LiteralPath "$PSScriptRoot/app/AndroidManifest.xml"
if ($manifest.manifest.package -ne $versions.applicationId) {
    throw 'The Android package ID must match version.properties.'
}
if ($versions.versionCode -notmatch '^[1-9][0-9]*$' -or
    $versions.versionName -notmatch '^[0-9]+(?:\.[0-9]+){1,2}$' -or
    $versions.signingCertificateSha256 -notmatch '^[A-Fa-f0-9]{64}$') {
    throw 'Invalid Android version or signing certificate metadata.'
}

$buildTools = Join-Path $SdkRoot "build-tools/$($versions.buildTools)"
$androidJar = Join-Path $SdkRoot "platforms/android-$($versions.targetSdk)/android.jar"
$javac = Join-Path $JavaHome 'bin/javac.exe'
$jar = Join-Path $JavaHome 'bin/jar.exe'
$aapt = Join-Path $buildTools 'aapt2.exe'
$d8 = Join-Path $buildTools 'd8.bat'
$zipalign = Join-Path $buildTools 'zipalign.exe'
$signer = Join-Path $buildTools 'apksigner.bat'
foreach ($path in @($androidJar, $javac, $jar, $aapt, $d8, $zipalign, $signer)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing Android build tool $path" }
}

function Invoke-BuildTool([string] $Tool, [string[]] $Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$([IO.Path]::GetFileName($Tool)) failed with exit code $LASTEXITCODE." }
}

$buildRoot = Join-Path $PSScriptRoot 'build'
$stage = (New-Item -ItemType Directory -Force (Join-Path $buildRoot ([guid]::NewGuid().ToString('N')))).FullName
$assets = (New-Item -ItemType Directory (Join-Path $stage 'res')).FullName
$dexDir = (New-Item -ItemType Directory (Join-Path $stage 'dex')).FullName
$classes = (New-Item -ItemType Directory (Join-Path $stage 'classes')).FullName
$generated = (New-Item -ItemType Directory (Join-Path $stage 'generated')).FullName
$logoDir = (New-Item -ItemType Directory (Join-Path $assets 'drawable-nodpi')).FullName
Copy-Item -Path "$PSScriptRoot/app/res/*" -Destination $assets -Recurse
Copy-Item -LiteralPath "$PSScriptRoot/../mobile/android-icon.png" -Destination "$logoDir/cashbook_logo.png"
$webAssets = (New-Item -ItemType Directory (Join-Path $stage 'assets')).FullName
Copy-Item -Path "$PSScriptRoot/app/assets/*" -Destination $webAssets
# Share the journal surface with iOS and the web edition while retaining
# Android's local native bridge, screenshot service and permissions sheet.
$mobile = (Resolve-Path -LiteralPath "$PSScriptRoot/../mobile").Path
$utf8 = [System.Text.UTF8Encoding]::new($false)
Copy-Item -LiteralPath "$mobile/icon-192.png" -Destination "$webAssets/logo.png"
Copy-Item -LiteralPath "$mobile/journal.js" -Destination "$webAssets/journal.js"
# Windows aapt2 can put literal backslashes in nested -A asset names.
# Add the journal files with Android paths when inserting classes.dex.
$artNames = @('OFL.txt', 'nunito.woff', 'paper.webp')
foreach ($animal in 'panda', 'bird', 'rabbit', 'owl', 'fox', 'cat', 'koala') {
    $artNames += "$animal-stamp.webp", "$animal-sticker.webp"
}
$journalHome = [IO.File]::ReadAllText("$mobile/home.html").Replace('    <!-- shortcut -->',
    [IO.File]::ReadAllText("$PSScriptRoot/home-shortcut.html").TrimEnd())
$index = [IO.File]::ReadAllText("$webAssets/index.html")
$start = $index.IndexOf('  <main>')
$end = $index.IndexOf('  </main>')
if ($start -lt 0 -or $end -le $start -or !$journalHome.Contains('id="quick-home"')) { throw 'Home controls changed' }
$index = $index.Substring(0, $start) + $journalHome.TrimEnd() + $index.Substring($end + '  </main>'.Length)
$index = $index.Replace("style-src 'self'", "style-src 'self'; font-src 'self'").Replace('#f4f8f6', '#fffbf4')
$index = $index.Replace('  <script src="app.js" defer></script>', '  <script src="journal.js" defer></script><script src="android-home.js" defer></script><script src="app.js" defer></script>')
$index = $index.Replace('      <div class="backup">', '      <button class="quiet" id="journal-book">&#26412;&#26376;&#21160;&#29289;&#22270;&#37492; &#8250;</button><div class="backup">')
if (!$index.Contains('id="journal-book"') -or !$index.Contains('src="journal.js"')) { throw 'Shared interface changed' }
[IO.File]::WriteAllText("$webAssets/index.html", $index, $utf8)
$styles = @("$webAssets/app.css", "$mobile/paper.css", "$mobile/journal.css", "$PSScriptRoot/journal.css")
$css = ($styles | ForEach-Object { [IO.File]::ReadAllText($_) }) -join "`n"
[IO.File]::WriteAllText("$webAssets/app.css", $css, $utf8)
Copy-Item -LiteralPath "$PSScriptRoot/../shared/cashbook-prompts.json" -Destination $webAssets
if (-not $Output) {
    $suffix = if ($UnsignedOnly) { '-unsigned' } else { '' }
    $Output = Join-Path $buildRoot "Cashbook-Android-$($versions.versionName)$suffix.apk"
}
$Output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)

$originalJavaHome = $env:JAVA_HOME
$temporaryPassword = -not $UnsignedOnly -and -not $env:CASHBOOK_ANDROID_SIGNING_PASSWORD
try {
    if ($temporaryPassword) {
        $securePassword = Read-Host 'Android signing key password' -AsSecureString
        $env:CASHBOOK_ANDROID_SIGNING_PASSWORD = [Net.NetworkCredential]::new('', $securePassword).Password
    }
    $env:JAVA_HOME = $JavaHome
    $resources = Join-Path $stage 'resources.zip'
    $unsigned = Join-Path $stage 'unsigned.apk'
    $aligned = Join-Path $stage 'aligned.apk'
    $signed = Join-Path $stage 'signed.apk'
    Invoke-BuildTool $aapt @('compile', '--dir', $assets, '-o', $resources)
    Invoke-BuildTool $aapt @('link', '-o', $unsigned, '-I', $androidJar, '-A', $webAssets,
        '--manifest', "$PSScriptRoot/app/AndroidManifest.xml", '--java', $generated,
        '--custom-package', 'io.github.alanthu123.cashbook',
        '--min-sdk-version', $versions.minSdk, '--target-sdk-version', $versions.targetSdk,
        '--version-code', $versions.versionCode, '--version-name', $versions.versionName, $resources)
    $javaSources = @(Get-ChildItem -Path "$PSScriptRoot/app/src", $generated -Recurse -File -Filter '*.java' |
        ForEach-Object FullName)
    Invoke-BuildTool $javac (@('-encoding', 'UTF-8', '--release', '8', '-classpath', $androidJar, '-d', $classes) + $javaSources)
    # Avoid the Windows batch command line limit, even inside long checkout paths.
    $classJar = Join-Path $stage 'classes.jar'
    Invoke-BuildTool $jar @('cf', $classJar, '-C', $classes, '.')
    Invoke-BuildTool $d8 @('--lib', $androidJar, '--min-api', $versions.minSdk, '--output', $dexDir, $classJar)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::Open($unsigned, [IO.Compression.ZipArchiveMode]::Update)
    try {
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive, (Join-Path $dexDir 'classes.dex'), 'classes.dex', [IO.Compression.CompressionLevel]::Optimal)
        foreach ($name in $artNames) {
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive, "$mobile/art/$name", "assets/art/$name", [IO.Compression.CompressionLevel]::NoCompression)
        }
    } finally { $archive.Dispose() }
    Invoke-BuildTool $zipalign @('-P', '16', '-f', '4', $unsigned, $aligned)
    $check = [IO.Compression.ZipFile]::OpenRead($aligned)
    try {
        foreach ($entry in $check.Entries) {
            if ($entry.FullName.Contains('\')) { throw "Invalid Android path: $($entry.FullName)" }
        }
        foreach ($name in $artNames) {
            $entry = $check.GetEntry("assets/art/$name")
            if (!$entry -or !$entry.Length) { throw "Missing journal asset: $name" }
        }
    } finally { $check.Dispose() }
    if ($UnsignedOnly) {
        Invoke-BuildTool $zipalign @('-c', '-P', '16', '4', $aligned)
        New-Item -ItemType Directory -Force (Split-Path -Parent $Output) | Out-Null
        Copy-Item -LiteralPath $aligned -Destination $Output -Force
        Get-Item -LiteralPath $Output | Select-Object FullName, Length
        return
    }
    Invoke-BuildTool $signer @('sign', '--ks', $KeyStore, '--ks-key-alias', 'cashbook-android',
        '--ks-pass', 'env:CASHBOOK_ANDROID_SIGNING_PASSWORD',
        '--key-pass', 'env:CASHBOOK_ANDROID_SIGNING_PASSWORD', '--out', $signed, $aligned)
    $verification = & $signer verify --verbose --print-certs $signed
    if ($LASTEXITCODE -ne 0) { throw 'Android APK signature validation failed.' }
    $cert = [regex]::Match(($verification -join "\n"), 'certificate SHA-256 digest:\s*([0-9a-fA-F]{64})')
    if (-not $cert.Success -or $cert.Groups[1].Value -ne $versions.signingCertificateSha256) {
        throw 'The signing certificate differs from the existing Cashbook Android release.'
    }
    Invoke-BuildTool $zipalign @('-c', '-P', '16', '4', $signed)
    New-Item -ItemType Directory -Force (Split-Path -Parent $Output) | Out-Null
    Copy-Item -LiteralPath $signed -Destination $Output -Force
    Get-Item -LiteralPath $Output | Select-Object FullName, Length
} finally {
    $env:JAVA_HOME = $originalJavaHome
    if ($temporaryPassword) { Remove-Item Env:CASHBOOK_ANDROID_SIGNING_PASSWORD -ErrorAction SilentlyContinue }
}
