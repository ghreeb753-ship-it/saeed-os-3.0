using System.ComponentModel;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

namespace SAEED.Desktop;

// Native-only session dialog. The WebView receives neither the pairing secret
// nor the private key. No unattended server or persistent credential file.
internal sealed class SyncWindow : Window {
 readonly string appRoot, dbPath;
 readonly CancellationTokenSource lifetime=new();
 readonly DispatcherTimer timer=new(){Interval=TimeSpan.FromSeconds(1)};
 readonly TextBlock status=new(){TextWrapping=TextWrapping.Wrap,Foreground=Brushes.White};
 readonly TextBox device=new(){IsReadOnly=true,FlowDirection=FlowDirection.LeftToRight};
 readonly ComboBox address=new(){FlowDirection=FlowDirection.LeftToRight};
 readonly TextBox port=new(){Text="29433",FlowDirection=FlowDirection.LeftToRight};
 readonly TextBox peer=new(){MaxLength=36,FlowDirection=FlowDirection.LeftToRight};
 readonly TextBox pairing=new(){IsReadOnly=true,AcceptsReturn=true,TextWrapping=TextWrapping.Wrap,FlowDirection=FlowDirection.LeftToRight,MinHeight=120,MaxHeight=220,VerticalScrollBarVisibility=ScrollBarVisibility.Auto};
 readonly Button start=new(){Content="بدء جلسة محلية",IsEnabled=false,Padding=new Thickness(12,8,12,8)};
 readonly Button stop=new(){Content="إيقاف الجلسة",IsEnabled=false,Padding=new Thickness(12,8,12,8)};
 Process? worker;
 Task? stderrDrain;
 bool initializing=true,busy,closing,allowClose;
 DateTime expires;
 string? localDeviceId;

 internal SyncWindow(string root,string databasePath){
  appRoot=root;dbPath=databasePath;Title="SAEED Sync — جلسة محلية";Width=620;Height=740;MinWidth=480;MinHeight=500;
  WindowStartupLocation=WindowStartupLocation.CenterOwner;Background=new SolidColorBrush(Color.FromRgb(16,16,19));FlowDirection=FlowDirection.RightToLeft;
  var stack=new StackPanel{Margin=new Thickness(20)};var scroll=new ScrollViewer{Content=stack,VerticalScrollBarVisibility=ScrollBarVisibility.Auto};
  Content=scroll;
  stack.Children.Add(new TextBlock{Text="المزامنة المحلية",FontSize=24,FontWeight=FontWeights.SemiBold,Foreground=new SolidColorBrush(Color.FromRgb(255,83,102)),Margin=new Thickness(0,0,0,8)});
  stack.Children.Add(new TextBlock{Text="جلسة يدوية مؤقتة على الشبكة الخاصة. يحتاج الهاتف إلى عميل متوافق؛ لا يُعد فتح الخادم اختبارًا للاتصال بين الجهازين.",Foreground=Brushes.LightGray,TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,0,0,12)});
  AddField(stack,"معرف هذا الكمبيوتر",device);AddField(stack,"عنوان IPv4 المحلي",address);AddField(stack,"المنفذ",port);AddField(stack,"معرف الجهاز الآخر (UUID)",peer);
  var controls=new WrapPanel{Margin=new Thickness(0,12,0,12)};controls.Children.Add(start);controls.Children.Add(stop);stack.Children.Add(controls);stack.Children.Add(status);
  AddField(stack,"بيانات الاقتران المؤقتة — انسخها فقط إلى الجهاز الذي تثق به",pairing);
  stack.Children.Add(new TextBlock{Text="تحتوي بيانات الاقتران على سر مؤقت. لا ترسلها إلى المحادثات أو تحفظها في مستودع. تنتهي الجلسة بعد عشر دقائق أو عند إغلاق النافذة.",Foreground=Brushes.LightGray,TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,6,0,0)});
  foreach(var ip in PrivateAddresses())address.Items.Add(ip);if(address.Items.Count>0)address.SelectedIndex=0;
  start.Click+=async(_,_)=>await StartAsync();stop.Click+=async(_,_)=>await StopAsync();
  Loaded+=async(_,_)=>await InitializeAsync();Closing+=OnClosing;
  Closed+=(_,_)=>{timer.Stop();lifetime.Cancel();KillWorker();lifetime.Dispose();};
  timer.Tick+=(_,_)=>{if(worker==null||busy)return;try{if(worker.HasExited){pairing.Clear();status.Text="انتهت الجلسة أو توقف الخادم.";KillWorker();RefreshControls();}
   else {var remaining=expires-DateTime.UtcNow;status.Text=remaining.TotalSeconds>0?$"الخادم يعمل على الشبكة الخاصة — المتبقي {(int)remaining.TotalMinutes:D2}:{remaining.Seconds:D2}":"انتهت صلاحية الجلسة؛ انتظر الإيقاف.";}}catch{pairing.Clear();KillWorker();RefreshControls();}};
 }
 static void AddField(Panel parent,string label,FrameworkElement input){parent.Children.Add(new TextBlock{Text=label,Foreground=Brushes.White,TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,10,0,4)});input.Margin=new Thickness(0,0,0,4);parent.Children.Add(input);}
 static bool PrivateIPv4(IPAddress ip){if(ip.AddressFamily!=AddressFamily.InterNetwork)return false;var b=ip.GetAddressBytes();return b[0]==10||b[0]==192&&b[1]==168||b[0]==172&&b[1]>=16&&b[1]<=31||b[0]==169&&b[1]==254;}
 static IEnumerable<string> PrivateAddresses()=>NetworkInterface.GetAllNetworkInterfaces().Where(n=>n.OperationalStatus==OperationalStatus.Up).SelectMany(n=>n.GetIPProperties().UnicastAddresses).Select(a=>a.Address).Where(PrivateIPv4).Select(a=>a.ToString()).Distinct().OrderBy(s=>s);
 ProcessStartInfo Node(string mode){
  var i=new ProcessStartInfo{FileName=Path.Combine(appRoot,"runtime","node.exe"),UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardInputEncoding=new UTF8Encoding(false),StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
  i.ArgumentList.Add(Path.Combine(appRoot,"apps","windows","runtime","sync-host.mjs"));i.ArgumentList.Add(mode);i.ArgumentList.Add(dbPath);return i;
 }
 void RefreshControls(){bool active=worker!=null;start.IsEnabled=!initializing&&!busy&&!closing&&!active&&localDeviceId!=null&&address.Items.Count>0;stop.IsEnabled=active&&!busy&&!closing;address.IsEnabled=!active&&!busy;port.IsEnabled=!active&&!busy;peer.IsEnabled=!active&&!busy;}
 async Task InitializeAsync(){
  try{
   status.Text="جارٍ قراءة معرف الجهاز المحلي…";
   using var p=Process.Start(Node("identity"))??throw new InvalidOperationException();
   using var timeout=CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);timeout.CancelAfter(TimeSpan.FromSeconds(12));
   try{p.StandardInput.Close();var output=p.StandardOutput.ReadToEndAsync(timeout.Token);var errors=p.StandardError.ReadToEndAsync(timeout.Token);await p.WaitForExitAsync(timeout.Token);await errors;var s=await output;
    if(p.ExitCode!=0||s.Length>4096)throw new InvalidOperationException();using var json=JsonDocument.Parse(s);
    if(!Guid.TryParseExact(json.RootElement.GetProperty("deviceId").GetString(),"D",out var id))throw new InvalidOperationException();localDeviceId=id.ToString("D");device.Text=localDeviceId;
    status.Text=address.Items.Count==0?"اتصل بشبكة Wi-Fi أو نقطة اتصال خاصة أولًا.":"جاهز لبدء جلسة مؤقتة.";
   }catch{if(!p.HasExited)p.Kill(true);throw;}
  }catch{if(!closing)status.Text="تعذر قراءة هوية الجهاز أو تشغيل محرك المزامنة.";}
  finally{initializing=false;RefreshControls();}
 }
 async Task StartAsync(){
  if(busy||worker!=null||closing||localDeviceId==null)return;
  if(address.SelectedItem is not string host||!IPAddress.TryParse(host,out var ip)||!PrivateIPv4(ip)||!PrivateAddresses().Contains(host)||
     !int.TryParse(port.Text,NumberStyles.None,CultureInfo.InvariantCulture,out int number)||number<1024||number>65535||
     !Guid.TryParseExact(peer.Text.Trim(),"D",out var other)||other.ToString("D")==localDeviceId){
    status.Text="تحقق من عنوان الشبكة والمنفذ ومعرف الجهاز الآخر.";return;}
  busy=true;pairing.Clear();RefreshControls();status.Text="جارٍ بدء خادم TLS مؤقت…";
  try{
   var now=DateTime.UtcNow;expires=now.AddMinutes(10);string expiry=expires.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'",CultureInfo.InvariantCulture);
   using var key=RSA.Create(2048);var request=new CertificateRequest("CN=SAEED OS Local Session",key,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
   var san=new SubjectAlternativeNameBuilder();san.AddIpAddress(ip);request.CertificateExtensions.Add(san.Build());
   request.CertificateExtensions.Add(new X509BasicConstraintsExtension(false,false,0,true));
   request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature|X509KeyUsageFlags.KeyEncipherment,true));
   var oids=new OidCollection();oids.Add(new Oid("1.3.6.1.5.5.7.3.1"));request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(oids,false));
   using var cert=request.CreateSelfSigned(now.AddMinutes(-1),expires.AddMinutes(1));
   string certificatePem=cert.ExportCertificatePem(),privateKeyPem=key.ExportPkcs8PrivateKeyPem(),fingerprint=Convert.ToHexString(SHA256.HashData(cert.RawData)).ToLowerInvariant();
   string secret=Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant(),peerId=other.ToString("D");
   using var timeout=CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);timeout.CancelAfter(TimeSpan.FromSeconds(20));
   var p=Process.Start(Node("serve"))??throw new InvalidOperationException();worker=p;stderrDrain=p.StandardError.ReadToEndAsync();
   // Do not pass secrets in process arguments, save to a file or forward to WebView.
   string config=JsonSerializer.Serialize(new{host,port=number,peerId,secret,certificatePem,privateKeyPem,expiresAt=expiry});
   await p.StandardInput.WriteLineAsync(config.AsMemory(),timeout.Token);await p.StandardInput.FlushAsync(timeout.Token);
   string? line=await p.StandardOutput.ReadLineAsync(timeout.Token);if(line==null||line.Length>4096||p.HasExited)throw new InvalidOperationException();
   using var json=JsonDocument.Parse(line);var r=json.RootElement;
   if(!r.GetProperty("ready").GetBoolean()||r.GetProperty("deviceId").GetString()!=localDeviceId||r.GetProperty("host").GetString()!=host||r.GetProperty("port").GetInt32()!=number||r.GetProperty("certificateSha256").GetString()!=fingerprint||r.GetProperty("expiresAt").GetString()!=expiry)throw new InvalidOperationException();
   pairing.Text=JsonSerializer.Serialize(new{format="saeed.local-pairing",version=1,host,port=number,serverId=localDeviceId,peerId,secret,certificatePem,certificateSha256=fingerprint,expiresAt=expiry},new JsonSerializerOptions{WriteIndented=true});
   status.Text="الخادم يعمل. بانتظار اتصال الجهاز الموثوق.";timer.Start();
  }catch{await StopWorkerAsync();pairing.Clear();if(!closing)status.Text="تعذر بدء الجلسة؛ تحقق من عنوان الشبكة والمنفذ وتبعيات التشغيل.";}
  finally{busy=false;RefreshControls();}
 }
 async Task StopAsync(){if(busy)return;busy=true;RefreshControls();await StopWorkerAsync();pairing.Clear();status.Text="توقفت الجلسة المحلية.";busy=false;RefreshControls();}
 async Task StopWorkerAsync(){
  timer.Stop();var p=worker;worker=null;var drain=stderrDrain;stderrDrain=null;if(p==null)return;
  try{p.StandardInput.Close();using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(5));await p.WaitForExitAsync(timeout.Token);}
  catch{try{if(!p.HasExited)p.Kill(true);}catch{}}
  finally{try{if(drain!=null&&drain.IsCompleted)await drain;}catch{}p.Dispose();}
 }
 void KillWorker(){var p=worker;worker=null;stderrDrain=null;if(p!=null){try{p.StandardInput.Close();if(!p.HasExited)p.Kill(true);}catch{}p.Dispose();}}
 async void OnClosing(object? sender,CancelEventArgs e){if(allowClose)return;e.Cancel=true;if(closing)return;closing=true;lifetime.Cancel();RefreshControls();pairing.Clear();await StopWorkerAsync();allowClose=true;Close();}
}
