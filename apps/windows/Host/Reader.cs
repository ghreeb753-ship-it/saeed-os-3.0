using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
namespace SAEED.Desktop;
public partial class MainWindow {
 WebView2? Reader;
 int readerGeneration, pendingEvents;
 bool fullscreen, readerReady;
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
  var r=new WebView2();Reader=r;ReaderContent.Children.Add(r);ReaderTitle.Text=title;ReaderStatus.Text=tracked?"التقدم مرتبط بهذا الدرس":"ملف عادي — لا يوجد تتبع تلقائي";SetReaderMode("preview");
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
 void SetReaderMode(string mode){if(Reader==null)return;if(fullscreen&&mode!="full"){WindowStyle=beforeStyle;ResizeMode=beforeResize;WindowState=beforeState;fullscreen=false;}
  if(mode=="full"&&!fullscreen){beforeStyle=WindowStyle;beforeResize=ResizeMode;beforeState=WindowState;WindowState=WindowState.Normal;WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;WindowState=WindowState.Maximized;fullscreen=true;}
  bool preview=mode=="preview";Shell.Visibility=preview?Visibility.Visible:Visibility.Collapsed;ShellColumn.Width=preview?new GridLength(1,GridUnitType.Star):new GridLength(0);DividerColumn.Width=new GridLength(preview?6:0);ReaderDivider.Visibility=preview?Visibility.Visible:Visibility.Collapsed;ReaderColumn.Width=new GridLength(1,GridUnitType.Star);ReaderPanel.Visibility=Visibility.Visible;ReaderToolbar.Visibility=fullscreen?Visibility.Collapsed:Visibility.Visible;ReaderStatus.Visibility=fullscreen?Visibility.Collapsed:Visibility.Visible;
 }
 void CloseReader(bool notify=true){readerGeneration++;readerReady=false;readerUrl=null;if(fullscreen){SetReaderMode("reading");}var r=Reader;Reader=null;if(r!=null){ReaderContent.Children.Remove(r);r.Dispose();}ReaderPanel.Visibility=Visibility.Collapsed;ReaderDivider.Visibility=Visibility.Collapsed;DividerColumn.Width=new GridLength(0);ReaderColumn.Width=new GridLength(0);ShellColumn.Width=new GridLength(1,GridUnitType.Star);Shell.Visibility=Visibility.Visible;if(notify)try{Shell.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"reader.closed\"}");}catch{} }
 void ReaderKeys(object sender,KeyEventArgs e){if(Reader==null)return;if(e.Key==Key.F11){SetReaderMode(fullscreen?"reading":"full");e.Handled=true;}else if(e.Key==Key.Escape&&fullscreen){SetReaderMode("reading");e.Handled=true;}}
 void CloseReaderClick(object s,RoutedEventArgs e){if(pendingEvents>0){ReaderStatus.Text="جارٍ حفظ التقدم؛ حاول الإغلاق مجددًا";return;}CloseReader();}void PreviewClick(object s,RoutedEventArgs e)=>SetReaderMode("preview");void ReadingClick(object s,RoutedEventArgs e)=>SetReaderMode("reading");void FullClick(object s,RoutedEventArgs e)=>SetReaderMode("full");
 void ZoomIn(object s,RoutedEventArgs e){if(Reader!=null)Reader.ZoomFactor=Math.Min(3,Reader.ZoomFactor+.1);}void ZoomOut(object s,RoutedEventArgs e){if(Reader!=null)Reader.ZoomFactor=Math.Max(.5,Reader.ZoomFactor-.1);}void ZoomReset(object s,RoutedEventArgs e){if(Reader!=null)Reader.ZoomFactor=1;}
}
