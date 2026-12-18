package org.saeedos.host;
import java.nio.file.*;
public final class SyncTlsSmoke {
    public static void main(String[] a) throws Exception {
        if(a.length!=7)throw new IllegalArgumentException("arguments");
        SyncTlsTransport client=new SyncTlsTransport(a[0],Integer.parseInt(a[1]),a[2],a[3],Files.readAllBytes(Path.of(a[4])),a[5]);
        System.out.write(client.call(Files.readAllBytes(Path.of(a[6]))));
    }
}
