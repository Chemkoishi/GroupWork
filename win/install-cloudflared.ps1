# Install the signed Cloudflare helper only for the GROUP WORK desktop client.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$dir=Join-Path $env:LOCALAPPDATA 'GroupWork\bin'
New-Item -Path $dir -ItemType Directory -Force | Out-Null
$exe=Join-Path $dir 'cloudflared.exe'
if (Test-Path -LiteralPath $exe) {Write-Output 'Found cloudflared in GroupWork\bin.'; return}
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
$release=Invoke-RestMethod -Uri 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest'
$asset=$release.assets | Where-Object { $_.name -eq 'cloudflared-windows-amd64.exe' } | Select-Object -First 1
if($asset.browser_download_url -notlike 'https://github.com/cloudflare/cloudflared/releases/download/*/cloudflared-windows-amd64.exe' -or $asset.digest -notmatch '^sha256:[a-f0-9]{64}$'){
    throw 'Missing release metadata. Please install cloudflared using Cloudflare documentation.'
}
$stage=Join-Path $dir ("cf-"+[guid]::NewGuid().ToString()+".exe")
try{
    Invoke-WebRequest -UseBasicParsing -Uri $asset.browser_download_url -OutFile $stage -TimeoutSec 1500
    if((Get-FileHash -LiteralPath $stage -Algorithm SHA256).Hash -ne $asset.digest.Substring(7)){throw 'SHA-256 mismatch.'}
    $sig=Get-AuthenticodeSignature -LiteralPath $stage
    if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O="Cloudflare, Inc\."'){throw 'Cloudflare signature not valid.'}
    Move-Item -LiteralPath $stage -Destination $exe
    Write-Output "Installed cloudflared $($release.tag_name) for GROUP WORK. No tunnel has been started."
} finally {
    if(Test-Path -LiteralPath $stage){Remove-Item -LiteralPath $stage -Force}
}
