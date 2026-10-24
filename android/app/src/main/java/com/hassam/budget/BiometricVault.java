package com.hassam.budget;

import android.content.pm.PackageManager;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Stores a secret (the app's data key) encrypted by an Android Keystore AES key that can only be
 * used after a STRONG biometric match. The key is bound to the prompt via CryptoObject, so the
 * secret cannot be released by faking a "success" from JavaScript, and adding a new fingerprint
 * to the device permanently invalidates it.
 */
@CapacitorPlugin(name = "BiometricVault")
public class BiometricVault extends Plugin {

    private static final String ALIAS = "vaultly_biometric_key";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORM = "AES/GCM/NoPadding";
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_STRONG;

    private interface CipherAction {
        void run(Cipher cipher) throws Exception;
    }

    @PluginMethod
    public void status(PluginCall call) {
        int r = BiometricManager.from(getContext()).canAuthenticate(AUTH);
        JSObject o = new JSObject();
        o.put("available", r == BiometricManager.BIOMETRIC_SUCCESS);
        o.put("reason", reason(r));
        o.put("enrolled", hasKey());
        call.resolve(o);
    }

    @PluginMethod
    public void enable(PluginCall call) {
        String secret = call.getString("secret");
        if (secret == null || secret.isEmpty() || secret.length() > 512) {
            call.reject("Invalid secret", "INVALID");
            return;
        }
        try {
            deleteKey();
            Cipher cipher = Cipher.getInstance(TRANSFORM);
            cipher.init(Cipher.ENCRYPT_MODE, createKey());
            prompt(call, cipher, "Turn on fingerprint unlock", "Touch the sensor to confirm", c -> {
                byte[] ct = c.doFinal(secret.getBytes(StandardCharsets.UTF_8));
                JSObject o = new JSObject();
                o.put("ct", Base64.encodeToString(ct, Base64.NO_WRAP));
                o.put("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP));
                call.resolve(o);
            }, true);
        } catch (Exception e) {
            deleteKey();
            call.reject("Could not set up fingerprint unlock", "ERROR", e);
        }
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        String ct = call.getString("ct");
        String iv = call.getString("iv");
        if (ct == null || iv == null) {
            call.reject("Missing data", "INVALID");
            return;
        }
        try {
            SecretKey key = getKey();
            if (key == null) {
                call.reject("Fingerprint unlock is not set up", "NOT_ENROLLED");
                return;
            }
            Cipher cipher = Cipher.getInstance(TRANSFORM);
            try {
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            } catch (KeyPermanentlyInvalidatedException e) {
                // Fingerprints on the device changed since enrollment: the key is dead by design.
                deleteKey();
                call.reject("Fingerprints changed on this device", "INVALIDATED");
                return;
            }
            prompt(call, cipher, "Unlock Vaultly", "Use your fingerprint", c -> {
                byte[] pt = c.doFinal(Base64.decode(ct, Base64.NO_WRAP));
                JSObject o = new JSObject();
                o.put("secret", new String(pt, StandardCharsets.UTF_8));
                Arrays.fill(pt, (byte) 0);
                call.resolve(o);
            }, false);
        } catch (IllegalArgumentException e) {
            call.reject("Corrupt data", "INVALID");
        } catch (Exception e) {
            call.reject("Fingerprint unlock failed", "ERROR", e);
        }
    }

    @PluginMethod
    public void disable(PluginCall call) {
        deleteKey();
        call.resolve();
    }

    private void prompt(PluginCall call, Cipher cipher, String title, String subtitle, CipherAction onSuccess, boolean deleteOnFail) {
        getActivity().runOnUiThread(() -> {
            BiometricPrompt bp = new BiometricPrompt(
                (FragmentActivity) getActivity(),
                ContextCompat.getMainExecutor(getContext()),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        BiometricPrompt.CryptoObject co = result.getCryptoObject();
                        if (co == null || co.getCipher() == null) {
                            call.reject("No crypto object", "ERROR");
                            return;
                        }
                        try {
                            onSuccess.run(co.getCipher());
                        } catch (Exception e) {
                            if (deleteOnFail) deleteKey();
                            call.reject("Decryption failed", "ERROR", e);
                        }
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence msg) {
                        if (deleteOnFail) deleteKey();
                        String c;
                        switch (code) {
                            case BiometricPrompt.ERROR_USER_CANCELED:
                            case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
                            case BiometricPrompt.ERROR_CANCELED:
                                c = "CANCELLED";
                                break;
                            case BiometricPrompt.ERROR_LOCKOUT:
                            case BiometricPrompt.ERROR_LOCKOUT_PERMANENT:
                                c = "LOCKOUT";
                                break;
                            default:
                                c = "ERROR";
                        }
                        call.reject(msg.toString(), c);
                    }
                    // onAuthenticationFailed (finger not recognised): the system prompt stays open and
                    // counts attempts itself; after too many it raises ERROR_LOCKOUT above.
                }
            );
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setNegativeButtonText("Use password")
                .setAllowedAuthenticators(AUTH)
                .setConfirmationRequired(false)
                .build();
            bp.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        });
    }

    private SecretKey createKey() throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG); // every use needs a fresh match
        } else {
            b.setUserAuthenticationValidityDurationSeconds(-1);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            && getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)) {
            try {
                b.setIsStrongBoxBacked(true); // dedicated secure chip when the phone has one
                kg.init(b.build());
                return kg.generateKey();
            } catch (Exception ignored) {
                b.setIsStrongBoxBacked(false);
            }
        }
        kg.init(b.build());
        return kg.generateKey();
    }

    private SecretKey getKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        return (SecretKey) ks.getKey(ALIAS, null);
    }

    private boolean hasKey() {
        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE);
            ks.load(null);
            return ks.containsAlias(ALIAS);
        } catch (Exception e) {
            return false;
        }
    }

    private void deleteKey() {
        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE);
            ks.load(null);
            ks.deleteEntry(ALIAS);
        } catch (Exception ignored) {}
    }

    private static String reason(int r) {
        switch (r) {
            case BiometricManager.BIOMETRIC_SUCCESS: return "ok";
            case BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED: return "none_enrolled";
            case BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE: return "no_hardware";
            case BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED: return "security_update";
            default: return "unavailable";
        }
    }
}
