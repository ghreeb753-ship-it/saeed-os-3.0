using SAEED.Desktop;
static void Check(bool ok,string name){if(!ok)throw new Exception(name);Console.WriteLine("PASS "+name);}
var dir=Path.Combine(Path.GetTempPath(),"saeed-layout-"+Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(dir);
try{
 var file=Path.Combine(dir,"layout.json");
 var d=ReaderLayout.Load(file);
 Check(d.Mode=="side"&&d.SideShare==.5&&d.StackedShare==.5,"default side layout");
 var p=new ReaderLayout{Mode="stacked",SideShare=.65,StackedShare=.35};
 Check(p.Save(file),"atomic preference write");
 var q=ReaderLayout.Load(file);
 Check(q.Mode=="stacked"&&q.SideShare==.65&&q.StackedShare==.35,"mode and independent ratios survive reload");
 p.Mode="reading";p.SideShare=-50;p.StackedShare=55;Check(p.Save(file),"bounded save");
 q=ReaderLayout.Load(file);Check(q.Mode=="reading"&&q.SideShare==.25&&q.StackedShare==.75,"ratio clamps");
 File.WriteAllText(file,"{\"Version\":2,\"Mode\":\"reading\"}");Check(ReaderLayout.Load(file).Mode=="side","future version fallback");
 File.WriteAllText(file,"not json");Check(ReaderLayout.Load(file).Mode=="side","corrupt preference fallback");
 File.WriteAllText(file,new string('x',4097));Check(ReaderLayout.Load(file).Mode=="side","oversized preference fallback");
 Check(ReaderLayout.SafeShare(double.NaN)==.5&&ReaderLayout.SafeShare(double.PositiveInfinity)==.5,"nonfinite ratio fallback");
 Check(!p.Save(dir),"storage failure without replacing directory");
}finally{Directory.Delete(dir,true);}
