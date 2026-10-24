package com.hassam.budget;

import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(BiometricVault.class);
        super.onCreate(savedInstanceState);
        if (BuildConfig.E2E) {
            // Test builds only (./gradlew assembleDebug -Pe2e): allow screenshots + DevTools for automation.
            WebView.setWebContentsDebuggingEnabled(true);
        } else {
            // Financial data: keep it out of the recent-apps snapshot, screenshots and screen recordings.
            getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        }
    }
}
