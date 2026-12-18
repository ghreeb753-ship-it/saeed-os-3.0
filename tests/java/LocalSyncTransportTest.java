package org.saeedos.host;

import java.nio.file.*;
import java.time.Instant;

/** Standalone JVM check of the same native transport compiled into Android.
 * All credentials below are generated disposable test fixtures. */
public final class LocalSyncTransportTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    private static void refused(Checked f)throws Exception{boolean refused=false;try{f.run();}catch(Exception e){refused=true;}check(refused);}
    private interface Checked{void run()throws Exception;}
    public static void main(String[] args)throws Exception{
        String host=args[0],peer=args[2],pem=Files.readString(Path.of(args[3])),pin=args[4],otherPem=Files.readString(Path.of(args[5])),otherPin=args[6];
        int port=Integer.parseInt(args[1]);String token="1".repeat(64);Instant expiry=Instant.now().plusSeconds(120);
        check(LocalSyncTransport.privateAddress(host));for(String invalid:new String[]{"127.0.0.1","0.0.0.0","8.8.8.8","192.168.1.300","192.168.01.2","::1","172.32.1.1"})check(!LocalSyncTransport.privateAddress(invalid));
        refused(()->new LocalSyncTransport(host,port,token,pem,"0".repeat(64),expiry));
        refused(()->new LocalSyncTransport(host,port,token,pem,pin,Instant.now().minusSeconds(1)));
        try(LocalSyncTransport c=new LocalSyncTransport(host,port,token,pem,pin,expiry)){
            String response=c.request(peer,"{\"action\":\"inventory\"}");check(response.contains("\"ok\":true")&&response.contains("\"clocks\""));
            c.close();refused(()->c.request(peer,"{\"action\":\"inventory\"}"));
        }
        try(LocalSyncTransport c=new LocalSyncTransport(host,port,token,otherPem,otherPin,expiry)){refused(()->c.request(peer,"{\"action\":\"inventory\"}"));}
        try(LocalSyncTransport c=new LocalSyncTransport(host,port,"2".repeat(64),pem,pin,expiry)){refused(()->c.request(peer,"{\"action\":\"inventory\"}"));}
        System.out.println("PASS: Java native TLS 1.3 transport, exact certificate, wrong pin/secret, expiry and close.");
    }
}
