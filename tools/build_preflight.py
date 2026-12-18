"""Inspect build prerequisites without installing tools, touching user data, or issuing a release."""
import argparse, json, os, platform, re, shutil, subprocess, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]

def valid_identity(app_id, old_version, new_version, fingerprint):
    if not isinstance(app_id,str) or not re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+',app_id) or app_id=='org.saeedos.stage13':
        raise ValueError('Verified legacy package ID required; development ID not accepted')
    if type(old_version) is not int or type(new_version) is not int or not 0<old_version<new_version<=2100000000:
        raise ValueError('Version code must exceed the actual installed version')
    if not isinstance(fingerprint,str) or not re.fullmatch(r'[A-Fa-f0-9]{64}',fingerprint):
        raise ValueError('Public signing certificate SHA-256 required')
    return True

def tool(name):
    return shutil.which(name)

def sdk_info():
    raw=os.environ.get('ANDROID_SDK_ROOT') or os.environ.get('ANDROID_HOME')
    sdk=Path(raw).expanduser() if raw else Path.home()/'Android/Sdk'
    dirs=sorted((sdk/'build-tools').glob('*'))
    versions=[p for p in dirs if re.fullmatch(r'35\.\d+\.\d+',p.name)]
    names=('aapt','apksigner','zipalign')
    def exists(p,n): return any((p/(n+ext)).is_file() for ext in ('','.exe','.bat'))
    candidates=[p for p in versions if all(exists(p,n) for n in names)]
    return {'root':str(sdk),'api35':(sdk/'platforms/android-35/android.jar').is_file(),'build_tools_35':str(candidates[-1]) if candidates else None}

def inspect():
    tools={n:tool(n) for n in ('node','npm','tsc','java','javac','gradle','dotnet','pwsh','adb')}
    sdk=sdk_info()
    return {'host':platform.system(),'architecture':platform.machine(),'tools':tools,'sdk':sdk,
      'android_prerequisites_detected':all(tools[x] for x in ('node','npm','java','javac','gradle')) and sdk['api35'] and bool(sdk['build_tools_35']),
      'windows_prerequisites_detected':platform.system()=='Windows' and all(tools[x] for x in ('node','npm','dotnet')),
      'product_release_verified':False}

def main():
    p=argparse.ArgumentParser();p.add_argument('--require',choices=['android','windows']);a=p.parse_args()
    r=inspect();print(json.dumps(r,indent=2))
    return 1 if a.require and not r[a.require+'_prerequisites_detected'] else 0
if __name__=='__main__':sys.exit(main())
