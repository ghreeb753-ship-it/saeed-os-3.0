using System.IO;
using System.Text.Json;
namespace SAEED.Desktop;

// Device-local preferences only; never changes lesson bytes, progress or synchronized data.
internal sealed class ReaderLayout {
 public ReaderLayout(){}
 public int Version { get; set; }=1;
 public string Mode { get; set; }="side";
 public double SideShare { get; set; }=.5;
 public double StackedShare { get; set; }=.5;
 public static double SafeShare(double value)=>double.IsFinite(value)?Math.Clamp(value,.25,.75):.5;
 public ReaderLayout Normalize(){
  if(Version!=1)return new ReaderLayout();
  if(Mode is not ("side" or "stacked" or "reading"))Mode="side";
  SideShare=SafeShare(SideShare);StackedShare=SafeShare(StackedShare);return this;
 }
 public static ReaderLayout Load(string file){
  try{var f=new FileInfo(file);if(!f.Exists||f.Length>4096)return new ReaderLayout();return (JsonSerializer.Deserialize<ReaderLayout>(File.ReadAllText(file))??new ReaderLayout()).Normalize();}catch{return new ReaderLayout();}
 }
 public bool Save(string file){
  string temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
  try{Normalize();Directory.CreateDirectory(Path.GetDirectoryName(file)!);File.WriteAllText(temp,JsonSerializer.Serialize(this));File.Move(temp,file,true);return true;}
  catch{return false;}finally{try{if(File.Exists(temp))File.Delete(temp);}catch{}}
 }
}
