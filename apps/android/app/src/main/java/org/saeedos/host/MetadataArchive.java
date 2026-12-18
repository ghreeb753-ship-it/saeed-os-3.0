package org.saeedos.host;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.zip.*;
/** Bounded, manifest-only ZIP reader. No extraction or execution. */
final class MetadataArchive {
    static final int LIMIT=2_000_000, ARCHIVE_LIMIT=2_100_000;
    static String read(InputStream input,File cache)throws IOException{
        File temp=File.createTempFile("saeed-meta-",".zip",cache);
        try{
            try(FileOutputStream out=new FileOutputStream(temp)){byte[] b=new byte[8192];int n,total=0;while((n=input.read(b))!=-1){total+=n;if(total>ARCHIVE_LIMIT)throw new IOException("archive limit");out.write(b,0,n);}}
            try(ZipFile z=new ZipFile(temp)){
                if(z.size()!=1)throw new IOException("only manifest-only packages supported");
                ZipEntry e=z.entries().nextElement();if(!e.getName().equals("manifest.json")||e.isDirectory()||e.getSize()<1||e.getSize()>LIMIT||e.getCompressedSize()<1||e.getSize()>e.getCompressedSize()*200L)throw new IOException("invalid manifest entry");
                ByteArrayOutputStream out=new ByteArrayOutputStream();CRC32 crc=new CRC32();try(InputStream in=z.getInputStream(e)){byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>LIMIT)throw new IOException("manifest limit");out.write(b,0,n);crc.update(b,0,n);}}
                if(out.size()!=e.getSize()||crc.getValue()!=e.getCrc())throw new IOException("ZIP integrity");
                return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(out.toByteArray())).toString();
            }
        }finally{if(!temp.delete())temp.deleteOnExit();}
    }
}
