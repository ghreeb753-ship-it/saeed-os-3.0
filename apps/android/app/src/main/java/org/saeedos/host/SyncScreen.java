package org.saeedos.host;

import android.app.*;
import android.text.InputType;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.*;
import org.json.*;
import java.time.Instant;
import java.time.format.DateTimeFormatterBuilder;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Native-only pairing input and pinned HTTPS. Bundled UI receives only session
 * ID, remote device identity and validated protocol replies, never credentials. */
final class SyncScreen {
    private final Activity activity;
    private final WebView shell;
    private final String localId;
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private volatile Session active;
    private volatile boolean closed;
    private AlertDialog dialog;
    private static final String[] FIELDS={"format","version","host","port","serverId","peerId","secret","certificatePem","certificateSha256","expiresAt"};
    private static final class Session{
        final String id=UUID.randomUUID().toString(),serverId,host,pin;
        final Instant expires;
        final LocalSyncTransport transport;
        final AtomicBoolean pending=new AtomicBoolean();
        Session(String serverId,String host,String pin,Instant expires,LocalSyncTransport transport){this.serverId=serverId;this.host=host;this.pin=pin;this.expires=expires;this.transport=transport;}
    }
    SyncScreen(Activity a,WebView shell,String localId){activity=a;this.shell=shell;this.localId=localId;}
    private static String id(String value){if(!UUID.fromString(value).toString().equals(value))throw new IllegalArgumentException("invalid device ID");return value;}
    private Session parse(String raw)throws Exception{
        if(raw.length()>32768)throw new IllegalArgumentException("descriptor limit");JSONObject p=new JSONObject(raw);
        if(p.length()!=FIELDS.length)throw new IllegalArgumentException("descriptor fields");for(String k:FIELDS)if(!p.has(k))throw new IllegalArgumentException("descriptor fields");
        if(!"saeed.local-pairing".equals(p.get("format"))||!(p.get("version") instanceof Integer)||p.getInt("version")!=1||!(p.get("port") instanceof Integer))throw new IllegalArgumentException("descriptor protocol");
        for(String k:FIELDS)if(!k.equals("version")&&!k.equals("port")&&!(p.get(k) instanceof String))throw new IllegalArgumentException("descriptor type");
        String server=id(p.getString("serverId"));if(server.equals(localId)||!localId.equals(id(p.getString("peerId"))))throw new IllegalArgumentException("wrong device");
        String host=p.getString("host"),fingerprint=p.getString("certificateSha256"),expiry=p.getString("expiresAt");Instant expires=Instant.parse(expiry);
        if(!new DateTimeFormatterBuilder().appendInstant(3).toFormatter().format(expires).equals(expiry))throw new IllegalArgumentException("invalid expiry");
        return new Session(server,host,fingerprint,expires,new LocalSyncTransport(host,p.getInt("port"),p.getString("secret"),p.getString("certificatePem"),fingerprint,expires));
    }
    private static String quote(String s){return JSONObject.quote(s).replace("\u2028","\\u2028").replace("\u2029","\\u2029").replace("<","\\u003c");}
    private void notifyShell(String method,String json){if(!closed)shell.evaluateJavascript("window."+method+"?.(JSON.parse("+quote(json)+"))",null);}
    private void show(AlertDialog d){dialog=d;d.setOnDismissListener(v->{if(dialog==d)dialog=null;});d.show();if(d.getWindow()!=null)d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);}
    private void message(String text){if(!closed)show(new AlertDialog.Builder(activity).setTitle("SAEED Sync").setMessage(text).setPositiveButton("حسنًا",null).create());}
    private void pair(){
        if(closed||dialog!=null||active!=null)return;
        LinearLayout box=new LinearLayout(activity);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(24,16,24,16);
        TextView info=new TextView(activity);info.setText("معرف هاتفك — أدخله في Windows أولًا:\n"+localId+"\n\nالصق بيانات الجلسة المؤقتة من الكمبيوتر الموثوق. لا ترسلها لأحد.");info.setTextIsSelectable(true);box.addView(info);
        EditText input=new EditText(activity);input.setHint("بيانات الاقتران");input.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);input.setMinLines(4);input.setMaxLines(7);input.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);box.addView(input);
        AlertDialog d=new AlertDialog.Builder(activity).setTitle("المزامنة المحلية").setView(box).setNegativeButton("إلغاء",null).setPositiveButton("تحقق",null).create();show(d);
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{Session candidate;try{candidate=parse(input.getText().toString().trim());}catch(Exception e){input.setError("بيانات غير صالحة، أو ليست لهذا الهاتف، أو انتهت الجلسة");return;}input.getText().clear();d.dismiss();
            AlertDialog confirm=new AlertDialog.Builder(activity).setTitle("تأكيد الكمبيوتر الموثوق").setMessage("تأكد أن عنوان الكمبيوتر والبصمة التالية يطابقان نافذة SAEED OS على جهازك.\n\n"+candidate.host+"\n"+candidate.pin+"\n\nسيجري تبادل بيانات الدراسة والسجلات، دون نقل الملفات في هذه المرحلة.").setNegativeButton("إلغاء",(x,y)->candidate.transport.close()).setPositiveButton("أوافق، ابدأ",(x,y)->start(candidate)).create();
            confirm.setOnCancelListener(x->candidate.transport.close());show(confirm);
        });
    }
    private void start(Session s){
        if(closed||active!=null||!s.expires.isAfter(Instant.now())){s.transport.close();return;}
        active=s;AlertDialog progress=new AlertDialog.Builder(activity).setTitle("SAEED Sync").setMessage("جارٍ تبادل البيانات مع الكمبيوتر…").setNegativeButton("إيقاف",(d,w)->cancel(s)).setCancelable(false).create();show(progress);
        timer.postDelayed(()->{if(active==s){cancel(s);if(dialog!=null)dialog.dismiss();message("انتهت صلاحية جلسة الاقتران. ابدأ جلسة جديدة إذا لزم الأمر.");}},Math.max(1,s.expires.toEpochMilli()-Instant.now().toEpochMilli()));
        try{notifyShell("saeedSyncStart",new JSONObject().put("sessionId",s.id).put("serverId",s.serverId).toString());}catch(Exception e){cancel(s);}
    }
    private void cancel(Session s){
        if(active!=s)return;active=null;timer.removeCallbacksAndMessages(null);s.transport.close();
        try{notifyShell("saeedSyncCancelled",new JSONObject().put("sessionId",s.id).toString());}catch(Exception ignored){}
    }
    final class Bridge {
        @JavascriptInterface public void open(){activity.runOnUiThread(()->pair());}
        @JavascriptInterface public void request(String sessionId,String requestId,String raw){
            Session s=active;if(closed||s==null||!s.id.equals(sessionId)||requestId==null||!requestId.matches("[a-f0-9-]{36}")||raw==null||raw.length()>4*1024*1024||!s.pending.compareAndSet(false,true))return;
            try{worker.execute(()->{JSONObject reply=new JSONObject();try{
                JSONObject body=new JSONObject(raw);String action=body.getString("action");if(!Set.of("inventory","push","pull").contains(action))throw new IllegalArgumentException("action refused");
                JSONObject response=new JSONObject(s.transport.request(localId,body.toString()));
                if(!Boolean.TRUE.equals(response.get("ok"))||!s.serverId.equals(response.getString("senderId"))||!(response.get("result") instanceof JSONObject))throw new IllegalArgumentException("wrong response");
                reply.put("ok",true).put("result",response.getJSONObject("result"));
            }catch(Exception e){try{reply.put("ok",false);}catch(Exception ignored){}}
            finally{s.pending.set(false);}
            try{reply.put("sessionId",s.id).put("requestId",requestId);String result=reply.toString();activity.runOnUiThread(()->notifyShell("saeedSyncReply",result));}catch(Exception ignored){}
            });}catch(RejectedExecutionException e){s.pending.set(false);}
        }
        @JavascriptInterface public void finish(String sessionId,String raw){
            if(raw==null||raw.length()>512)return;activity.runOnUiThread(()->{
                Session s=active;if(s==null||!s.id.equals(sessionId))return;active=null;timer.removeCallbacksAndMessages(null);s.transport.close();if(dialog!=null)dialog.dismiss();
                try{JSONObject r=new JSONObject(raw);if(!r.getBoolean("ok"))throw new IllegalStateException();int sent=r.getInt("sent"),received=r.getInt("received");if(sent<0||received<0||sent>2000||received>2000)throw new IllegalArgumentException();
                    message("تم تبادل السجلات: أرسل الهاتف "+sent+"، واستقبل "+received+".\n"+(r.getBoolean("stalled")?"بقيت تعارضات أو سجلات لم تطبق؛ لم تُحذف.":"انتهت جولة مزامنة البيانات.")+"\nنقل محتوى الملفات غير متاح بعد.");
                }catch(Exception e){message("تعذر إتمام المزامنة. قد تكون بعض السجلات الصحيحة قد حُفظت؛ لم تُحذف البيانات أو تُعتبر السجلات المتعارضة مكتملة.");}
            });
        }
    }
    void close(){closed=true;timer.removeCallbacksAndMessages(null);Session s=active;active=null;if(s!=null)s.transport.close();if(dialog!=null)dialog.dismiss();worker.shutdownNow();}
}
