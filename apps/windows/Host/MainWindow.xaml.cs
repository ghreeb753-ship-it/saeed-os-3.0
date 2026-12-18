using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
namespace SAEED.Desktop;
public partial class MainWindow : Window {
 const string Origin="https://saeed-shell.example/index.html";
 readonly string root=Path.Combine(AppContext.BaseDirectory,"saeed-app");
 readonly string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SAEED OS","3.0");
 readonly SemaphoreSlim gate=new(1,1);
 // Prefer the supplied offline fixed runtime; retain installed runtime support for development.
 string? BundledWebView2 => File.Exists(Path.Combine(root,"runtime","webview2","msedgewebview2.exe")) ? Path.Combine(root,"runtime","webview2") : null;
 public MainWindow(){InitializeComponent();Loaded+=Start;Closed+=(_,_)=>{Reader?.Dispose();Shell.Dispose();};PreviewKeyDown+=ReaderKeys;}
 async void Start(object sender,RoutedEventArgs e){
  Loaded-=Start;
  try{
   Directory.CreateDirectory(data);readerLayout=ReaderLayout.Load(ReaderLayoutPath);
   var env=await CoreWebView2Environment.CreateAsync(BundledWebView2,Path.Combine(data,"webview"));
   await Shell.EnsureCoreWebView2Async(env);
   var web=Shell.CoreWebView2;Shell.PreviewKeyDown+=ReaderKeys;
   web.Settings.AreHostObjectsAllowed=false;web.Settings.AreDevToolsEnabled=false;web.Settings.AreDefaultContextMenusEnabled=false;
   web.SetVirtualHostNameToFolderMapping("saeed-shell.example",Path.Combine(root,"apps","desktop-ui","src"),CoreWebView2HostResourceAccessKind.Deny);
   web.NavigationStarting+=(_,a)=>{if(a.Uri!=Origin)a.Cancel=true;};
   web.FrameNavigationStarting+=(_,a)=>a.Cancel=true;
   web.NewWindowRequested+=(_,a)=>a.Handled=true;
   web.PermissionRequested+=(_,a)=>a.State=CoreWebView2PermissionState.Deny;
   web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
   web.WebResourceRequested+=(_,a)=>{if(!Uri.TryCreate(a.Request.Uri,UriKind.Absolute,out var u)||u.Scheme!="https"||u.Host!="saeed-shell.example")a.Response=env.CreateWebResourceResponse(null,403,"Blocked","");};
   web.WebMessageReceived+=Receive;
   web.Navigate(Origin);
  }catch(Exception){MessageBox.Show("تعذر تشغيل واجهة SAEED OS. تحقق من WebView2 وملفات البرنامج.","SAEED OS");}
 }
 async void Receive(object? sender,CoreWebView2WebMessageReceivedEventArgs e){
  if(e.Source!=Origin||e.WebMessageAsJson.Length>128000)return;
  int id; string? payload=null; string operation="study"; bool pickFile=false,pickHtml=false,openReader=false,workPicker=false,packagePicker=false,backupPicker=false; string? parentId=null;
  try{using var d=JsonDocument.Parse(e.WebMessageAsJson);var x=d.RootElement;if(x.ValueKind!=JsonValueKind.Object||x.GetProperty("v").GetInt32()!=1)return;var kind=x.GetProperty("kind").GetString();id=x.GetProperty("id").GetInt32();if(id<1)return;if(kind=="sync.open"&&x.EnumerateObject().Count()==3){if(pendingEvents>0||!await gate.WaitAsync(0)){Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=false}));return;}try{var meta=await RunCommand("sync-status","{}",15);var window=new SyncWindow(root,data,meta.GetProperty("deviceId").GetString()!,RunCommand){Owner=this};window.ShowDialog();Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true}));}catch{Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=false}));}finally{gate.Release();}return;}else if(kind=="workspace.mode"&&x.EnumerateObject().Count()==4){var body=x.GetProperty("body");if(body.ValueKind!=JsonValueKind.Object||body.EnumerateObject().Count()!=1)return;var action=body.GetProperty("action").GetString();if(action is not ("fullscreen" or "restore-reader" or "state"))return;HandleWorkspaceAction(action);Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true}));return;}else if(kind=="today.read"&&x.EnumerateObject().Count()==3){}else if((kind=="study.command"||kind=="calendar.command"||kind=="works.command"||kind=="personal.command"||kind=="integration.command")&&x.EnumerateObject().Count()==4){operation=kind=="calendar.command"?"calendar":kind=="works.command"?"works":kind=="personal.command"?"personal":kind=="integration.command"?"integration":"study";var body=x.GetProperty("body");if(body.ValueKind!=JsonValueKind.Object)return;payload=body.GetRawText();}else if(kind=="package.pick"&&x.EnumerateObject().Count()==4){var body=x.GetProperty("body");if(body.ValueKind!=JsonValueKind.Object)return;var mode=body.GetProperty("mode").GetString();if(mode!="general"&&mode!="study")return;if(mode=="study"){var parent=body.GetProperty("currentContainerId");if(parent.ValueKind!=JsonValueKind.Null&&!Guid.TryParseExact(parent.GetString(),"D",out _))return;}packagePicker=true;operation="package-import";payload=body.GetRawText();}else if(kind=="backup.pick"&&x.EnumerateObject().Count()==4){var body=x.GetProperty("body");var a=body.GetProperty("action").GetString();if(a!="create"&&a!="verify"&&a!="restore")return;backupPicker=true;operation=a=="create"?"backup-create":a=="restore"?"backup-restore":"backup-verify";}else if(kind=="works.file"&&x.EnumerateObject().Count()==4){var body=x.GetProperty("body");if(body.ValueKind!=JsonValueKind.Object)return;var a=body.GetProperty("action").GetString();if(a!="add"&&a!="revise"&&a!="export")return;if(!Guid.TryParseExact(body.GetProperty("ownerId").GetString(),"D",out _))return;string key=a=="add"?"parentId":a=="revise"?"id":"versionId";if(!Guid.TryParseExact(body.GetProperty(key).GetString(),"D",out _))return;if(a=="revise"&&body.GetProperty("version").GetInt32()<1)return;workPicker=true;operation="work-file";payload=body.GetRawText();}else if((kind=="study.pick-file"||kind=="study.pick-html")&&x.EnumerateObject().Count()==4){var body=x.GetProperty("body");if(body.ValueKind!=JsonValueKind.Object||body.EnumerateObject().Count()!=1)return;var parent=body.GetProperty("parentId");if(parent.ValueKind!=JsonValueKind.Null){parentId=parent.GetString();if(!Guid.TryParseExact(parentId,"D",out _))return;}pickFile=true;pickHtml=kind=="study.pick-html";}else if(kind=="reader.open"&&x.EnumerateObject().Count()==4){var body=x.GetProperty("body");if(body.ValueKind!=JsonValueKind.Object||body.EnumerateObject().Count()!=1||!Guid.TryParseExact(body.GetProperty("linkId").GetString(),"D",out _))return;openReader=true;operation="reader-open";payload=body.GetRawText();}else return;}catch{return;}
  if(!await gate.WaitAsync(0)){Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=false}));return;}
  try{
   if(pickFile){var dialog=new Microsoft.Win32.OpenFileDialog{Title="إضافة ملف إلى المجلد المفتوح",Multiselect=false,CheckFileExists=true,CheckPathExists=true,Filter=pickHtml?"HTML (*.html;*.htm)|*.html;*.htm":"All files (*.*)|*.*"};if(dialog.ShowDialog(this)!=true){Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true,data=new{cancelled=true}}));return;}operation=pickHtml?"study-html":"study-file";payload=JsonSerializer.Serialize(new{parentId,path=dialog.FileName});}
   if(packagePicker){var dialog=new Microsoft.Win32.OpenFileDialog{Title="SAEED package",Filter="SAEED (*.saeed;*.saeed.zip)|*.saeed;*.saeed.zip",CheckFileExists=true,Multiselect=false};if(dialog.ShowDialog(this)!=true){Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true,data=new{cancelled=true}}));return;}using var doc=JsonDocument.Parse(payload!);var c=doc.RootElement;var mode=c.GetProperty("mode").GetString();object context=mode=="study"?new{mode,currentContainerId=c.GetProperty("currentContainerId").GetString()}:new{mode};payload=JsonSerializer.Serialize(new{path=dialog.FileName,context,confirmUpdates=false});}
   if(backupPicker){var picker=new Microsoft.Win32.OpenFolderDialog{Title=operation=="backup-create"?"Select parent directory for new backup":"Select backup directory",Multiselect=false};if(picker.ShowDialog(this)!=true){Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true,data=new{cancelled=true}}));return;}var selected=operation=="backup-create"?Path.Combine(picker.FolderName,"SAEED-backup-"+Guid.NewGuid().ToString("N")):picker.FolderName;if(operation=="backup-restore"){var dest=new Microsoft.Win32.OpenFolderDialog{Title="Select parent directory for isolated restored copy",Multiselect=false};if(dest.ShowDialog(this)!=true){Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true,data=new{cancelled=true}}));return;}payload=JsonSerializer.Serialize(new{path=selected,destination=Path.Combine(dest.FolderName,"SAEED-restored-"+Guid.NewGuid().ToString("N"))});}else payload=JsonSerializer.Serialize(new{path=selected});}
   if(workPicker){using var doc=JsonDocument.Parse(payload!);var body=doc.RootElement;var a=body.GetProperty("action").GetString();string? selected=null;if(a=="export"){var save=new Microsoft.Win32.SaveFileDialog{Title="حفظ نسخة من الملف",OverwritePrompt=true,CheckPathExists=true};if(save.ShowDialog(this)==true)selected=save.FileName;}else{var file=new Microsoft.Win32.OpenFileDialog{Title="اختيار ملف العمل",CheckFileExists=true,CheckPathExists=true,Multiselect=false};if(file.ShowDialog(this)==true)selected=file.FileName;}if(selected==null){Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true,data=new{cancelled=true}}));return;}var args=new Dictionary<string,object?>{{"action",a},{"ownerId",body.GetProperty("ownerId").GetString()},{"path",selected}};if(a=="export")args["versionId"]=body.GetProperty("versionId").GetString();else if(a=="add")args["parentId"]=body.GetProperty("parentId").GetString();else{args["id"]=body.GetProperty("id").GetString();args["version"]=body.GetProperty("version").GetInt32();}payload=JsonSerializer.Serialize(args);}
   var result=await RunCommand(operation,payload,packagePicker||backupPicker?300:pickFile||workPicker||operation=="works"?120:operation=="reader-open"?60:15);
   if(openReader){await ShowReader(result);Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true,data=new{opened=true}}));}
   else Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=true,data=result}));
  }catch{try{Shell.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new{id,ok=false}));}catch{}}
  finally{gate.Release();}
 }
 async Task<JsonElement> RunCommand(string operation,string? payload,int seconds){
   var start=new ProcessStartInfo{FileName=Path.Combine(root,"runtime","node.exe"),UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardInputEncoding=new UTF8Encoding(false),StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
   var python=Path.Combine(root,"runtime","python","python.exe");
   if(File.Exists(python))start.Environment["SAEED_PYTHON"]=python;
   start.ArgumentList.Add(Path.Combine(root,"apps","windows","runtime","cli.mjs"));start.ArgumentList.Add(Path.Combine(data,"saeed.sqlite"));if(payload!=null)start.ArgumentList.Add(operation);
   using var p=Process.Start(start)??throw new InvalidOperationException();using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
   try{if(payload!=null)await p.StandardInput.WriteAsync(payload.AsMemory(),timeout.Token);p.StandardInput.Close();var stdout=p.StandardOutput.ReadToEndAsync(timeout.Token);var stderr=p.StandardError.ReadToEndAsync(timeout.Token);await p.WaitForExitAsync(timeout.Token);var json=await stdout;await stderr;if(p.ExitCode!=0||json.Length>(operation=="reader-open"?24_000_000:2_000_000))throw new InvalidOperationException();using var doc=JsonDocument.Parse(json);return doc.RootElement.Clone();}catch{if(!p.HasExited)p.Kill(true);throw;}
 }
}
