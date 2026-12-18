# Run after npm ci, npm run build, npm test and win/build.ps1.
# Portable mode accepts a directory containing an official node.exe and its LICENSE.
param([string]$RuntimeDirectory = '')
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -LiteralPath package.json -Encoding UTF8 -Raw | ConvertFrom-Json).version
$variant = if ($RuntimeDirectory) { 'portable' } else { 'lite' }
$label = "GroupWork-$version-windows-x64-$variant"
$dist = Join-Path (Get-Location).Path 'dist'
$stage = Join-Path $dist ("staging-" + [guid]::NewGuid().ToString('N'))
$target = Join-Path $stage 'GroupWork'
New-Item -Path $target -ItemType Directory -Force | Out-Null
$exe = ([char]0x5408).ToString() + ([char]0x7B4C).ToString() + '.exe'
foreach ($f in @('start.cmd','shared.mjs','models.mjs','memory.mjs','workflow.mjs','README.md','THIRD-PARTY.txt',$exe)){
    Copy-Item -LiteralPath $f -Destination $target
}
$files = @{
    server=@('archives.mjs','chatgpt.mjs','cli.mjs','gemini-apps.mjs','local.mjs','localhost-run.keys','main.mjs','native-history.mjs','phone.mjs','providers.mjs','storage.mjs','tunnel.mjs','usage.mjs','decisions.mjs','flow-prompts.mjs','flow-store.mjs','workflow.mjs')
    public=@('index.html','logo.svg','app.js','app.css','import-worker.js','chat.svg','codex.svg','agy.svg','gemini.svg','antigravity.svg')
    examples=@('models.json','config.toml','.env.example')
    docs=@('group-chat.png','group-roles.png','models.png','workflow.png','acceptance.png')
    win=@('install-agy.ps1','install-cloudflared.ps1')
}
foreach ($dir in $files.Keys){
    $out=Join-Path $target $dir
    New-Item -Path $out -ItemType Directory | Out-Null
    foreach($f in $files[$dir]){Copy-Item -LiteralPath (Join-Path $dir $f) -Destination $out}
}
if ($RuntimeDirectory) {
    $node=Join-Path $RuntimeDirectory 'node.exe'
    $sig=Get-AuthenticodeSignature -LiteralPath $node
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'OpenJS Foundation'){throw 'Node.js signature verification failed.'}
    if ((& $node -p "process.arch+':'+process.versions.node.split('.')[0]") -notmatch '^x64:(2[4-9]|[3-9][0-9])$'){throw 'Expected the Windows x64 Node.js 24+ runtime.'}
    $runtime=Join-Path $target 'runtime'
    New-Item -Path $runtime -ItemType Directory | Out-Null
    Copy-Item -LiteralPath $node -Destination $runtime
    Copy-Item -LiteralPath (Join-Path $RuntimeDirectory 'LICENSE') -Destination $runtime
}
& (Join-Path $target $exe) --check | Out-Null
if ($LASTEXITCODE -ne 0){throw 'Launcher check failed.'}
$zip=Join-Path $dist ($label+'.zip')
Add-Type -AssemblyName System.IO.Compression.FileSystem
if(Test-Path -LiteralPath $zip){throw 'Output package already exists. Choose a fresh build directory.'}
[System.IO.Compression.ZipFile]::CreateFromDirectory($target,$zip,[System.IO.Compression.CompressionLevel]::Optimal,$true,[Text.Encoding]::UTF8)
Get-FileHash -LiteralPath $zip -Algorithm SHA256 | Format-List Path,Hash
