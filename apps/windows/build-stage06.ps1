# Internal build only. Run on a Windows development machine, not the user's device.
param([Parameter(Mandatory=$true)][string]$NodeExe)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
Set-Location $root
npm run build
if ($LASTEXITCODE) { throw 'TypeScript build failed' }
$publish = Join-Path $root 'build/windows-stage06'
dotnet publish apps/windows/Host/SAEED.Desktop.csproj -c Release -r win-x64 --self-contained true -o $publish
if ($LASTEXITCODE) { throw 'WPF build failed' }
$app = Join-Path $publish 'saeed-app'
New-Item -ItemType Directory -Force "$app/apps/desktop-ui","$app/apps/windows","$app/packages/database","$app/runtime" | Out-Null
Copy-Item apps/desktop-ui/src "$app/apps/desktop-ui/src" -Recurse -Force
Copy-Item apps/windows/runtime "$app/apps/windows/runtime" -Recurse -Force
Copy-Item packages/database/migrations "$app/packages/database/migrations" -Recurse -Force
New-Item -ItemType Directory -Force "$app/packages/protocols" | Out-Null
Copy-Item packages/protocols/adapters "$app/packages/protocols/adapters" -Recurse -Force
Copy-Item dist "$app/dist" -Recurse -Force
Copy-Item package.json "$app/package.json" -Force
Copy-Item $NodeExe "$app/runtime/node.exe" -Force
Write-Output 'Internal build output; WebView2 Runtime and platform acceptance still required.'
