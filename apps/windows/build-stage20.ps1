# Internal build only. This produces a portable candidate directory, NOT a release or installer.
param(
 [Parameter(Mandatory=$true)][string]$NodeExe,
 [Parameter(Mandatory=$true)][string]$PythonRuntime,
 [Parameter(Mandatory=$true)][string]$WebView2Runtime,
 [Parameter(Mandatory=$true)][string]$OutputDirectory
)
$ErrorActionPreference='Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows build machine required' }
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$NodeExe=(Resolve-Path $NodeExe).Path
$PythonRuntime=(Resolve-Path $PythonRuntime).Path
$WebView2Runtime=(Resolve-Path $WebView2Runtime).Path
$out=[IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path $out) { throw 'Choose a new output directory; existing files will not be overwritten' }
if (!(Test-Path "$PythonRuntime/python.exe" -PathType Leaf) -or !(Test-Path "$WebView2Runtime/msedgewebview2.exe" -PathType Leaf)) { throw 'Complete Python and WebView2 fixed-version x64 runtime folders required' }
# Confirm the actual supplied runtimes can do the required work before publishing.
& $NodeExe -e "if(process.platform!=='win32'||process.arch!=='x64'||Number(process.versions.node.split('.')[0])!==22)process.exit(1);new (require('node:sqlite').DatabaseSync)(':memory:').close()"
if($LASTEXITCODE){throw 'Node 22 x64 SQLite runtime check failed'}
& "$PythonRuntime/python.exe" -I -c "import sys,struct,zipfile,hashlib,html.parser,ssl,sqlite3; assert sys.platform=='win32' and struct.calcsize('P')==8 and sys.version_info >= (3,11)"
if($LASTEXITCODE){throw 'Python x64 runtime modules missing'}
Set-Location $root
& npm.cmd run build
if($LASTEXITCODE){throw 'TypeScript build failed'}
& dotnet publish apps/windows/Host/SAEED.Desktop.csproj -c Release -r win-x64 --self-contained true -o $out
if($LASTEXITCODE){throw 'WPF build failed; do not distribute incomplete output'}
$app=Join-Path $out 'saeed-app'
New-Item -ItemType Directory -Force "$app/apps/desktop-ui","$app/apps/windows","$app/packages/database","$app/packages/protocols","$app/runtime" | Out-Null
Copy-Item apps/desktop-ui/src "$app/apps/desktop-ui/src" -Recurse
Copy-Item apps/windows/runtime "$app/apps/windows/runtime" -Recurse
Copy-Item packages/database/migrations "$app/packages/database/migrations" -Recurse
Copy-Item packages/protocols/adapters "$app/packages/protocols/adapters" -Recurse
Copy-Item dist "$app/dist" -Recurse
Copy-Item package.json "$app/package.json"
Copy-Item $NodeExe "$app/runtime/node.exe"
Copy-Item $PythonRuntime "$app/runtime/python" -Recurse
Copy-Item $WebView2Runtime "$app/runtime/webview2" -Recurse
if (!(Test-Path "$out/SAEED.Desktop.exe" -PathType Leaf)) { throw 'No desktop executable produced' }
# Smoke test packaged CLI on a fresh scratch database; never touch the user's data.
$scratch=Join-Path ([IO.Path]::GetTempPath()) ('saeed-stage20-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $scratch | Out-Null
$oldPython=$env:SAEED_PYTHON
try {
 $env:SAEED_PYTHON="$app/runtime/python/python.exe"
 $result=& "$app/runtime/node.exe" "$app/apps/windows/runtime/cli.mjs" "$scratch/test.sqlite"
 if($LASTEXITCODE){throw 'Packaged CLI smoke test failed'}
 $result | ConvertFrom-Json | Out-Null
 # Exercise actual ZIP adapter through the packaged Node + Python paths as well.
 $example=(Resolve-Path 'packages/protocols/examples/stage12-mixed.saeed').Path
 $body=@{path=$example;context=@{mode='general'};confirmUpdates=$false} | ConvertTo-Json -Compress -Depth 4
 $result=$body | & "$app/runtime/node.exe" "$app/apps/windows/runtime/cli.mjs" "$scratch/test.sqlite" package-import
 if($LASTEXITCODE){throw 'Packaged ZIP import smoke test failed'}
 if(($result | ConvertFrom-Json).count -ne 10){throw 'Unexpected import count'}
} finally { $env:SAEED_PYTHON=$oldPython; Remove-Item -LiteralPath $scratch -Recurse -Force }
Set-Content -LiteralPath "$out/INTERNAL-CANDIDATE.txt" -Value 'NOT A FINAL RELEASE. Native UI, security, sync, installer and acceptance gates remain open.' -Encoding UTF8
Write-Output "Internal candidate only: $out"
