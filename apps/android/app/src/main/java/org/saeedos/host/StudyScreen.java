package org.saeedos.host;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.*;
import android.widget.*;
import android.view.View;
import org.json.*;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** Native SAF picker and separate isolated lesson WebView. No SQL or file bridge is added to the reader. */
final class StudyScreen {
    private static final int PICK=1401;
    private final Activity activity; private final WebView shell; private final FrameLayout shellRoot; private final StudyFiles files;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private volatile boolean closed; private boolean picking,opening; private String pickContext; private boolean packagePick;
    private WebView reader; private LinearLayout readerPanel; private TextView status; private String readerToken; private final AtomicInteger pending=new AtomicInteger();
    StudyScreen(Activity a,WebView shell,FrameLayout shellRoot){activity=a;this.shell=shell;this.shellRoot=shellRoot;files=new StudyFiles(a.getFilesDir());}
    private static String quote(String s){return JSONObject.quote(s).replace("\u2028","\\u2028").replace("\u2029","\\u2029").replace("<","\\u003c");}
    private void notifyShell(String method,String json){if(!closed)shell.evaluateJavascript("window."+method+"(JSON.parse("+quote(json)+"))",null);}
    final class HostBridge {
        @JavascriptInterface public void choose(String context){chooseKind(context,false);}
        @JavascriptInterface public void choosePackage(String context){chooseKind(context,true);}
        private void chooseKind(String context,boolean isPackage){if(context==null||context.length()>128)return;activity.runOnUiThread(()->{if(closed||picking||opening||reader!=null)return;picking=true;pickContext=context;packagePick=isPackage;try{Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("*/*");i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);activity.startActivityForResult(i,PICK);}catch(Exception e){picking=false;failPicker();}});}
        @JavascriptInterface public void open(String raw){if(raw==null||raw.length()>4096)return;activity.runOnUiThread(()->{if(closed||picking||opening||reader!=null)return;try{JSONObject info=new JSONObject(raw);String token=info.getString("token"),hash=info.getString("hash");long size=info.getLong("sizeBytes");if(!token.matches("[a-f0-9-]{36}"))throw new IllegalArgumentException();opening=true;worker.execute(()->{try{String html=files.readHtml(hash,size);activity.runOnUiThread(()->{opening=false;if(!closed)try{show(info,html);}catch(Exception ex){closeReader();notifyShell("saeedReaderFailed","{} ");}});}catch(Exception e){activity.runOnUiThread(()->{opening=false;notifyShell("saeedReaderFailed","{}");});}});}catch(Exception e){opening=false;notifyShell("saeedReaderFailed","{}");}});}
    }
    private String pickerCallback(){return packagePick?"saeedSelectedPackage":"saeedSelectedFile";}
    private void failPicker(){try{notifyShell(pickerCallback(),new JSONObject().put("context",pickContext).put("ok",false).toString());}catch(Exception ignored){} }
    void result(int request,int result,Intent data){if(request!=PICK||!picking||closed)return;String context=pickContext;boolean isPackage=packagePick;String callback=pickerCallback();if(result!=Activity.RESULT_OK||data==null||data.getData()==null){picking=false;try{notifyShell(callback,new JSONObject().put("context",context).put("cancelled",true).toString());}catch(Exception ignored){}return;}Uri uri=data.getData();worker.execute(()->{try{JSONObject response=new JSONObject().put("context",context).put("ok",true);if(isPackage){try(java.io.InputStream in=activity.getContentResolver().openInputStream(uri)){if(in==null)throw new java.io.IOException("unreadable package");response.put("manifest",MetadataArchive.read(in,activity.getCacheDir()));}}else response.put("file",files.ingest(activity.getContentResolver(),uri));String reply=response.toString();activity.runOnUiThread(()->{picking=false;notifyShell(callback,reply);});}catch(Exception e){activity.runOnUiThread(()->{picking=false;failPicker();});}});}
    private static final String CSP="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";
    private WebResourceResponse denied(){return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
    @SuppressWarnings("SetJavaScriptEnabled") private void show(JSONObject info,String html)throws Exception{
        final String token=info.getString("token"),url="https://lesson-"+UUID.randomUUID().toString()+".saeed-reader.invalid/content.html";final boolean tracked=info.getBoolean("tracked");readerToken=token;
        String bootstrap="<script>Object.defineProperty(window,'__SAEED_RESUME_PAGE__',{value:"+(info.isNull("lastPage")?"null":quote(info.getString("lastPage")))+",writable:false,configurable:false});Object.defineProperty(window,'__SAEED_READER_SEND__',{value:function(s){if(typeof s==='string'&&s.length<=4096&&window.SaeedPage)window.SaeedPage.send(s)},writable:false,configurable:false});</script>";
        // Inject before lesson scripts, keeping a leading doctype where present.
        java.util.regex.Matcher d=java.util.regex.Pattern.compile("(?is)^\\s*<!doctype[^>]*>").matcher(html);int at=d.find()?d.end():0;final byte[] bytes=(html.substring(0,at)+bootstrap+html.substring(at)).getBytes(StandardCharsets.UTF_8);
        WebView v=new WebView(activity);reader=v;WebSettings s=v.getSettings();s.setJavaScriptEnabled(true);s.setBlockNetworkLoads(true);s.setDomStorageEnabled(false);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setGeolocationEnabled(false);s.setSaveFormData(false);s.setBuiltInZoomControls(true);s.setDisplayZoomControls(false);v.setDownloadListener((a,b,c,e,f)->{});
        v.setWebViewClient(new WebViewClient(){@Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return true;}@Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){if(!r.isForMainFrame()||!r.getUrl().toString().equals(url)||!r.getMethod().equals("GET"))return denied();Map<String,String> headers=new HashMap<>();headers.put("Content-Security-Policy",CSP);headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");return new WebResourceResponse("text/html","UTF-8",200,"OK",headers,new ByteArrayInputStream(bytes));}});
        v.setWebChromeClient(new WebChromeClient(){@Override public void onPermissionRequest(PermissionRequest r){r.deny();}@Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback c){c.invoke(origin,false,false);}@Override public boolean onCreateWindow(WebView a,boolean b,boolean c,android.os.Message msg){return false;}});
        if(tracked)v.addJavascriptInterface(new PageBridge(token),"SaeedPage");LinearLayout panel=new LinearLayout(activity);panel.setOrientation(LinearLayout.VERTICAL);panel.setBackgroundColor(0xff101013);LinearLayout header=new LinearLayout(activity);Button close=new Button(activity);close.setText("إغلاق / Close");close.setOnClickListener(w->back());TextView title=new TextView(activity);title.setTextColor(0xffeeeeee);title.setText(info.getString("title"));header.addView(close);header.addView(title,new LinearLayout.LayoutParams(0,-2,1));panel.addView(header);status=new TextView(activity);status.setTextColor(0xffeeeeee);status.setText(tracked?"تقدم مرتبط / Tracked":"HTML عادي / Untracked");panel.addView(status);panel.addView(v,new LinearLayout.LayoutParams(-1,0,1));readerPanel=panel;shell.setVisibility(View.INVISIBLE);shellRoot.addView(panel,new FrameLayout.LayoutParams(-1,-1));v.loadUrl(url);
    }
    private final class PageBridge {private final String token;PageBridge(String t){token=t;}
        @JavascriptInterface public void send(String raw){if(closed||raw==null||raw.length()>4096)return;try{JSONObject m=new JSONObject(raw);String kind=m.getString("kind");Object page=m.get("pageId");if(m.length()!=3||m.getInt("v")!=1||!(page instanceof String)||((String)page).length()>128||((String)page).trim().isEmpty()||!Set.of("page.open","page.complete").contains(kind))return;}catch(Exception e){return;}if(pending.incrementAndGet()>32){pending.decrementAndGet();return;}activity.runOnUiThread(()->{if(closed||reader==null||!token.equals(readerToken)){pending.decrementAndGet();return;}String script="window.saeedReaderEvent("+quote(token)+",JSON.parse("+quote(raw)+"))";shell.evaluateJavascript(script,result->{pending.decrementAndGet();if(reader!=null&&token.equals(readerToken)&&status!=null)status.setText("true".equals(result)?"تم حفظ الصفحة / Saved":"تعذر حفظ الصفحة / Save failed");});});}}
    boolean back(){if(reader==null)return false;if(pending.get()>0){if(status!=null)status.setText("جارٍ حفظ التقدم / Saving…");return true;}closeReader();notifyShell("saeedReaderClosed","{}");return true;}
    private void closeReader(){readerToken=null;if(reader!=null){WebView v=reader;reader=null;v.removeJavascriptInterface("SaeedPage");v.stopLoading();v.destroy();}status=null;if(readerPanel!=null){shellRoot.removeView(readerPanel);readerPanel=null;}if(!closed)shell.setVisibility(View.VISIBLE);}
    void close(){closed=true;closeReader();worker.shutdownNow();}
}

