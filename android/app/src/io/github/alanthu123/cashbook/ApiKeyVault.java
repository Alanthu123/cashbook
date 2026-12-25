package io.github.alanthu123.cashbook;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class ApiKeyVault {
    private static final String ALIAS = "cashbook_deepseek_api";
    private final SharedPreferences preferences;

    ApiKeyVault(Context context) {
        preferences = context.getSharedPreferences("cashbook_local_settings", Context.MODE_PRIVATE);
    }

    boolean hasKey() {
        return preferences.contains("deepseek_cipher");
    }

    void save(String value) throws Exception {
        String entered = value.trim();
        if (!entered.matches("[!-~]{1,256}")) throw new IllegalArgumentException("请输入有效的 DeepSeek API 密钥");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] encrypted = cipher.doFinal(entered.getBytes(StandardCharsets.UTF_8));
        // Save is already on the worker thread. Do not report success until
        // both values are written and the device can actually decrypt them.
        boolean saved = preferences.edit().putString("deepseek_cipher", Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .putString("deepseek_iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).commit();
        if (!saved || !entered.equals(read())) throw new IllegalArgumentException("未能验证密钥保存，请检查设备空间后重试");
    }

    void clear() {
        if (!preferences.edit().remove("deepseek_cipher").remove("deepseek_iv").commit()) {
            throw new IllegalArgumentException("未能确认移除密钥，请稍后再试");
        }
    }

    String read() {
        if (!hasKey()) throw new IllegalArgumentException("请在设置里填写 DeepSeek API 密钥");
        try {
            byte[] encrypted = Base64.decode(preferences.getString("deepseek_cipher", ""), Base64.NO_WRAP);
            byte[] iv = Base64.decode(preferences.getString("deepseek_iv", ""), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
        } catch (Exception error) {
            throw new IllegalArgumentException("密钥暂时无法读取，请解锁手机并重试。仍无法读取时请重新保存。");
        }
    }

    private SecretKey key(boolean create) throws Exception {
        KeyStore storage = KeyStore.getInstance("AndroidKeyStore");
        storage.load(null);
        SecretKey existing = (SecretKey) storage.getKey(ALIAS, null);
        if (existing != null) return existing;
        if (!create) throw new IllegalStateException("本机密钥暂不可用");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return generator.generateKey();
    }
}
