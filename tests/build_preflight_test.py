import importlib.util, unittest, os, tempfile
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('preflight',Path(__file__).resolve().parents[1]/'tools/build_preflight.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class PreflightTests(unittest.TestCase):
 def test_valid_identity(self): self.assertTrue(m.valid_identity('org.example.saeed',41,42,'a'*64))
 def test_placeholder_identity(self):
  with self.assertRaises(ValueError):m.valid_identity('org.saeedos.stage13',41,42,'a'*64)
 def test_version_monotonic(self):
  for new in (41,40,2100000001,True):
   with self.subTest(new=new),self.assertRaises(ValueError):m.valid_identity('org.example.saeed',41,new,'a'*64)
 def test_bad_cert(self):
  with self.assertRaises(ValueError):m.valid_identity('org.example.saeed',41,42,'not-a-fingerprint')
 def test_invalid_package(self):
  for pkg in ('bad','org..test','org.example/foo'):
   with self.subTest(pkg=pkg),self.assertRaises(ValueError):m.valid_identity(pkg,41,42,'a'*64)
 def test_sdk_missing(self):
  with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'ANDROID_SDK_ROOT':d}):self.assertFalse(m.sdk_info()['api35']);self.assertIsNone(m.sdk_info()['build_tools_35'])
 def test_sdk_partial(self):
  with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'ANDROID_SDK_ROOT':d}):
   p=Path(d)/'platforms/android-35';p.mkdir(parents=True);(p/'android.jar').touch();p=Path(d)/'build-tools/35.0.0';p.mkdir(parents=True);(p/'aapt').touch();self.assertTrue(m.sdk_info()['api35']);self.assertIsNone(m.sdk_info()['build_tools_35'])
 def test_sdk_detected_not_accepted(self):
  with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'ANDROID_SDK_ROOT':d}):
   p=Path(d)/'platforms/android-35';p.mkdir(parents=True);(p/'android.jar').touch();p=Path(d)/'build-tools/35.0.0';p.mkdir(parents=True)
   for f in ('aapt','apksigner','zipalign'):(p/f).touch()
   self.assertEqual(m.sdk_info()['build_tools_35'],str(p));self.assertFalse(m.inspect()['product_release_verified'])
if __name__=='__main__':unittest.main(verbosity=2)
