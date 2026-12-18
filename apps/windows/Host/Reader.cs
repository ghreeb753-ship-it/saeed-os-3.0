using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
namespace SAEED.Desktop;
public partial class MainWindow {
 WebView2? Reader;
 int readerGeneration, pendingEvents;
 bool fullscreen, fullscreenReader, readerReady;
 string readerMode="side", beforeReaderFull="side";
 ReaderLayout readerLayout=new();
 string ReaderLayoutPath=>Path.Combine(data,"reader-layout.v1.json");
 WindowStyle beforeStyle; WindowState beforeState; ResizeMode beforeResize;
 string? readerUrl;
 JsonElement readerSession;
 bool tracked;
 const string ReaderCsp="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts";
 async Task ShowReader(JsonElement data){
  if(pendingEvents>0)throw new InvalidOperationException("Reader saves pending");CloseReader(false);var gen=++readerGeneration;
  var bytes=Convert.FromBase64String(data.GetProperty("htmlBase64").GetString()!);if(bytes.Length>1048576)throw new InvalidOperationException();
  readerSession=data.GetProperty("session").Clone();tracked=data.GetProperty("tracked").GetBoolean();
  var last=data.GetProperty("lastPage");var title=data.GetProperty("title").GetString();
  readerUrl="https://lesson-"+Guid.NewGuid().ToString("N")+".saeed-reader.invalid/content.html";var url=readerUrl;
  var r=new WebView2();Reader=r;r.AcceleratorKeyPressed+=LayoutAccelerator;ReaderContent.Children.Add(r);ReaderTitle.Text=title;ReaderStatus.Text=tracked?"التقدم مرتبط بهذا الدرس":"ملف عادي — لا يوجد تتبع تلقائي";SetReaderMode(readerLayout.Mode);
  try{
   var env=await CoreWebView2Environment.CreateAsync(BundledWebView2,Path.Combine(this.data,"reader-webview"));
   await r.EnsureCoreWebView2Async(env);if(gen!=readerGeneration||Reader!=r)return;
   var web=r.CoreWebView2;web.Settings.AreHostObjectsAllowed=false;web.Settings.AreDevToolsEnabled=false;web.Settings.AreDefaultContextMenusEnabled=false;web.Settings.AreBrowserAcceleratorKeysEnabled=false;web.Settings.IsPasswordAutosaveEnabled=false;web.Settings.IsGeneralAutofillEnabled=false;web.Settings.IsWebMessageEnabled=tracked;
   bool started=false;web.NavigationStarting+=(_,a)=>{if(a.Uri!=url||started)a.Cancel=true;else started=true;};web.FrameNavigationStarting+=(_,a)=>a.Cancel=true;web.NewWindowRequested+=(_,a)=>a.Handled=true;web.PermissionRequested+=(_,a)=>a.State=CoreWebView2PermissionState.Deny;web.DownloadStarting+=(_,a)=>a.Cancel=true;
   web.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
   web.WebResourceRequested+=(_,a)=>{if(a.Request.Uri==url&&a.Request.Method=="GET")a.Response=env.CreateWebResourceResponse(new MemoryStream(bytes,false),200,"OK","Content-Type: text/html; charset=utf-8\r\nContent-Security-Policy: "+ReaderCsp+"\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");else a.Response=env.CreateWebResourceResponse(null,403,"Blocked","");};
   if(tracked){
    // The native session identity never comes from the document. Only two page actions are accepted.
    var bootstrap="Object.defineProperty(window,'__SAEED_RESUME_PAGE__',{value:"+last.GetRawText()+",writable:false,configurable:false});Object.defineProperty(window,'__SAEED_READER_SEND__',{value:function(s){if(typeof s==='string'&&s.length<=4096)window.chrome.webview.postMessage(s);},writable:false,configurable:false});";
    await web.AddScriptToExecuteOnDocumentCreatedAsync(bootstrap);
    web.WebMessageReceived+=async(_,e)=>{if(gen!=readerGeneration||!readerReady||e.Source!=url)return;string raw;try{raw=e.TryGetWebMessageAsString();if(raw.Length>4096)return;using var d=JsonDocument.Parse(raw);var m=d.RootElement;if(m.ValueKind!=JsonValueKind.Object||m.EnumerateObject().Count()!=3||m.GetProperty("v").GetInt32()!=1||m.GetProperty("kind").GetString() is not ("page.open" or "page.complete")||m.GetProperty("pageId").ValueKind!=JsonValueKind.String)return;}catch{return;}
     if(pendingEvents>=32){ReaderStatus.Text="طلبات كثيرة؛ أعد محاولة حفظ الصفحة";return;}pendingEvents++;var session=readerSession.Clone();await gate.WaitAsync();try{if(gen!=readerGeneration)return;using var m=JsonDocument.Parse(raw);var result=await RunCommand("reader-event",JsonSerializer.Serialize(new{session,message=m.RootElement}),12);if(gen!=readerGeneration)return;ReaderStatus.Text="آخر صفحة محفوظة: "+result.GetProperty("lastPage").GetString();}catch{if(gen==readerGeneration)ReaderStatus.Text="تعذر حفظ التقدم — أعد فتح الدرس أو حاول مجددًا";}finally{pendingEvents--;gate.Release();}};
   }
   if(gen!=readerGeneration)return;readerReady=true;web.Navigate(url);
  }catch{if(gen==readerGeneration)CloseReader(false);throw;}
 }
 static GridLength Stars(double value)=>new(value,GridUnitType.Star);
 void RememberReaderLayout(){if(!readerLayout.Save(ReaderLayoutPath)&&Reader!=null)ReaderStatus.Text="تعذر حفظ إعداد العرض؛ المحتوى والتقدم غير متأثرين";}
 void SaveReaderSplit(){
  if(Reader==null||readerMode is not ("side" or "stacked"))return;
  var stacked=readerMode=="stacked";
  double a=stacked?ShellRow.ActualHeight:ShellColumn.ActualWidth,b=stacked?ReaderRow.ActualHeight:ReaderColumn.ActualWidth;
  if(a+b<=0)return;
  var share=ReaderLayout.SafeShare(b/(a+b));
  if(stacked){readerLayout.StackedShare=share;ShellRow.Height=Stars(1-share);ReaderRow.Height=Stars(share);}
  else{readerLayout.SideShare=share;ShellColumn.Width=Stars(1-share);ReaderColumn.Width=Stars(share);}
  RememberReaderLayout();
 }
 void ReaderDividerCompleted(object s,DragCompletedEventArgs e){if(!e.Canceled)SaveReaderSplit();}
 void ReaderDividerKeyUp(object s,KeyEventArgs e){if(e.Key is Key.Left or Key.Right or Key.Up or Key.Down)SaveReaderSplit();}
 void SetWindowFullscreen(bool value,bool forReader=false){
  if(value==fullscreen)return;
  if(value){beforeStyle=WindowStyle;beforeResize=ResizeMode;beforeState=WindowState;WindowState=WindowState.Normal;WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;WindowState=WindowState.Maximized;fullscreen=true;fullscreenReader=forReader;}
  else{WindowState=WindowState.Normal;WindowStyle=beforeStyle;ResizeMode=beforeResize;WindowState=beforeState;fullscreen=false;fullscreenReader=false;}
 }
 void NotifyLayout(){
  try{Shell.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new{kind="layout.changed",readerOpen=Reader!=null,readerHidden=Reader!=null&&readerMode=="workspace",workspaceFull=fullscreen&&!fullscreenReader}));}catch{}
 }
 void ArrangeWorkspace(string mode){
  // Always reset both axes before applying a layout; no stale minimum sizes on a collapsed panel.
  ShellColumn.MinWidth=0;ReaderColumn.MinWidth=0;ShellRow.MinHeight=0;ReaderRow.MinHeight=0;
  ShellColumn.Width=Stars(1);DividerColumn.Width=new GridLength(0);ReaderColumn.Width=new GridLength(0);
  ShellRow.Height=Stars(1);DividerRow.Height=new GridLength(0);ReaderRow.Height=new GridLength(0);
  Grid.SetRow(Shell,0);Grid.SetColumn(Shell,0);
  Grid.SetRow(ReaderPanel,0);Grid.SetColumn(ReaderPanel,0);
  Grid.SetRow(ReaderDivider,0);Grid.SetColumn(ReaderDivider,0);
  bool split=mode is "side" or "stacked",workspace=mode=="workspace";
  Shell.Visibility=(workspace||split)?Visibility.Visible:Visibility.Collapsed;
  ReaderPanel.Visibility=workspace?Visibility.Collapsed:Visibility.Visible;
  ReaderDivider.Visibility=split?Visibility.Visible:Visibility.Collapsed;
  if(mode=="side"){
   var share=readerLayout.SideShare;ShellColumn.Width=Stars(1-share);ReaderColumn.Width=Stars(share);DividerColumn.Width=new GridLength(8);
   ShellColumn.MinWidth=176;ReaderColumn.MinWidth=176;
   Grid.SetColumn(ReaderPanel,2);Grid.SetColumn(ReaderDivider,1);ReaderDivider.ResizeDirection=GridResizeDirection.Columns;ReaderDivider.Width=8;ReaderDivider.Height=double.NaN;ReaderDivider.Cursor=Cursors.SizeWE;
  }else if(mode=="stacked"){
   var share=readerLayout.StackedShare;ShellRow.Height=Stars(1-share);ReaderRow.Height=Stars(share);DividerRow.Height=new GridLength(8);
   ShellRow.MinHeight=112;ReaderRow.MinHeight=112;
   Grid.SetRow(ReaderPanel,2);Grid.SetRow(ReaderDivider,1);ReaderDivider.ResizeDirection=GridResizeDirection.Rows;ReaderDivider.Width=double.NaN;ReaderDivider.Height=8;ReaderDivider.Cursor=Cursors.SizeNS;
  }
  ReaderToolbar.Visibility=mode=="full"?Visibility.Collapsed:Visibility.Visible;
  ReaderStatus.Visibility=mode=="full"?Visibility.Collapsed:Visibility.Visible;
 }
 void SetReaderMode(string mode){
  if(Reader==null||mode is not ("side" or "stacked" or "reading" or "full" or "workspace"))return;
  if(mode==readerMode&&ReaderPanel.Visibility==Visibility.Visible&&!fullscreen&&mode!="workspace"&&mode!="full")return;
  if(mode=="full"){if(!fullscreenReader){beforeReaderFull=readerMode=="workspace"?readerLayout.Mode:readerMode;if(fullscreen)SetWindowFullscreen(false);SetWindowFullscreen(true,true);}}
  else if(fullscreen)SetWindowFullscreen(false);
  readerMode=mode;ArrangeWorkspace(mode);
  if(mode is "side" or "stacked" or "reading"){readerLayout.Mode=mode;RememberReaderLayout();}
  NotifyLayout();
 }
 void ToggleReaderFullscreen(){if(fullscreen&&fullscreenReader)SetReaderMode(beforeReaderFull);else SetReaderMode("full");}
 void ToggleWorkspaceFullscreen(){
  if(Reader!=null&&readerMode!="workspace")SetReaderMode("workspace");
  SetWindowFullscreen(!fullscreen);NotifyLayout();
 }
 void HandleWorkspaceAction(string action){
  if(action=="fullscreen")ToggleWorkspaceFullscreen();
  else if(action=="restore-reader"&&Reader!=null&&readerMode=="workspace")SetReaderMode(readerLayout.Mode);
  else if(action=="state")NotifyLayout();
 }
 void CloseReader(bool notify=true){
  readerGeneration++;readerReady=false;readerUrl=null;
  if(fullscreen&&fullscreenReader)SetWindowFullscreen(false);
  var r=Reader;Reader=null;
  if(r!=null){r.AcceleratorKeyPressed-=LayoutAccelerator;ReaderContent.Children.Remove(r);r.Dispose();}
  readerMode="workspace";ArrangeWorkspace("workspace");NotifyLayout();
  if(notify)try{Shell.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"reader.closed\"}");}catch{}
 }
 bool HandleLayoutKey(Key key){
  if(key==Key.F11){if(Reader!=null&&readerMode!="workspace")ToggleReaderFullscreen();else ToggleWorkspaceFullscreen();return true;}
  if(key==Key.Escape&&fullscreen){if(fullscreenReader&&Reader!=null)SetReaderMode(beforeReaderFull);else{SetWindowFullscreen(false);NotifyLayout();}return true;}
  return false;
 }
 void ReaderKeys(object sender,KeyEventArgs e){if(e.IsRepeat&&e.Key==Key.F11){e.Handled=true;return;}if(HandleLayoutKey(e.Key))e.Handled=true;}
 // WebView2 hosts a native child window; handle accelerator keys as well as WPF-routed keys.
 void LayoutAccelerator(object? sender,CoreWebView2AcceleratorKeyPressedEventArgs e){
  if(e.KeyEventKind is not (CoreWebView2KeyEventKind.KeyDown or CoreWebView2KeyEventKind.SystemKeyDown))return;
  var key=e.VirtualKey==0x7A?Key.F11:e.VirtualKey==0x1B?Key.Escape:Key.None;
  if(key==Key.None||(key==Key.Escape&&!fullscreen))return;
  e.Handled=true;if(e.PhysicalKeyStatus.WasKeyDown)return;
  Dispatcher.BeginInvoke(new Action(()=>HandleLayoutKey(key)));
 }
 void CloseReaderClick(object s,RoutedEventArgs e){if(pendingEvents>0){ReaderStatus.Text="جارٍ حفظ التقدم؛ حاول الإغلاق مجددًا";return;}CloseReader();}
 void PreviewClick(object s,RoutedEventArgs e)=>SetReaderMode("side");
 void StackedClick(object s,RoutedEventArgs e)=>SetReaderMode("stacked");
 void ReadingClick(object s,RoutedEventArgs e)=>SetReaderMode("reading");
 void HideReaderClick(object s,RoutedEventArgs e)=>SetReaderMode("workspace");
 void FullClick(object s,RoutedEventArgs e)=>SetReaderMode("full");
 void ZoomIn(object s,RoutedEventArgs e){if(Reader!=null)Reader.ZoomFactor=Math.Min(3,Reader.ZoomFactor+.1);}void ZoomOut(object s,RoutedEventArgs e){if(Reader!=null)Reader.ZoomFactor=Math.Max(.5,Reader.ZoomFactor-.1);}void ZoomReset(object s,RoutedEventArgs e){if(Reader!=null)Reader.ZoomFactor=1;}
}
