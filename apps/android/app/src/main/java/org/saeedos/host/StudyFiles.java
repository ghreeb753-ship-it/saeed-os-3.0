package org.saeedos.host;
import android.content.ContentResolver;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.util.Base64;
import java.util.function.BooleanSupplier;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.system.Os;
import android.system.ErrnoException;
import android.system.OsConstants;
import org.json.JSONObject;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.security.MessageDigest;
import java.util.Locale;

/** App-private immutable hash storage. Source paths and object names are never accepted from imported HTML. */
final class StudyFiles {
    static final int HTML_LIMIT=16*1024*1024, FILE_LIMIT=256*1024*1024;
    private final File root;
    StudyFiles(File files){root=new File(files,"vault");}
    private static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte x:b)s.append(String.format(Locale.ROOT,"%02x",x&255));return s.toString();}
    private static void directory(File d)throws IOException{if(!d.isDirectory()&&!d.mkdirs())throw new IOException("storage directory");if(!d.getCanonicalFile().equals(d.getAbsoluteFile()))throw new IOException("unsafe directory");}
    private File object(String h)throws IOException{if(h==null||!h.matches("[a-f0-9]{64}"))throw new IOException("invalid hash");File f=new File(new File(new File(root,"objects"),h.substring(0,2)),h);if(!f.getCanonicalFile().equals(f.getAbsoluteFile()))throw new IOException("unsafe object");return f;}
    private static String text(byte[] b)throws CharacterCodingException{return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(b)).toString();}
    private boolean verify(File f,String hash,long size)throws Exception{if(!f.isFile()||f.length()!=size||!f.getCanonicalFile().equals(f.getAbsoluteFile()))return false;MessageDigest d=MessageDigest.getInstance("SHA-256");long n=0;try(InputStream in=new FileInputStream(f)){byte[] b=new byte[65536];int k;while((k=in.read(b))!=-1){n+=k;if(n>size)return false;d.update(b,0,k);}}return n==size&&hex(d.digest()).equals(hash);}
    JSONObject ingest(ContentResolver resolver,Uri uri)throws Exception{
        if(uri==null||!"content".equals(uri.getScheme()))throw new IOException("SAF content URI required");String name=null;try(Cursor c=resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){if(c!=null&&c.moveToFirst())name=c.getString(0);}if(name==null||name.length()>240||name.trim().isEmpty()||!name.equals(name.trim())||name.matches(".*[\\\\/<>:\"|?*\\p{Cntrl}].*")||name.endsWith(".")||name.matches("(?i)(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\\..*)?"))throw new IOException("unsafe filename");String lower=name.toLowerCase(Locale.ROOT);if(lower.endsWith(".saeed")||lower.endsWith(".zip"))throw new IOException("package importer not available");boolean html=lower.endsWith(".html")||lower.endsWith(".htm");String media=html?"text/html":resolver.getType(uri);if(media==null||media.length()>128||!media.matches("[-+a-zA-Z0-9.]+/[-+a-zA-Z0-9.]+"))media="application/octet-stream";
        directory(root);File pending=new File(root,"pending");directory(pending);File temp=File.createTempFile("saeed-",".partial",pending);long size=0;MessageDigest d=MessageDigest.getInstance("SHA-256");try{
            try(InputStream in=resolver.openInputStream(uri);FileOutputStream out=new FileOutputStream(temp)){if(in==null)throw new IOException("unreadable URI");byte[] b=new byte[65536];int k;while((k=in.read(b))!=-1){size+=k;if(size>(html?HTML_LIMIT:FILE_LIMIT))throw new IOException("file limit");d.update(b,0,k);out.write(b,0,k);}out.getFD().sync();}
            String hash=hex(d.digest());JSONObject result=new JSONObject().put("hash",hash).put("sizeBytes",size).put("filename",name).put("mediaType",media.toLowerCase(Locale.ROOT));if(html){if(size==0)throw new IOException("empty HTML");String decoded=text(java.nio.file.Files.readAllBytes(temp.toPath()));String metadata=LessonDescriptor.extract(decoded);result.put("metadataJson",metadata==null?JSONObject.NULL:metadata);}
            File target=object(hash);directory(target.getParentFile());try{Os.link(temp.getAbsolutePath(),target.getAbsolutePath());}catch(ErrnoException e){if(e.errno!=OsConstants.EEXIST)throw e;}if(!verify(target,hash,size))throw new IOException("stored blob corrupt");return result;
        }finally{if(!temp.delete()&&temp.exists())android.util.Log.w("Saeed","staging cleanup pending");}
    }
    String readHtml(String hash,long size)throws Exception{if(size<1||size>HTML_LIMIT)throw new IOException("HTML size");File f=object(hash);if(!verify(f,hash,size))throw new IOException("missing or corrupt lesson");byte[] b=java.nio.file.Files.readAllBytes(f.toPath());if(b.length!=size||!hex(MessageDigest.getInstance("SHA-256").digest(b)).equals(hash))throw new IOException("changed lesson");String html=text(b);if(html.indexOf('\0')>=0)throw new IOException("invalid HTML");return html;}

    private static final int SYNC_CHUNK=256*1024;
    private static final long SYNC_BUDGET=512L*1024*1024;
    private static void active(BooleanSupplier alive)throws IOException{if(!alive.getAsBoolean())throw new IOException("sync cancelled");}
    private static String digest(byte[] raw)throws Exception{return hex(MessageDigest.getInstance("SHA-256").digest(raw));}
    private static void available(SQLiteDatabase db,String hash)throws Exception{
        db.execSQL("INSERT INTO local_blobs(hash,state,verified_at) VALUES(?,'available',?) ON CONFLICT(hash) DO UPDATE SET state=excluded.state,verified_at=excluded.verified_at",new Object[]{hash,new java.time.format.DateTimeFormatterBuilder().appendInstant(3).toFormatter().format(java.time.Instant.now())});
    }
    private void receiveObject(SyncPeer peer,String hash,long size,BooleanSupplier alive)throws Exception{
        File target=object(hash);if(verify(target,hash,size))return;if(target.exists())throw new IOException("corrupt local object; repair required");
        directory(root);File pending=new File(root,"pending");directory(pending);File sync=new File(pending,"sync-download-v1");directory(sync);File temp=new File(sync,hash);
        if(!temp.getCanonicalFile().equals(temp.getAbsoluteFile())||temp.exists()&&!temp.isFile()||temp.length()>size)throw new IOException("unsafe partial");
        long stage=0;File[] files=sync.listFiles();if(files==null)throw new IOException("partial listing");for(File f:files){if(!f.isFile()||!f.getName().matches("[a-f0-9]{64}")||!f.getCanonicalFile().equals(f.getAbsoluteFile()))throw new IOException("unsafe staging");stage+=f.length();}if(stage+size-temp.length()>SYNC_BUDGET)throw new IOException("download quota");
        long offset=temp.length();try(RandomAccessFile out=new RandomAccessFile(temp,"rw")){out.seek(offset);while(offset<size){active(alive);int len=(int)Math.min(SYNC_CHUNK,size-offset);JSONObject r=peer.call(new JSONObject().put("action","blob").put("hash",hash).put("offset",offset).put("length",len));byte[] raw=Base64.getDecoder().decode(r.getString("bytes"));if(!hash.equals(r.getString("hash"))||r.getLong("size")!=size||r.getLong("offset")!=offset||raw.length!=len||!digest(raw).equals(r.getString("chunkHash")))throw new IOException("download checksum");out.write(raw);out.getFD().sync();offset+=raw.length;}}
        if(!verify(temp,hash,size)){temp.delete();throw new IOException("download hash mismatch");}
        active(alive);directory(target.getParentFile());try{Os.link(temp.getAbsolutePath(),target.getAbsolutePath());}catch(ErrnoException e){if(e.errno!=OsConstants.EEXIST)throw e;}if(!verify(target,hash,size))throw new IOException("corrupt promotion");temp.delete();
    }
    private void uploadObject(SyncPeer peer,File file,String hash,long size,long offset,BooleanSupplier alive)throws Exception{
        if(!verify(file,hash,size)||offset<0||offset>size)throw new IOException("unverified source or wrong offset");
        try(RandomAccessFile in=new RandomAccessFile(file,"r")){in.seek(offset);do{active(alive);int len=(int)Math.min(SYNC_CHUNK,size-offset);byte[] raw=new byte[len];in.readFully(raw);JSONObject r=peer.call(new JSONObject().put("action","blob-put").put("hash",hash).put("size",size).put("offset",offset).put("bytes",Base64.getEncoder().encodeToString(raw)).put("chunkHash",digest(raw)));if(r.getLong("offset")!=offset+len||r.getBoolean("complete")!=(offset+len==size))throw new IOException("upload acknowledgement");offset+=len;}while(offset<size);}
    }
    JSONObject synchronize(SyncPeer peer,SQLiteDatabase db,BooleanSupplier alive)throws Exception{
        java.util.ArrayList<String> hashes=new java.util.ArrayList<>();java.util.ArrayList<Long> sizes=new java.util.ArrayList<>();
        try(Cursor c=db.rawQuery("SELECT hash,size_bytes FROM blobs ORDER BY hash LIMIT 4097",null)){while(c.moveToNext()){hashes.add(c.getString(0));sizes.add(c.getLong(1));}}
        int received=0,sent=0,pending=0;long budget=0;
        if(hashes.size()>4096)throw new IOException("too many blobs in current sync");
        for(int i=0;i<hashes.size();i++){active(alive);String h=hashes.get(i);long n=sizes.get(i);if(n<0||n>FILE_LIMIT){pending++;continue;}File f=object(h);boolean local=verify(f,h,n);if(local)available(db,h);
            try{JSONObject remote=peer.call(new JSONObject().put("action","blob-status").put("hash",h));if(!remote.getBoolean("known")||remote.getLong("size")!=n||remote.optBoolean("corrupt")||remote.optBoolean("tooLarge")){pending++;continue;}
                boolean there=remote.getBoolean("available");if(local&&there)continue;if(!local&&!there){pending++;continue;}if(budget+n>SYNC_BUDGET){pending++;continue;}
                if(local){uploadObject(peer,f,h,n,remote.getLong("offset"),alive);sent++;}else{receiveObject(peer,h,n,alive);available(db,h);received++;}budget+=n;
            }catch(Exception e){active(alive);pending++;}
        }
        return new JSONObject().put("receivedFiles",received).put("sentFiles",sent).put("pendingFiles",pending);
    }
}

