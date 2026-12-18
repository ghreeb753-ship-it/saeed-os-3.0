package org.saeedos.host;

import javax.net.ssl.*;
import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.*;
import java.util.Locale;

/** Native, per-peer HTTPS transport for explicit local pairing. No WebView, discovery,
 * arbitrary URL, global trust changes, or certificate bypass. Not started automatically. */
final class SyncTlsTransport {
    static final int LIMIT=4*1024*1024;
    private final String host,localId,secret;
    private final int port;
    private final byte[] pin;
    private final SSLSocketFactory factory;
    static String privateHost(String host){
        if(host==null||!host.matches("(?:0|[1-9][0-9]{0,2})(?:\\.(?:0|[1-9][0-9]{0,2})){3}"))throw new IllegalArgumentException("private IPv4 literal required");
        String[] octets=host.split("\\.");int a=Integer.parseInt(octets[0]),b=Integer.parseInt(octets[1]);for(String octet:octets)if(Integer.parseInt(octet)>255)throw new IllegalArgumentException("invalid IPv4");
        if(!(a==10||a==172&&b>=16&&b<=31||a==192&&b==168||host.equals("127.0.0.1")))throw new IllegalArgumentException("private IPv4 required");return host;
    }
    static String id(String value){if(value==null||!value.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"))throw new IllegalArgumentException("invalid peer id");return value;}
    static byte[] digest(byte[] data)throws GeneralSecurityException{return MessageDigest.getInstance("SHA-256").digest(data);}
    private static byte[] hex(String value){if(value==null||!value.matches("[0-9a-f]{64}"))throw new IllegalArgumentException("invalid fingerprint");byte[] result=new byte[32];for(int i=0;i<32;i++)result[i]=(byte)Integer.parseInt(value.substring(i*2,i*2+2),16);return result;}
    SyncTlsTransport(String host,int port,String localId,String secret,byte[] certificateDer,String fingerprint)throws GeneralSecurityException,IOException {
        this.host=privateHost(host);if(port<1||port>65535)throw new IllegalArgumentException("invalid port");this.port=port;this.localId=id(localId);
        if(secret==null||!secret.matches("[0-9a-f]{64}"))throw new IllegalArgumentException("invalid pairing secret");this.secret=secret;
        if(certificateDer==null||certificateDer.length==0||certificateDer.length>16384)throw new IllegalArgumentException("invalid certificate length");pin=hex(fingerprint);
        X509Certificate cert=(X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(certificateDer));cert.checkValidity();
        if(!MessageDigest.isEqual(pin,digest(cert.getEncoded()))||!MessageDigest.isEqual(certificateDer,cert.getEncoded()))throw new CertificateException("certificate pin mismatch");
        KeyStore anchors=KeyStore.getInstance(KeyStore.getDefaultType());anchors.load(null,null);anchors.setCertificateEntry("saeed-peer",cert);
        TrustManagerFactory trust=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());trust.init(anchors);
        X509TrustManager delegate=null;for(TrustManager manager:trust.getTrustManagers())if(manager instanceof X509TrustManager){delegate=(X509TrustManager)manager;break;}
        if(delegate==null)throw new GeneralSecurityException("X509 trust manager unavailable");
        final X509TrustManager base=delegate;
        X509TrustManager exact=new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return base.getAcceptedIssuers();}
            public void checkClientTrusted(X509Certificate[] chain,String auth)throws CertificateException{throw new CertificateException("client authentication not used");}
            public void checkServerTrusted(X509Certificate[] chain,String auth)throws CertificateException{
                base.checkServerTrusted(chain,auth);if(!isPinned(chain))throw new CertificateException("certificate pin mismatch");
            }
        };
        SSLContext context=SSLContext.getInstance("TLSv1.3");context.init(null,new TrustManager[]{exact},null);factory=new OnlyTls13(context.getSocketFactory());
    }
    private boolean isPinned(java.security.cert.Certificate[] chain){
        try{return chain!=null&&chain.length>0&&MessageDigest.isEqual(pin,digest(chain[0].getEncoded()));}catch(GeneralSecurityException e){return false;}
    }
    // Call on a native worker, not the UI thread. Caller must validate the response schema/sender.
    byte[] call(byte[] request)throws IOException {
        if(request==null||request.length==0||request.length>LIMIT)throw new IOException("sync request exceeds size bound");
        HttpsURLConnection connection=(HttpsURLConnection)new URL("https",host,port,"/sync").openConnection(Proxy.NO_PROXY);
        try{
            connection.setSSLSocketFactory(factory);
            // The out-of-band exact certificate identifies the local device, not a public DNS name.
            connection.setHostnameVerifier((name,session)->{try{return name.equals(host)&&isPinned(session.getPeerCertificates());}catch(SSLPeerUnverifiedException e){return false;}});
            connection.setInstanceFollowRedirects(false);connection.setUseCaches(false);connection.setConnectTimeout(10000);connection.setReadTimeout(20000);
            connection.setRequestMethod("POST");connection.setDoOutput(true);connection.setFixedLengthStreamingMode(request.length);
            connection.setRequestProperty("Content-Type","application/json");connection.setRequestProperty("Accept","application/json");
            connection.setRequestProperty("Authorization","Bearer "+secret);connection.setRequestProperty("X-Saeed-Peer",localId);
            // The handshake trust manager enforces the exact leaf pin before any HTTP credentials.
            // Check the negotiated certificate again before writing the application body.
            connection.connect();try{if(!isPinned(connection.getServerCertificates()))throw new SSLPeerUnverifiedException("certificate pin mismatch");}catch(IllegalStateException e){throw new IOException("TLS peer unavailable",e);}
            try(OutputStream out=connection.getOutputStream()){out.write(request);}
            if(connection.getResponseCode()!=200)throw new IOException("sync request refused");
            String contentType=connection.getContentType();if(contentType==null||!contentType.toLowerCase(Locale.ROOT).startsWith("application/json"))throw new IOException("invalid sync response");
            if(connection.getContentLengthLong()>LIMIT)throw new IOException("sync response exceeds size bound");
            try(InputStream in=connection.getInputStream();ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
                byte[] buf=new byte[8192];int n,total=0;while((n=in.read(buf))!=-1){total+=n;if(total>LIMIT)throw new IOException("sync response exceeds size bound");bytes.write(buf,0,n);}return bytes.toByteArray();
            }
        }finally{connection.disconnect();}
    }
    private static final class OnlyTls13 extends SSLSocketFactory {
        private final SSLSocketFactory base;
        OnlyTls13(SSLSocketFactory b){base=b;}
        private Socket only(Socket socket)throws IOException{if(!(socket instanceof SSLSocket)){socket.close();throw new IOException("TLS socket required");}try{((SSLSocket)socket).setEnabledProtocols(new String[]{"TLSv1.3"});return socket;}catch(IllegalArgumentException e){socket.close();throw new IOException("TLS 1.3 unavailable",e);}}
        public String[] getDefaultCipherSuites(){return base.getDefaultCipherSuites();}
        public String[] getSupportedCipherSuites(){return base.getSupportedCipherSuites();}
        public Socket createSocket()throws IOException{return only(base.createSocket());}
        public Socket createSocket(Socket s,String h,int p,boolean close)throws IOException{return only(base.createSocket(s,h,p,close));}
        public Socket createSocket(String h,int p)throws IOException{return only(base.createSocket(h,p));}
        public Socket createSocket(String h,int p,InetAddress a,int l)throws IOException{return only(base.createSocket(h,p,a,l));}
        public Socket createSocket(InetAddress a,int p)throws IOException{return only(base.createSocket(a,p));}
        public Socket createSocket(InetAddress a,int p,InetAddress l,int lp)throws IOException{return only(base.createSocket(a,p,l,lp));}
    }
}
