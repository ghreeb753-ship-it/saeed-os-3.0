package org.saeedos.host;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Base64;
import java.util.Arrays;

/** Device-private, single-peer credential storage. Only native code may access it;
 * the UI must also commit/revoke sync_trust_v1 separately before conducting exchange. */
final class SyncPeerStore {
    private static final String ALIAS="saeed.sync-pairing.v1",PREF="selected-peer";
    private final SharedPreferences preferences;
    SyncPeerStore(Context context){preferences=context.getSharedPreferences("saeed-sync-private-v1",Context.MODE_PRIVATE);}
    private KeyStore keys()throws Exception{KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);return store;}
    private SecretKey key(boolean create)throws Exception{
        KeyStore store=keys();if(store.containsAlias(ALIAS))return (SecretKey)store.getKey(ALIAS,null);
        if(!create)throw new IllegalStateException("pairing key unavailable");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build());return generator.generateKey();
    }
    private static byte[] aad(String localId){return ("saeed.sync-pairing.v1:"+SyncTlsTransport.id(localId)).getBytes(StandardCharsets.UTF_8);}
    synchronized void saveConfirmed(String descriptor,String localId)throws Exception{
        // Verify identity, certificate and field bounds before persisting the confirmed offer.
        new SyncPeer(descriptor,localId);
        Cipher encrypt=Cipher.getInstance("AES/GCM/NoPadding");encrypt.init(Cipher.ENCRYPT_MODE,key(true));encrypt.updateAAD(aad(localId));
        byte[] plain=descriptor.getBytes(StandardCharsets.UTF_8),iv=encrypt.getIV();
        try{
            if(iv.length!=12)throw new IllegalStateException("unexpected IV size");
            byte[] cipher=encrypt.doFinal(plain),encoded=new byte[iv.length+cipher.length];System.arraycopy(iv,0,encoded,0,iv.length);System.arraycopy(cipher,0,encoded,iv.length,cipher.length);
            if(!preferences.edit().putString(PREF,Base64.getEncoder().encodeToString(encoded)).commit())throw new IllegalStateException("unable to persist pairing");
        }finally{Arrays.fill(plain,(byte)0);}
    }
    synchronized SyncPeer load(String localId)throws Exception{
        String value=preferences.getString(PREF,null);if(value==null)return null;
        if(value.length()>100000)throw new IllegalStateException("invalid stored pairing");byte[] encoded=Base64.getDecoder().decode(value);
        if(encoded.length<28)throw new IllegalStateException("invalid stored pairing");
        Cipher decrypt=Cipher.getInstance("AES/GCM/NoPadding");decrypt.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,encoded,0,12));decrypt.updateAAD(aad(localId));
        byte[] plain=decrypt.doFinal(encoded,12,encoded.length-12);
        try{return new SyncPeer(new String(plain,StandardCharsets.UTF_8),localId);}finally{Arrays.fill(plain,(byte)0);}
    }
    synchronized void forget()throws Exception{
        if(!preferences.edit().remove(PREF).commit())throw new IllegalStateException("unable to forget pairing");
        KeyStore store=keys();if(store.containsAlias(ALIAS))store.deleteEntry(ALIAS);
    }
}
