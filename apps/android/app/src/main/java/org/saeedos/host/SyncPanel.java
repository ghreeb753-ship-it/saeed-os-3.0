package org.saeedos.host;
import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.webkit.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.nio.charset.*;
import java.nio.ByteBuffer;
import java.util.UUID;
import java.util.Set;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** User-confirmed native session; credential and file bytes never enter the shell JS. */
final class SyncPanel {
    private static final int PICK=1491;
    private final Activity activity;private final WebView shell;private final SQLiteDatabase db;private final SyncPeerStore store;private final StudyFiles files;private final String localId;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();private final AtomicBoolean outstanding=new AtomicBoolean();
    private volatile String ticket;private volatile SyncPeer peer;private volatile boolean closed;private boolean picking;
    SyncPanel(Activity a,WebView shell,SQLiteDatabase db)throws Exception{activity=a;this.shell=shell;this.db=db;store=new SyncPeerStore(a);files=new StudyFiles(a.getFilesDir());try(Cursor c=db.rawQuery("SELECT device_id FROM local_identity",null)){if(!c.moveToFirst())throw new IllegalStateException("local identity");localId=c.getString(0);}}
    private boolean live(String id){return !closed&&id!=null&&id.equals(ticket);}
    private void showNotice(String title,String message){activity.runOnUiThread(()->{if(!closed&&!activity.isFinishing())new AlertDialog.Builder(activity).setTitle(title).setMessage(message).setPositiveButton("حسنًا",null).show();});}
    private void eval(String code){activity.runOnUiThread(()->{if(!closed)shell.evaluateJavascript(code,null);});}
    private boolean trusted(String id){try(Cursor c=db.rawQuery("SELECT 1 FROM sync_trust_v1 WHERE peer_id=? AND revoked_at IS NULL",new String[]{id})){return c.moveToFirst();}}
    private void trust(String id){String now=new java.time.format.DateTimeFormatterBuilder().appendInstant(3).toFormatter().format(java.time.Instant.now());db.beginTransaction();try{db.execSQL("UPDATE sync_trust_v1 SET revoked_at=? WHERE peer_id<>? AND revoked_at IS NULL",new Object[]{now,id});db.execSQL("INSERT INTO sync_trust_v1 VALUES(?,?,NULL) ON CONFLICT(peer_id) DO UPDATE SET paired_at=excluded.paired_at,revoked_at=NULL",new Object[]{id,now});db.setTransactionSuccessful();}finally{db.endTransaction();}}
    final class Bridge {
        @JavascriptInterface public void open(){activity.runOnUiThread(()->{if(closed||picking)return;show();});}
        @JavascriptInterface public void request(String id,String requestId,String raw){
            if(!live(id)||requestId==null||!requestId.matches("[0-9]{1,12}")||raw==null||raw.length()>SyncTlsTransport.LIMIT||!outstanding.compareAndSet(false,true))return;
            try{worker.execute(()->{JSONObject result=null;try{SyncPeer active=peer;if(!live(id)||active==null||!trusted(active.serverId))throw new IOException();JSONObject q=new JSONObject(raw);if(!Set.of("inventory","pull","push").contains(q.getString("action")))throw new IOException("denied");result=active.call(q);}catch(Exception ignored){}finally{outstanding.set(false);}if(live(id))eval("window.saeedSyncReply("+JSONObject.quote(id)+","+JSONObject.quote(requestId)+","+(result==null?"null":JSONObject.quote(result.toString()))+")");});}catch(RejectedExecutionException e){outstanding.set(false);}
        }
        @JavascriptInterface public void finish(String id,String raw){
            if(!live(id)||raw==null||raw.length()>4096||!outstanding.compareAndSet(false,true))return;
            try{worker.execute(()->{try{JSONObject r=new JSONObject(raw);SyncPeer active=peer;if(!live(id)||!r.getBoolean("ok")||active==null||!trusted(active.serverId))throw new IOException();
                int sent=r.getInt("sent"),received=r.getInt("received");boolean stalled=r.getBoolean("stalled");if(sent<0||received<0||sent>10000||received>10000)throw new IOException();
                JSONObject b=files.synchronize(active,db,()->live(id)&&trusted(active.serverId));
                if(live(id))showNotice("نتيجة المزامنة","الأحداث المرسلة: "+sent+"، المستلمة: "+received+"\nالملفات المرسلة: "+b.getInt("sentFiles")+"، المستلمة: "+b.getInt("receivedFiles")+"\nملفات معلقة: "+b.getInt("pendingFiles")+(stalled?"\nتوجد تغييرات متعارضة أو غير مدعومة. لم يتم تجاوزها.":""));
            }catch(Exception e){if(live(id))showNotice("لم تكتمل المزامنة","توقف الاتصال أو تعذر التحقق. البيانات المحفوظة لم تُحذف؛ أعد المحاولة.");}finally{if(live(id)){ticket=null;peer=null;eval("window.saeedSyncCompleted()");}outstanding.set(false);}});}catch(RejectedExecutionException e){outstanding.set(false);}
        }
    }
    private void show(){
        if(ticket!=null){new AlertDialog.Builder(activity).setTitle("المزامنة قيد العمل").setMessage("يمكن إنهاء الجلسة وإعادة المحاولة لاحقًا.").setPositiveButton("إلغاء الجلسة",(d,w)->{ticket=null;peer=null;}).setNegativeButton("متابعة",null).show();return;}
        TextView info=new TextView(activity);info.setText("معرف هاتفك (يمكن تحديده ونسخه):\n"+localId+"\n\nاتصل بشبكة محلية واحدة. في الكمبيوتر افتح المزامنة وأدخل هذا المعرف. استورد ملف الاقتران الموثوق مرة واحدة.");info.setTextIsSelectable(true);info.setPadding(24,24,24,24);
        AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("SAEED Sync").setView(info).setPositiveButton("مزامنة الآن",(d,w)->begin()).setNeutralButton("استيراد الاقتران",(d,w)->choose()).setNegativeButton("إلغاء الاقتران",(d,w)->forget()).create();dialog.show();
    }
    private void choose(){if(picking||closed)return;picking=true;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");try{activity.startActivityForResult(i,PICK);}catch(Exception e){picking=false;showNotice("تعذر الاختيار","لم يتم فتح الملف.");}}
    boolean result(int request,int result,Intent data){
        if(request!=PICK)return false;picking=false;if(result!=Activity.RESULT_OK||data==null||data.getData()==null)return true;Uri uri=data.getData();
        worker.execute(()->{try{String raw;try(InputStream in=activity.getContentResolver().openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){if(in==null)throw new IOException();byte[] b=new byte[4096];int n,total=0;while((n=in.read(b))!=-1){total+=n;if(total>35000)throw new IOException("file limit");out.write(b,0,n);}raw=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(out.toByteArray())).toString();}
            SyncPeer selected=new SyncPeer(raw,localId);activity.runOnUiThread(()->{if(closed)return;new AlertDialog.Builder(activity).setTitle("تأكيد جهاز موثوق").setMessage("معرف الكمبيوتر:\n"+selected.serverId+"\nالعنوان: "+selected.host+"\nبصمة الشهادة:\n"+selected.certificatePin+"\nتحقق من أن الملف جاء من جهازك.").setNegativeButton("إلغاء",null).setPositiveButton("تأكيد",(d,w)->worker.execute(()->{try{if(closed)return;store.saveConfirmed(raw,localId);trust(selected.serverId);showNotice("تم الاقتران","حُفظ الاقتران في مخزن مشفر. افتح جلسة الكمبيوتر ثم اضغط مزامنة.");}catch(Exception e){try{store.forget();}catch(Exception ignored){}showNotice("تعذر الاقتران","لم يتم اعتماد الجهاز.");}})).show();});
        }catch(Exception e){showNotice("ملف غير صالح","تعذر التحقق من ملف الاقتران أو أنه مخصص لهاتف آخر.");}});return true;
    }
    private void begin(){if(closed||ticket!=null||outstanding.get())return;try{worker.execute(()->{try{if(closed||ticket!=null)return;SyncPeer saved=store.load(localId);if(saved==null||!trusted(saved.serverId))throw new IOException("not paired");peer=saved;String id=UUID.randomUUID().toString();ticket=id;eval("window.saeedStartSync("+JSONObject.quote(id)+","+JSONObject.quote(saved.serverId)+")");activity.runOnUiThread(()->{if(!live(id))return;Toast.makeText(activity,"جاري المزامنة المحلية…",Toast.LENGTH_LONG).show();});}catch(Exception e){showNotice("الاقتران غير متاح","استورد ملف الاقتران المخصص لهذا الهاتف أولًا.");}});}catch(RejectedExecutionException ignored){}}
    private void forget(){new AlertDialog.Builder(activity).setTitle("إلغاء الاقتران؟").setMessage("ستُحذف بيانات الاتصال فقط؛ لا تُحذف الدروس.").setNegativeButton("رجوع",null).setPositiveButton("إلغاء الاقتران",(d,w)->worker.execute(()->{try{ticket=null;peer=null;db.execSQL("UPDATE sync_trust_v1 SET revoked_at=? WHERE revoked_at IS NULL",new Object[]{java.time.Instant.now().toString()});store.forget();showNotice("أُلغي الاقتران","أعد الاقتران عند الحاجة.");}catch(Exception e){showNotice("تعذر الإلغاء","أعد المحاولة.");}})).show();}
    void close(){closed=true;ticket=null;peer=null;worker.shutdownNow();}
}
