"""Explicit development-only build. Never sign or install; no legacy package replacement."""
import argparse, os, shutil, subprocess, sys
from pathlib import Path
from build_preflight import ROOT, inspect

def main():
    p=argparse.ArgumentParser();p.add_argument('--internal-only',action='store_true',required=True);p.add_argument('--output',required=True,type=Path);a=p.parse_args()
    out=a.output.resolve()
    if out.exists():raise SystemExit('Choose a new output path')
    if out.suffix.lower()!='.apk' or 'internal' not in out.name.lower():raise SystemExit('Output must explicitly be named internal candidate APK')
    r=inspect()
    if not r['android_prerequisites_detected']:raise SystemExit('Android SDK/Gradle/JDK/Node prerequisites missing. No build performed.')
    env=dict(os.environ);env['ANDROID_HOME']=r['sdk']['root'];env['ANDROID_SDK_ROOT']=r['sdk']['root']
    cmd=[r['tools']['gradle'],'--no-daemon','-PsaeedApplicationId=org.saeedos.stage13','-PsaeedVersionCode=42',f'-PsaeedPython={sys.executable}',':app:assembleRelease']
    subprocess.run(cmd,cwd=ROOT/'apps/android',env=env,check=True)
    apk=ROOT/'apps/android/app/build/outputs/apk/release/app-release-unsigned.apk'
    if not apk.is_file():raise SystemExit('Unsigned output missing')
    out.parent.mkdir(parents=True,exist_ok=True)
    with apk.open('rb') as src,out.open('xb') as dest:shutil.copyfileobj(src,dest)
    print('Internal unsigned candidate only. Do not install over old application:',out)
if __name__=='__main__':main()
