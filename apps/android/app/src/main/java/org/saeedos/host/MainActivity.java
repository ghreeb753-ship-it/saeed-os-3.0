package org.saeedos.host;

import android.app.Activity;
import android.os.Bundle;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.webkit.*;
import android.widget.TextView;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.time.Instant;
import java.time.format.DateTimeFormatterBuilder;

/** Trusted bundled UI only. Imported HTML must use a different WebView without this bridge. */
public final class MainActivity extends Activity {
    private static final String HOST="app.saeedos.invalid", START="https://"+HOST+"/ui/index.html";
    private SQLiteDatabase db;
    private WebView web;
    private StudySqlBridge studySql;
    private StudyScreen studyScreen;
    private SyncPanel syncPanel;
    private final Object lock=new Object();
    private final Map<String,JSONObject> queries=new HashMap<>();
    private String asset(String name) throws IOException {try(InputStream in=getAssets().open(name)){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] bytes=new byte[8192];int n;while((n=in.read(bytes))!=-1)out.write(bytes,0,n);return new String(out.toByteArray(),StandardCharsets.UTF_8);}}
    @Override public void onCreate(Bundle state){super.onCreate(state);
        try { initialize(); studySql=new StudySqlBridge(db,new JSONArray(asset("study-queries.json"))); createShell(); }
        catch(Exception e){ android.util.Log.e("Saeed","Foundation initialization failed",e); TextView error=new TextView(this);error.setText("تعذر فتح البيانات المحلية. لم يتم حذفها.\nUnable to open local data. No reset was performed.");error.setPadding(24,24,24,24);setContentView(error); }
    }
    private void initialize() throws Exception {
        JSONArray list=new JSONArray(asset("queries.json"));for(int i=0;i<list.length();i++){JSONObject q=list.getJSONObject(i);queries.put(q.getString("id"),q);}
        db=openOrCreateDatabase("saeed.sqlite",MODE_PRIVATE,null);db.setForeignKeyConstraintsEnabled(true);
        try(Cursor c=db.rawQuery("SELECT json_extract('{\"a\":1}','$.a')",null)){if(!c.moveToFirst()||c.getInt(0)!=1)throw new IllegalStateException("SQLite JSON support unavailable");}
        JSONArray migrations=new JSONArray(asset("migrations.json"));int version=db.getVersion();if(version<0||version>migrations.length())throw new IllegalStateException("Unsupported version");
        db.beginTransaction();try {
            for(int i=version;i<migrations.length();i++){JSONObject m=migrations.getJSONObject(i);if(m.getInt("version")!=i+1)throw new IllegalStateException("Migration order");JSONArray statements=m.getJSONArray("statements");for(int j=0;j<statements.length();j++)db.execSQL(statements.getString(j));db.setVersion(i+1);}
            // Fixed additive sync tables, generated from trusted source (not exposed to HTML).
            JSONArray syncSchema=new JSONArray(asset("sync-schema.json"));for(int j=0;j<syncSchema.length();j++)db.execSQL(syncSchema.getString(j));
            try(Cursor c=db.rawQuery("PRAGMA foreign_key_check",null)){if(c.moveToFirst())throw new IllegalStateException("Foreign key violation");}
            try(Cursor c=db.rawQuery("SELECT device_id FROM local_identity",null)){if(!c.moveToFirst()){String id=UUID.randomUUID().toString(),now=new DateTimeFormatterBuilder().appendInstant(3).toFormatter().format(Instant.now());db.execSQL("INSERT INTO devices(id,label,created_at) VALUES(?,?,?)",new Object[]{id,"Android",now});db.execSQL("INSERT INTO local_identity VALUES(1,?)",new Object[]{id});}}
            db.setTransactionSuccessful();
        } finally {db.endTransaction();}
    }
    private boolean trusted(Uri u){return "https".equals(u.getScheme())&&HOST.equals(u.getHost())&&u.getPort()==-1&&u.getUserInfo()==null;}
    private WebResourceResponse blocked(){return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
    private WebResourceResponse serve(WebResourceRequest r){Uri u=r.getUrl();String path=u.getPath();if(!trusted(u)||!"GET".equals(r.getMethod())||path==null||!path.matches("/(ui|core)/[a-zA-Z0-9_./-]+|/(queries|study-queries)\\.json")||path.contains(".."))return blocked();
        String type=path.endsWith(".html")?"text/html":path.endsWith(".css")?"text/css":path.endsWith(".js")?"application/javascript":path.endsWith(".json")?"application/json":null;if(type==null)return blocked();
        try{return new WebResourceResponse(type,"UTF-8",getAssets().open(path.substring(1)));}catch(IOException e){return blocked();}}
    @SuppressWarnings("SetJavaScriptEnabled") private void createShell() throws Exception {
        ServiceWorkerController worker=ServiceWorkerController.getInstance();worker.getServiceWorkerWebSettings().setBlockNetworkLoads(true);worker.getServiceWorkerWebSettings().setAllowFileAccess(false);worker.getServiceWorkerWebSettings().setAllowContentAccess(false);worker.setServiceWorkerClient(new ServiceWorkerClient(){@Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r){return blocked();}});
        web=new WebView(this);WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setBlockNetworkLoads(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setGeolocationEnabled(false);s.setSaveFormData(false);WebView.setWebContentsDebuggingEnabled(false);
        web.setWebViewClient(new WebViewClient(){@Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){return serve(r);}@Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}});
        web.setDownloadListener((u,a,b,c,d)->{});web.addJavascriptInterface(new ReadBridge(),"SaeedLocal");android.widget.FrameLayout shellRoot=new android.widget.FrameLayout(this);shellRoot.addView(web,new android.widget.FrameLayout.LayoutParams(-1,-1));studyScreen=new StudyScreen(this,web,shellRoot);web.addJavascriptInterface(studySql,"SaeedStudy");web.addJavascriptInterface(studyScreen.new HostBridge(),"SaeedStudyHost");syncPanel=new SyncPanel(this,web,db);web.addJavascriptInterface(syncPanel.new Bridge(),"SaeedSync");setContentView(shellRoot);web.loadUrl(START);
    }
    private final class ReadBridge {
        @JavascriptInterface public String read(String id,String encoded){synchronized(lock){try{
            JSONObject q=queries.get(id);if(q==null||encoded==null||encoded.length()>2048)throw new IllegalArgumentException();JSONArray a=new JSONArray(encoded);if(a.length()!=q.getInt("argc"))throw new IllegalArgumentException();String[] args=new String[a.length()];for(int i=0;i<a.length();i++){Object v=a.get(i);if(!(v instanceof String)||((String)v).length()>128)throw new IllegalArgumentException();args[i]=(String)v;}
            JSONArray rows=new JSONArray();try(Cursor c=db.rawQuery(q.getString("sql"),args)){while(c.moveToNext()){if(rows.length()>=100000)throw new IllegalStateException("Result limit");JSONObject row=new JSONObject();for(int i=0;i<c.getColumnCount();i++){Object value;switch(c.getType(i)){case Cursor.FIELD_TYPE_NULL:value=JSONObject.NULL;break;case Cursor.FIELD_TYPE_INTEGER:value=c.getLong(i);break;case Cursor.FIELD_TYPE_FLOAT:value=c.getDouble(i);break;case Cursor.FIELD_TYPE_STRING:value=c.getString(i);break;default:throw new IllegalStateException("Unexpected blob");}row.put(c.getColumnName(i),value);}rows.put(row);}}
            String result=new JSONObject().put("ok",true).put("rows",rows).toString();if(result.length()>8_000_000)throw new IllegalStateException("Result limit");return result;
        }catch(Exception e){return "{\"ok\":false}";}}}
    }
    @Override protected void onActivityResult(int request,int result,android.content.Intent data){super.onActivityResult(request,result,data);if(syncPanel!=null&&syncPanel.result(request,result,data))return;if(studyScreen!=null)studyScreen.result(request,result,data);}
    @Override public void onBackPressed(){if(studyScreen!=null&&studyScreen.back())return;if(web!=null){web.evaluateJavascript("window.saeedBack ? window.saeedBack() : false", result->{if("false".equals(result))finish();});}else super.onBackPressed();}
    @Override protected void onDestroy(){if(syncPanel!=null)syncPanel.close();if(studyScreen!=null)studyScreen.close();if(studySql!=null)studySql.close();if(web!=null){web.removeJavascriptInterface("SaeedSync");web.removeJavascriptInterface("SaeedStudy");web.removeJavascriptInterface("SaeedStudyHost");web.removeJavascriptInterface("SaeedLocal");web.destroy();web=null;}synchronized(lock){if(db!=null){db.close();db=null;}}super.onDestroy();}
}

