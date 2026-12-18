package org.saeedos.host;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.io.IOException;
import java.util.Set;

/** Explicit manual pairing credential parser; not exposed as a JavascriptInterface.
 * The future native pairing screen must confirm device IDs/certificate fingerprint and store
 * the credential in protected storage before enabling the controller. */
final class SyncPeer {
    final String serverId,host,certificatePin;private final SyncTlsTransport transport;
    SyncPeer(String descriptor,String actualLocalId)throws Exception{
        if(descriptor==null||descriptor.length()>35000)throw new IllegalArgumentException("invalid pairing descriptor");
        JSONObject o=new JSONObject(descriptor);Set<String> keys=Set.of("format","version","host","port","serverId","clientId","certificateDer","certificatePin","secret");
        if(o.length()!=keys.size())throw new IllegalArgumentException("invalid pairing fields");
        for(String key:keys)if(!o.has(key))throw new IllegalArgumentException("missing pairing field");
        if(!"saeed.pairing".equals(o.get("format"))||!(o.get("version") instanceof Integer)||o.getInt("version")!=1||!(o.get("port") instanceof Integer))throw new IllegalArgumentException("invalid pairing format");
        serverId=SyncTlsTransport.id(o.getString("serverId"));String clientId=SyncTlsTransport.id(o.getString("clientId"));
        if(!clientId.equals(actualLocalId)||serverId.equals(clientId))throw new IllegalArgumentException("pairing identity mismatch");
        host=SyncTlsTransport.privateHost(o.getString("host"));certificatePin=o.getString("certificatePin");
        transport=new SyncTlsTransport(host,o.getInt("port"),clientId,o.getString("secret"),Base64.getDecoder().decode(o.getString("certificateDer")),o.getString("certificatePin"));
    }
    JSONObject call(JSONObject request)throws Exception{
        String action=request.getString("action");if(!Set.of("inventory","pull","push","blob","blob-status","blob-put").contains(action))throw new IllegalArgumentException("unknown sync action");
        JSONObject reply=new JSONObject(new String(transport.call(request.toString().getBytes(StandardCharsets.UTF_8)),StandardCharsets.UTF_8));
        if(reply.length()!=3||!Boolean.TRUE.equals(reply.get("ok"))||!serverId.equals(reply.get("senderId")))throw new IOException("wrong peer response");
        return reply.getJSONObject("result");
    }
}
