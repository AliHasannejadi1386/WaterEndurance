param(
  [ValidateRange(1, 2100000000)][int]$Code = 1,
  [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+$')][string]$Version = '1.0.0',
  [switch]$Online,
  [switch]$SkipWebBuild
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

if (!$env:JAVA_HOME) { $env:JAVA_HOME = 'C:\Program Files\Java\jdk-18' }
if (!$env:ANDROID_HOME) { $env:ANDROID_HOME = 'D:\AndroidSdk' }
$buildTools = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
$java = Join-Path $env:JAVA_HOME 'bin\java.exe'
$keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe'

$gradle = $env:CURVE_GRADLE
if (!$gradle) {
  $found = Get-ChildItem "$env:USERPROFILE\.gradle\wrapper\dists\gradle-8.11.1-*\*\gradle-8.11.1\bin\gradle.bat" -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { $gradle = $found.FullName }
}
if (!$gradle) {
  $cmd = Get-Command gradle -ErrorAction SilentlyContinue
  if ($cmd) { $gradle = $cmd.Source }
}
if (!$gradle -or !(Test-Path -LiteralPath $gradle)) {
  throw 'Gradle 8.11.1 not found. Set CURVE_GRADLE to gradle.bat or install Gradle on PATH.'
}

function Assert-Ok([string]$step) {
  if ($LASTEXITCODE -ne 0) { throw "$step failed ($LASTEXITCODE)" }
}

# Create dedicated Water Endurance release keystore once if missing
$signDir = Join-Path $root '.signing'
$ks = Join-Path $signDir 'curve-runner.p12'
$passFile = Join-Path $signDir 'password.txt'
$aliasName = 'curve-runner'
if (!(Test-Path -LiteralPath $ks) -or !(Test-Path -LiteralPath $passFile)) {
  New-Item -ItemType Directory -Force -Path $signDir | Out-Null
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  $env:CURVE_PASS = [Convert]::ToBase64String($bytes)
  try {
    [IO.File]::WriteAllText($passFile, $env:CURVE_PASS)
    & $keytool -genkeypair -storetype PKCS12 -keystore $ks -alias $aliasName `
      -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 12000 `
      -dname 'CN=Water Endurance, O=Hamin Games' -storepass:env CURVE_PASS
    Assert-Ok 'Keystore generation'
  } finally {
    Remove-Item Env:CURVE_PASS -ErrorAction SilentlyContinue
  }
}

if (!$SkipWebBuild) {
  & npm run build
  Assert-Ok 'Web production build'
}

$opts = @('-p', 'android', '--console', 'plain', "-PreleaseCode=$Code", "-PreleaseName=$Version")
if (!$Online) { $opts += '--offline' }
& $gradle @opts ':app:assembleRelease'
Assert-Ok 'Gradle assembleRelease'

$unsigned = Join-Path $root 'android\app\build\outputs\apk\release\app-release-unsigned.apk'
$aligned = Join-Path $root 'android\app\build\outputs\apk\release\app-release-aligned.apk'
$apkDir = Join-Path $root 'apk'
New-Item -ItemType Directory -Force -Path $apkDir | Out-Null
$target = Join-Path $apkDir "Curve-Runner-$Version-$Code.apk"
$rootCopy = Join-Path $root 'Curve-Runner.apk'

# Ensure 16KB page alignment for modern Android 15+ devices
& "$buildTools\zipalign.exe" -f -P 16 4 $unsigned $aligned
Assert-Ok 'APK zipalign'

$signer = Join-Path $buildTools 'lib\apksigner.jar'
$env:CURVE_PASS = [IO.File]::ReadAllText($passFile).Trim()
try {
  & $java -jar $signer sign --ks $ks --ks-key-alias $aliasName --ks-pass env:CURVE_PASS `
    --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false `
    --out $target $aligned
  Assert-Ok 'APK signing'
} finally {
  Remove-Item Env:CURVE_PASS -ErrorAction SilentlyContinue
}

& $java -jar $signer verify --verbose --print-certs $target
Assert-Ok 'APK signature verification'

& "$buildTools\zipalign.exe" -c -P 16 4 $target
Assert-Ok 'Signed APK alignment check'

$badging = & "$buildTools\aapt.exe" dump badging $target
Assert-Ok 'APK badging inspection'
if (!($badging -match "name='ir.hamin.curverunner' versionCode='$Code'") -or ($badging -match 'application-debuggable')) {
  throw 'Unexpected APK metadata'
}
if ($badging -match 'android\.permission\.INTERNET') {
  throw 'Unexpected INTERNET permission in offline APK'
}

$badging | Set-Content "$target.info.txt" -Encoding UTF8
$hash = (Get-FileHash $target -Algorithm SHA256).Hash
"$hash  $(Split-Path -Leaf $target)" | Set-Content "$target.sha256" -Encoding ASCII
Copy-Item -LiteralPath $target -Destination $rootCopy -Force

Write-Output "VERIFIED APK: $target ($((Get-Item $target).Length) bytes)"
Write-Output "ROOT COPY:    $rootCopy"
