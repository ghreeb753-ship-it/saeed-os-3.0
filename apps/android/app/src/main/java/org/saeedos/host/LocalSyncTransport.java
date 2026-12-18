package org.saeedos.host;

import javax.net.ssl.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.*;
import java.time.Instant;
import java.util.*;

/** Native, direct private IPv4 TLS client; never alters global trust or sends
 * credentials to a WebView. The exact certificate must be confirmed out of band. */
final class LocalSyncTransport implements AutoCloseable {
    private static final int LIMIT=4*1024*1024;
    private final String host,secret;
    private final int port;
    private final Instant expires;
    private final byte[] pin;
    private final SSLSocketFactory sockets;
    private volatile HttpsURLConnection active;
    private volatile boolean closed;

    static boolean privateAddress(String s){
        if(s==null||!s.matches("(0|[1-9][0-9]{0,2})(\\.(0|[1-9][0-9]{0,2})){3}"))return false;
        String[] p=s.split("\\.");int a=Integer.parseInt(p[0]),b=Integer.parseInt(p[1]);
        for(String x:p)if(Integer.parseInt(x)>255)return false;
        return a==10||a==192&&b==168||a==172&&b>=16&&b<=31||a==169&&b==254;
    }
    static String hex(byte[] bytes){StringBuilder s=new StringBuilder();for(byte b:bytes)s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();}
    private static byte[] digest(X509Certificate c)throws CertificateException{try{return MessageDigest.getInstance("SHA-256").digest(c.getEncoded());}catch(GeneralSecurityException e){throw new CertificateException("invalid certificate",e);}}
    private static boolean san(X509Certificate c,String host)throws CertificateException{
        Collection<List<?>> names=c.getSubjectAlternativeNames();if(names==null)return false;
        for(List<?> n:names)if(n.size()==2&&Integer.valueOf(7).equals(n.get(0))&&host.equals(n.get(1)))return true;return false;
    }
    LocalSyncTransport(String host,int port,String secret,String pem,String fingerprint,Instant expires)throws Exception{
        if(!privateAddress(host)||port<1024||port>65535||!secret.matches("[a-f0-9]{64}")||!fingerprint.matches("[a-f0-9]{64}")||pem.length()>16384||!expires.isAfter(Instant.now())||expires.isAfter(Instant.now().plusSeconds(900)))throw new GeneralSecurityException("invalid descriptor");
        this.host=host;this.port=port;this.secret=secret;this.expires=expires;
        CertificateFactory factory=CertificateFactory.getInstance("X.509");
        X509Certificate expected=(X509Certificate)factory.generateCertificate(new ByteArrayInputStream(pem.getBytes(StandardCharsets.US_ASCII)));
        expected.checkValidity();if(expected.getNotAfter().toInstant().isBefore(expires)||!san(expected,host))throw new CertificateException("certificate address or expiry mismatch");
        pin=digest(expected);if(!hex(pin).equals(fingerprint))throw new CertificateException("certificate pin mismatch");
        X509TrustManager exact=new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[]{expected};}
            public void checkClientTrusted(X509Certificate[] c,String auth)throws CertificateException{throw new CertificateException("client trust not supported");}
            public void checkServerTrusted(X509Certificate[] c,String auth)throws CertificateException{
                if(c==null||c.length<1||!MessageDigest.isEqual(pin,digest(c[0]))||!san(c[0],host))throw new CertificateException("certificate pin mismatch");
                c[0].checkValidity();
            }
        };
        SSLContext context=SSLContext.getInstance("TLSv1.3");context.init(null,new TrustManager[]{exact},new SecureRandom());
        sockets=new OnlyTls13(context.getSocketFactory());
    }
    private static final class OnlyTls13 extends SSLSocketFactory{
        private final SSLSocketFactory delegate;OnlyTls13(SSLSocketFactory d){delegate=d;}
        private Socket configure(Socket s){((SSLSocket)s).setEnabledProtocols(new String[]{"TLSv1.3"});return s;}
        public String[] getDefaultCipherSuites(){return delegate.getDefaultCipherSuites();}
        public String[] getSupportedCipherSuites(){return delegate.getSupportedCipherSuites();}
        public Socket createSocket()throws IOException{return configure(delegate.createSocket());}
        public Socket createSocket(Socket s,String h,int p,boolean a)throws IOException{return configure(delegate.createSocket(s,h,p,a));}
        public Socket createSocket(String h,int p)throws IOException{return configure(delegate.createSocket(h,p));}
        public Socket createSocket(String h,int p,InetAddress l,int lp)throws IOException{return configure(delegate.createSocket(h,p,l,lp));}
        public Socket createSocket(InetAddress h,int p)throws IOException{return configure(delegate.createSocket(h,p));}
        public Socket createSocket(InetAddress h,int p,InetAddress l,int lp)throws IOException{return configure(delegate.createSocket(h,p,l,lp));}
    }
    String request(String localId,String json)throws Exception{
        if(closed||!expires.isAfter(Instant.now())||!localId.matches("[a-f0-9-]{36}"))throw new IOException("inactive session");
        byte[] body=json.getBytes(StandardCharsets.UTF_8);if(body.length>LIMIT)throw new IOException("message too large");
        HttpsURLConnection c=(HttpsURLConnection)new URL("https",host,port,"/sync").openConnection(Proxy.NO_PROXY);
        active=c;
        try{
            if(closed)throw new IOException("session closed");int ms=(int)Math.max(1,Math.min(20000,expires.toEpochMilli()-Instant.now().toEpochMilli()));
            c.setSSLSocketFactory(sockets);c.setHostnameVerifier((name,session)->{try{return host.equals(name)&&MessageDigest.isEqual(pin,digest((X509Certificate)session.getPeerCertificates()[0]));}catch(Exception e){return false;}});
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setConnectTimeout(ms);c.setReadTimeout(ms);c.setDoOutput(true);c.setRequestMethod("POST");c.setFixedLengthStreamingMode(body.length);
            c.setRequestProperty("Content-Type","application/json");c.setRequestProperty("Authorization","Bearer "+secret);c.setRequestProperty("X-Saeed-Peer",localId);c.setRequestProperty("Connection","close");
            try(OutputStream out=c.getOutputStream()){out.write(body);}
            if(c.getResponseCode()!=200)throw new IOException("request refused");
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(closed||!expires.isAfter(Instant.now())||out.size()+n>LIMIT)throw new IOException("response refused");out.write(buf,0,n);}
                if(closed||!expires.isAfter(Instant.now()))throw new IOException("session expired");
                return new String(out.toByteArray(),StandardCharsets.UTF_8);
            }
        }finally{c.disconnect();active=null;}
    }
    @Override public void close(){closed=true;HttpsURLConnection c=active;if(c!=null)c.disconnect();}
}
