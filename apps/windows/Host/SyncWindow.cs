using System.Diagnostics;
using System.IO;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace SAEED.Desktop;
internal sealed record DesktopPair(string PeerId,string Secret,string Cert,string Key);
internal static class PairProtection {
 [StructLayout(LayoutKind.Sequential)] struct Blob {public int Size;public IntPtr Data;}
 [DllImport("crypt32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CryptProtectData(ref Blob input,string? description,IntPtr entropy,IntPtr reserved,IntPtr prompt,int flags,out Blob output);
 [DllImport("crypt32.dll",SetLastError=true)] static extern bool CryptUnprotectData(ref Blob input,IntPtr description,IntPtr entropy,IntPtr reserved,IntPtr prompt,int flags,out Blob output);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr ptr);
 static byte[] Transform(byte[] value,bool encrypt){
  var input=new Blob{Size=value.Length,Data=Marshal.AllocHGlobal(value.Length)};Blob output=default;
  try{Marshal.Copy(value,0,input.Data,value.Length);bool ok=encrypt?CryptProtectData(ref input,"SAEED OS Local Sync",IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,1,out output):CryptUnprotectData(ref input,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,1,out output);if(!ok||output.Size<1||output.Size>128000)throw new InvalidOperationException("Pairing protection unavailable");var bytes=new byte[output.Size];Marshal.Copy(output.Data,bytes,0,bytes.Length);return bytes;}
  finally{if(output.Data!=IntPtr.Zero){Marshal.Copy(new byte[Math.Clamp(output.Size,0,128000)],0,output.Data,Math.Clamp(output.Size,0,128000));LocalFree(output.Data);}Marshal.Copy(new byte[value.Length],0,input.Data,value.Length);Marshal.FreeHGlobal(input.Data);}
 }
 public static DesktopPair? Read(string path){if(!File.Exists(path))return null;if(new FileInfo(path).Length>128000)throw new InvalidOperationException();var bytes=Transform(File.ReadAllBytes(path),false);try{return JsonSerializer.Deserialize<DesktopPair>(bytes)??throw new InvalidOperationException();}finally{CryptographicOperations.ZeroMemory(bytes);}}
 public static void Save(string path,DesktopPair pair){var plain=JsonSerializer.SerializeToUtf8Bytes(pair);string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";try{File.WriteAllBytes(temp,Transform(plain,true));File.Move(temp,path,true);}finally{CryptographicOperations.ZeroMemory(plain);if(File.Exists(temp))File.Delete(temp);}}
}
internal sealed class SyncWindow : Window {
 readonly string root,data,deviceId,path;readonly Func<string,string?,int,Task<JsonElement>> command;
 readonly TextBox peer=new(),host=new();readonly TextBlock status=new(){TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,10,0,10)};
 readonly Button start=new(){Content="بدء جلسة المزامنة"},offer=new(){Content="حفظ ملف الاقتران"},stop=new(){Content="إنهاء الاتصال"},forget=new(){Content="إلغاء الاقتران"};
 DesktopPair? pair;Process? process;bool busy;bool ready;
 const int Port=43627;
 public SyncWindow(string root,string data,string deviceId,Func<string,string?,int,Task<JsonElement>> command){
  this.root=root;this.data=data;this.deviceId=deviceId;this.command=command;path=Path.Combine(data,"sync-peer.dpapi");Title="SAEED Sync";Width=540;SizeToContent=SizeToContent.Height;MaxHeight=720;WindowStartupLocation=WindowStartupLocation.CenterOwner;ResizeMode=ResizeMode.NoResize;
  Background=new SolidColorBrush(Color.FromRgb(20,20,23));Foreground=Brushes.White;FlowDirection=FlowDirection.RightToLeft;
  var panel=new StackPanel{Margin=new Thickness(24)};Content=panel;
  panel.Children.Add(new TextBlock{Text="المزامنة المحلية الآمنة",FontSize=23,FontWeight=FontWeights.Bold,Foreground=new SolidColorBrush(Color.FromRgb(238,69,77))});
  panel.Children.Add(new TextBlock{Text="وصّل الكمبيوتر بشبكة الهاتف. أدخل معرف الهاتف مرة واحدة ثم ابدأ الجلسة. يعمل الاتصال فقط أثناء فتح هذه النافذة.",TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,12,0,14)});
  panel.Children.Add(new TextBlock{Text="معرف الهاتف (من شاشة المزامنة في Android)"});peer.FlowDirection=FlowDirection.LeftToRight;peer.Margin=new Thickness(0,5,0,14);panel.Children.Add(peer);
  panel.Children.Add(new TextBlock{Text="عنوان IPv4 للكمبيوتر على الشبكة المحلية"});host.FlowDirection=FlowDirection.LeftToRight;host.Margin=new Thickness(0,5,0,14);panel.Children.Add(host);
  var addresses=NetworkInterface.GetAllNetworkInterfaces().Where(n=>n.OperationalStatus==OperationalStatus.Up).SelectMany(n=>n.GetIPProperties().UnicastAddresses).Select(x=>x.Address.ToString()).Where(PrivateAddress).Distinct().ToArray();
  host.Text=addresses.FirstOrDefault(x=>x!="127.0.0.1")??"";panel.Children.Add(new TextBlock{Text="العناوين المتاحة: "+string.Join(" / ",addresses),TextWrapping=TextWrapping.Wrap});
  try{pair=PairProtection.Read(path);if(pair!=null)peer.Text=pair.PeerId;}catch{status.Text="تعذر فتح بيانات الاقتران المحمية. احذف الاقتران وأعد الإعداد.";}
  var buttons=new WrapPanel{Margin=new Thickness(0,16,0,0)};foreach(var b in new[]{start,offer,stop,forget}){b.Padding=new Thickness(12,8,12,8);b.Margin=new Thickness(3);buttons.Children.Add(b);}panel.Children.Add(buttons);panel.Children.Add(status);
  panel.Children.Add(new TextBlock{Text="ملف الاقتران يحتوي سرًا. انقله إلى هاتفك بقناة موثوقة ثم احذفه. لا تشارك الملف أو تنشره.",TextWrapping=TextWrapping.Wrap,Foreground=Brushes.LightGray});
  start.Click+=async(_,_)=>await Start();offer.Click+=(_,_)=>Export();stop.Click+=async(_,_)=>await Stop();forget.Click+=async(_,_)=>await Forget();Closing+=(_,e)=>{if(busy){e.Cancel=true;return;}if(process!=null){e.Cancel=true;_ = CloseAfterStop();}};Update();
 }
 static bool PrivateAddress(string value){var x=value.Split('.');if(x.Length!=4||x.Any(y=>!byte.TryParse(y,out var n)||n.ToString()!=y))return false;int a=int.Parse(x[0]),b=int.Parse(x[1]);return a==10||a==192&&b==168||a==172&&b>=16&&b<=31||value=="127.0.0.1";}
 void Update(){start.IsEnabled=!busy&&process==null;offer.IsEnabled=!busy&&ready;stop.IsEnabled=!busy&&process!=null;forget.IsEnabled=!busy&&process==null;peer.IsEnabled=!busy&&process==null;host.IsEnabled=!busy&&process==null;}
 DesktopPair NewPair(string id){using var rsa=RSA.Create(3072);var req=new CertificateRequest("CN=SAEED OS Local Sync",rsa,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);req.CertificateExtensions.Add(new X509BasicConstraintsExtension(false,false,0,true));req.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature,true));using var cert=req.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5),DateTimeOffset.UtcNow.AddYears(3));return new DesktopPair(id,Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant(),cert.ExportCertificatePem(),rsa.ExportPkcs8PrivateKeyPem());}
 async Task Start(){if(busy||process!=null)return;busy=true;Update();
  try{
   if(!Guid.TryParseExact(peer.Text.Trim(),"D",out var p)||p.ToString()==deviceId||!PrivateAddress(host.Text.Trim()))throw new InvalidOperationException();
   var id=p.ToString();if(pair?.PeerId!=id){if(MessageBox.Show(this,"هل تؤكد معرف هذا الهاتف؟ سيستبدل الاقتران السابق.","SAEED Sync",MessageBoxButton.YesNo,MessageBoxImage.Question)!=MessageBoxResult.Yes)return;if(pair!=null)await command("sync-revoke",JsonSerializer.Serialize(new{peerId=pair.PeerId}),15);pair=NewPair(id);PairProtection.Save(path,pair);}
   var config=JsonSerializer.Serialize(new{host=host.Text.Trim(),port=Port,peerId=pair.PeerId,secret=pair.Secret,cert=pair.Cert,key=pair.Key});
   var info=new ProcessStartInfo{FileName=Path.Combine(root,"runtime","node.exe"),UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardInputEncoding=new UTF8Encoding(false)};info.ArgumentList.Add(Path.Combine(root,"apps","windows","runtime","sync-host.mjs"));info.ArgumentList.Add(Path.Combine(data,"saeed.sqlite"));
   process=Process.Start(info)??throw new InvalidOperationException();_ = process.StandardError.ReadToEndAsync();await process.StandardInput.WriteLineAsync(config);await process.StandardInput.FlushAsync();using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(15));var line=await process.StandardOutput.ReadLineAsync(timeout.Token);using var doc=JsonDocument.Parse(line??"{}");if(!doc.RootElement.GetProperty("ready").GetBoolean()||doc.RootElement.GetProperty("deviceId").GetString()!=deviceId)throw new InvalidOperationException();
   ready=true;using var certificate=X509Certificate2.CreateFromPem(pair.Cert);status.Text="الجلسة مفتوحة على "+host.Text+":"+Port+". افتح المزامنة في الهاتف. بصمة الشهادة للمقارنة: "+Convert.ToHexString(SHA256.HashData(certificate.RawData)).ToLowerInvariant();
  }catch{await StopProcess();status.Text="تعذر بدء الجلسة. تأكد من المعرف والعنوان وأن المنفذ متاح. لم يتم تعطيل جدار الحماية.";}finally{busy=false;Update();}
 }
 void Export(){if(!ready||pair==null||process==null||process.HasExited)return;try{using var cert=X509Certificate2.CreateFromPem(pair.Cert);var descriptor=new{format="saeed.pairing",version=1,host=host.Text.Trim(),port=Port,serverId=deviceId,clientId=pair.PeerId,certificateDer=Convert.ToBase64String(cert.RawData),certificatePin=Convert.ToHexString(SHA256.HashData(cert.RawData)).ToLowerInvariant(),secret=pair.Secret};
  var picker=new Microsoft.Win32.SaveFileDialog{Title="حفظ ملف اقتران خاص (انقله إلى هاتفك بأمان)",Filter="SAEED pairing (*.saeed-pair)|*.saeed-pair",FileName="SAEED-local.saeed-pair",OverwritePrompt=true};if(picker.ShowDialog(this)==true){File.WriteAllText(picker.FileName,JsonSerializer.Serialize(descriptor),new UTF8Encoding(false));status.Text="حُفظ ملف الاقتران. انقله بأمان واحذفه بعد الاستيراد. بصمة الشهادة: "+descriptor.certificatePin;}}catch{status.Text="تعذر حفظ ملف الاقتران.";}}
 async Task StopProcess(){ready=false;var p=process;process=null;if(p!=null){try{p.StandardInput.Close();using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(3));await p.WaitForExitAsync(timeout.Token);}catch{try{if(!p.HasExited)p.Kill(true);}catch{}}finally{p.Dispose();}}}
 async Task Stop(){if(busy)return;busy=true;Update();try{await StopProcess();var x=await command("sync-status","{}",15);status.Text="تم إنهاء الاتصال. أحداث تنتظر المعالجة: "+x.GetProperty("pending").GetArrayLength();}catch{status.Text="أُغلق الاتصال؛ تعذر عرض الحالة.";}finally{busy=false;Update();}}
 async Task CloseAfterStop(){await Stop();Close();}
 async Task Forget(){if(busy)return;if(MessageBox.Show(this,"إلغاء الاقتران المحفوظ؟","SAEED Sync",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;busy=true;Update();try{if(pair!=null)await command("sync-revoke",JsonSerializer.Serialize(new{peerId=pair.PeerId}),15);if(File.Exists(path))File.Delete(path);pair=null;peer.Clear();status.Text="أُلغي الاقتران.";}catch{status.Text="تعذر إلغاء الاقتران.";}finally{busy=false;Update();}}
}
