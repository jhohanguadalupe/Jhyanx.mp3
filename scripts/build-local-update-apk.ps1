[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$androidRoot = Join-Path $repoRoot 'android'
$releaseApk = Join-Path $androidRoot 'app\build\outputs\apk\release\app-release.apk'
$releaseKeystore = Join-Path $repoRoot 'credentials\android\keystore.jks'
$debugKeystore = Join-Path $androidRoot 'app\debug.keystore'
$outputDirectory = Join-Path $repoRoot 'artifacts'
$expectedPackage = 'com.pulsebeat.personalplayer'
$expectedSha1 = '5e8f16062ea3cd2c4a0d547876baa6f38cabf625'

if (-not (Test-Path -LiteralPath (Join-Path $androidRoot 'gradlew.bat'))) {
  throw "No se encontró Gradle Wrapper en: $androidRoot"
}
if (-not (Test-Path -LiteralPath $releaseKeystore)) {
  throw "No se encontró la llave configurada para compilar la variante release: $releaseKeystore"
}
if (-not (Test-Path -LiteralPath $debugKeystore)) {
  throw "No se encontró la llave local que conserva la firma de actualización: $debugKeystore"
}

$sdkRoot = $env:ANDROID_SDK_ROOT
if (-not $sdkRoot) { $sdkRoot = $env:ANDROID_HOME }
if (-not $sdkRoot) { $sdkRoot = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$buildToolsRoot = Join-Path $sdkRoot 'build-tools'
if (-not (Test-Path -LiteralPath $buildToolsRoot)) {
  throw "No se encontró Android SDK Build Tools en: $buildToolsRoot"
}

$aaptPath = $null
$apksignerPath = $null
foreach ($toolsDirectory in (Get-ChildItem -LiteralPath $buildToolsRoot -Directory | Sort-Object Name -Descending)) {
  $candidateAapt = Join-Path $toolsDirectory.FullName 'aapt.exe'
  $candidateSigner = Join-Path $toolsDirectory.FullName 'apksigner.bat'
  if ((Test-Path -LiteralPath $candidateAapt) -and (Test-Path -LiteralPath $candidateSigner)) {
    $aaptPath = $candidateAapt
    $apksignerPath = $candidateSigner
    break
  }
}
if (-not $aaptPath -or -not $apksignerPath) {
  throw "No se encontraron aapt.exe y apksigner.bat dentro de: $buildToolsRoot"
}

Write-Host 'Compilando la variante release, que incluye el bundle JavaScript…'
Push-Location $androidRoot
try {
  & '.\gradlew.bat' ':app:clean' ':app:assembleRelease'
  if ($LASTEXITCODE -ne 0) { throw "Gradle terminó con código $LASTEXITCODE" }
}
finally {
  Pop-Location
}

if (-not (Test-Path -LiteralPath $releaseApk)) {
  throw "Gradle no generó el APK release esperado: $releaseApk"
}

$releaseEntries = @(& $aaptPath list $releaseApk)
if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer el APK release con aapt.' }
if ($releaseEntries -notcontains 'assets/index.android.bundle') {
  throw 'El APK release no contiene assets/index.android.bundle; se cancela la firma.'
}

$badging = @(& $aaptPath dump badging $releaseApk)
if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer el manifiesto del APK release.' }
$packageLine = $badging | Where-Object { $_ -match '^package:' } | Select-Object -First 1
if (-not $packageLine -or $packageLine -notmatch "name='$([regex]::Escape($expectedPackage))'") {
  throw "El APK release no corresponde al paquete esperado: $expectedPackage"
}
if ($packageLine -notmatch "versionCode='(\d+)'") {
  throw 'No se pudo obtener el versionCode del APK release.'
}
$versionCode = $Matches[1]
$outputApk = Join-Path $outputDirectory "Jhyanx-Android-v$versionCode-local.apk"
$temporaryApk = Join-Path $outputDirectory ('.jhyanx-sign-' + [guid]::NewGuid().ToString('N') + '.apk')

New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
try {
  Write-Host 'Firmando el APK para conservar la huella de actualización local…'
  & $apksignerPath sign `
    --ks $debugKeystore `
    --ks-key-alias 'androiddebugkey' `
    --ks-pass 'pass:android' `
    --key-pass 'pass:android' `
    --out $temporaryApk `
    $releaseApk
  if ($LASTEXITCODE -ne 0) { throw "apksigner terminó con código $LASTEXITCODE" }

  $signedEntries = @(& $aaptPath list $temporaryApk)
  if ($LASTEXITCODE -ne 0 -or $signedEntries -notcontains 'assets/index.android.bundle') {
    throw 'El APK firmado no contiene el bundle JavaScript.'
  }

  $signatureOutput = @(& $apksignerPath verify --verbose --print-certs $temporaryApk 2>&1)
  if ($LASTEXITCODE -ne 0) { throw 'La verificación de firma del APK falló.' }
  $signatureText = $signatureOutput -join "`n"
  if ($signatureText -notmatch "(?i)SHA-1 digest:\s*$expectedSha1\b") {
    throw 'La huella del APK no coincide con la firma de actualización local esperada.'
  }

  Move-Item -LiteralPath $temporaryApk -Destination $outputApk -Force
  Write-Host "APK listo: $outputApk"
  Write-Host "Paquete: $expectedPackage | versionCode: $versionCode | bundle incluido | firma local verificada"
}
finally {
  if (Test-Path -LiteralPath $temporaryApk) {
    Remove-Item -LiteralPath $temporaryApk -Force
  }
}
