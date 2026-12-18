$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$csc=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ /win32icon:win\logo.ico /out:合筌.exe /reference:System.Windows.Forms.dll win\Launcher.cs
if ($LASTEXITCODE -ne 0) {throw 'Build failed.'}
