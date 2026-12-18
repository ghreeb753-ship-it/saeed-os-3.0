package org.saeedos.host;

import android.database.Cursor;
import android.database.sqlite.*;
import android.os.Handler;
import android.os.HandlerThread;
import android.webkit.JavascriptInterface;
import org.json.*;
import java.util.*;
import java.util.concurrent.FutureTask;

/** Trusted packaged UI only. The imported lesson WebView never receives this interface.
 * All steps of a shared JS command run on one dedicated SQLite thread. An abandoned
 * transaction rolls back after an idle timeout; no transaction spans a user dialog. */
final class StudySqlBridge {
    private final SQLiteDatabase db;
    private final Map<String,JSONObject> manifest=new HashMap<>();
    private final HandlerThread thread=new HandlerThread("saeed-study-sql");
    private final Handler handler;
    private String token;
    private boolean closed;
    private final Runnable timeout=()->abort();
    StudySqlBridge(SQLiteDatabase db,JSONArray list)throws Exception{
        this.db=db;
        for(int i=0;i<list.length();i++){JSONObject q=list.getJSONObject(i);String id=q.getString("id"),sql=q.getString("sql"),mode=q.getString("mode");if(!id.matches("s[0-9]+")||sql.contains(";")||!(mode.equals("read")&&(sql.startsWith("SELECT ")||sql.startsWith("WITH RECURSIVE ")||sql.startsWith("WITH peer AS "))||mode.equals("write")&&(sql.startsWith("INSERT ")||sql.startsWith("UPDATE ")||sql.startsWith("DELETE "))))throw new IllegalArgumentException("invalid manifest");if(manifest.put(id,q)!=null)throw new IllegalArgumentException("duplicate query");}
        thread.start();handler=new Handler(thread.getLooper());
    }
    @JavascriptInterface public String call(String action,String raw){
        if(action==null||raw==null||raw.length()>3_000_000)return failure();
        FutureTask<String> task=new FutureTask<>(()->{try{return command(action,new JSONObject(raw)).toString();}catch(Exception e){abort();return failure();}});
        if(!handler.post(task))return failure();try{return task.get();}catch(Exception e){return failure();}
    }
    private static String failure(){return "{\"ok\":false,\"error\":\"Study transaction rejected\"}";}
    private JSONObject ok()throws JSONException{return new JSONObject().put("ok",true);}
    private void abort(){handler.removeCallbacks(timeout);if(token!=null){token=null;try{db.endTransaction();}catch(Exception ignored){}}}
    private void renew(){handler.removeCallbacks(timeout);handler.postDelayed(timeout,15000);}
    private void exact(JSONObject o,String... keys)throws JSONException{if(o.length()!=keys.length)throw new JSONException("fields");for(String k:keys)if(!o.has(k))throw new JSONException("field");}
    private JSONObject command(String action,JSONObject p)throws Exception{
        if(closed)throw new IllegalStateException();
        if(action.equals("begin")){exact(p);if(token!=null)throw new IllegalStateException("busy");db.beginTransaction();token=UUID.randomUUID().toString();renew();return ok().put("token",token);}
        if(token==null||!token.equals(p.optString("token")))throw new IllegalStateException("stale transaction");
        if(action.equals("rollback")){exact(p,"token");abort();return ok();}
        if(action.equals("commit")){exact(p,"token");handler.removeCallbacks(timeout);try{db.setTransactionSuccessful();}finally{token=null;db.endTransaction();}return ok();}
        if(!action.equals("read")&&!action.equals("write"))throw new IllegalArgumentException();exact(p,"token","id","args");JSONObject q=manifest.get(p.getString("id"));if(q==null||!action.equals(q.getString("mode")))throw new IllegalArgumentException("query denied");JSONArray args=p.getJSONArray("args");if(args.length()!=q.getInt("argc"))throw new IllegalArgumentException("arity");String sql=q.getString("sql");
        JSONObject result;if(action.equals("write")){try(SQLiteStatement s=db.compileStatement(sql)){bind(s,args);long changes=sql.startsWith("INSERT ")?(s.executeInsert()==-1?0:1):s.executeUpdateDelete();result=ok().put("changes",changes);}}
        else{JSONArray rows=new JSONArray();try(Cursor c=db.rawQueryWithFactory((database,driver,editTable,query)->{try{bind(query,args);}catch(JSONException e){throw new IllegalArgumentException(e);}return new SQLiteCursor(driver,editTable,query);},sql,null,null)){while(c.moveToNext()){if(rows.length()>=100000)throw new IllegalStateException("row limit");JSONObject r=new JSONObject();for(int i=0;i<c.getColumnCount();i++){Object v;switch(c.getType(i)){case Cursor.FIELD_TYPE_NULL:v=JSONObject.NULL;break;case Cursor.FIELD_TYPE_INTEGER:v=c.getLong(i);break;case Cursor.FIELD_TYPE_FLOAT:v=c.getDouble(i);break;case Cursor.FIELD_TYPE_STRING:v=c.getString(i);break;default:throw new IllegalStateException("unexpected blob");}r.put(c.getColumnName(i),v);}rows.put(r);}}result=ok().put("rows",rows);if(result.toString().length()>8_000_000)throw new IllegalStateException("result limit");}
        renew();return result;
    }
    private static void bind(SQLiteProgram p,JSONArray args)throws JSONException{for(int i=0;i<args.length();i++){Object v=args.get(i);int n=i+1;if(v==JSONObject.NULL)p.bindNull(n);else if(v instanceof String&&((String)v).length()<=2_000_000)p.bindString(n,(String)v);else if(v instanceof Integer||v instanceof Long){long x=((Number)v).longValue();if(x>9007199254740991L||x< -9007199254740991L)throw new IllegalArgumentException("integer range");p.bindLong(n,x);}else if(v instanceof Double){double x=((Number)v).doubleValue();if(!Double.isFinite(x)||Math.abs(x)>9007199254740991d)throw new IllegalArgumentException("number range");p.bindDouble(n,x);}else throw new IllegalArgumentException("type");}}
    void close(){FutureTask<Void> task=new FutureTask<>(()->{closed=true;abort();return null;});if(handler.post(task))try{task.get();}catch(Exception ignored){}thread.quitSafely();}
}
