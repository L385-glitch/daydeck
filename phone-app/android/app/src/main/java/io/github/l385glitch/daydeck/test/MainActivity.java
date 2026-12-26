package io.github.l385glitch.daydeck.test;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/** Shows the phone app (client/, built with `npm run build:app`) that is packed into this app. */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Back: close an open window, else the previous page, else leave the app (it stays ready).
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null) {
                    finish();
                    return;
                }
                WebView page = getBridge().getWebView();
                page.evaluateJavascript("!!(window.daydeckBack && window.daydeckBack())", closed -> {
                    if ("true".equals(closed)) return;
                    if (page.canGoBack()) page.goBack();
                    else moveTaskToBack(true);
                });
            }
        });
    }
}
