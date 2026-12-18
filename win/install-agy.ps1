# Optional local installation for another Windows PC. No shell profile or PATH changes.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$dir=Join-Path $env:LOCALAPPDATA 'GroupWork\bin'
New-Item -Path $dir -ItemType Directory -Force | Out-Null
$exe=Join-Path $dir 'agy.exe'
if (Test-Path -LiteralPath $exe) { Write-Output 'Antigravity CLI is already installed.'; return }
$arch=if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {'windows_arm64'} else {'windows_amd64'}
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$info=Invoke-RestMethod -Uri "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/$arch.json"
if ($info.url -notlike 'https://storage.googleapis.com/antigravity-public/antigravity-cli/*') {throw 'Unknown release URL. Please use the official Antigravity CLI installer.'}
$stage=Join-Path $dir ("agy-" + [guid]::NewGuid().ToString() + ".exe")
try {
    Invoke-WebRequest -UseBasicParsing -Uri $info.url -OutFile $stage -TimeoutSec 1800
    if ((Get-FileHash -LiteralPath $stage -Algorithm SHA512).Hash -ne $info.sha512){throw 'SHA-512 verification failed.'}
    $sig=Get-AuthenticodeSignature -LiteralPath $stage
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )O=Google LLC(,|$)'){throw 'Google signature verification failed.'}
    Move-Item -LiteralPath $stage -Destination $exe
    Write-Output "Installed Antigravity CLI $($info.version) for GROUP WORK. Sign in through the app."
} finally {
    if (Test-Path -LiteralPath $stage){Remove-Item -LiteralPath $stage -Force}
}
