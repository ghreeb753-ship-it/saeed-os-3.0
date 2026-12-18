package org.saeedos.host;
import android.content.ContentResolver;
import android.database.Cursor;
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
    static final int HTML_LIMIT=1024*1024, FILE_LIMIT=256*1024*1024;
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
            String hash=hex(d.digest());JSONObject result=new JSONObject().put("hash",hash).put("sizeBytes",size).put("filename",name).put("mediaType",media.toLowerCase(Locale.ROOT));if(html){if(size==0)throw new IOException("empty HTML");String decoded=text(java.nio.file.Files.readAllBytes(temp.toPath()));if(decoded.indexOf('\0')>=0)throw new IOException("invalid HTML");result.put("text",decoded);}
            File target=object(hash);directory(target.getParentFile());try{Os.link(temp.getAbsolutePath(),target.getAbsolutePath());}catch(ErrnoException e){if(e.errno!=OsConstants.EEXIST)throw e;}if(!verify(target,hash,size))throw new IOException("stored blob corrupt");return result;
        }finally{if(!temp.delete()&&temp.exists())android.util.Log.w("Saeed","staging cleanup pending");}
    }
    String readHtml(String hash,long size)throws Exception{if(size<1||size>HTML_LIMIT)throw new IOException("HTML size");File f=object(hash);if(!verify(f,hash,size))throw new IOException("missing or corrupt lesson");byte[] b=java.nio.file.Files.readAllBytes(f.toPath());if(b.length!=size||!hex(MessageDigest.getInstance("SHA-256").digest(b)).equals(hash))throw new IOException("changed lesson");return text(b);}
}
