package com.kk.voltdash;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.DisplayCutout;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/**
 * Fullscreen WebView shell that runs the offline game from assets/index.html.
 * Targets API 36: edge-to-edge is always on, so the safe-area insets are pushed into the page as
 * CSS variables, and Back arrives through OnBackInvokedCallback on Android 13+.
 */
public class MainActivity extends Activity {
    private static final String ASSET_ROOT = "file:///android_asset/";
    private WebView webView;
    /** Last safe-area insets as a JS snippet; re-applied when the page (re)loads. */
    private String insetsJs;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            // Draw into the cutout area too; the page keeps its HUD out of it via the insets below.
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT < 30) window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(20, 10, 34));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // the save lives in localStorage
        settings.setMediaPlaybackRequiresUserGesture(false);
        // Lock the WebView down: the game is one bundled page with no network, files or popups.
        // (file:///android_asset/ keeps working with file access off.)
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= 33) Api33.noAutoDark(settings);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return url == null || !url.startsWith(ASSET_ROOT); // never navigate away from the game
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (insetsJs != null) view.evaluateJavascript(insetsJs, null);
            }
        });
        webView.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                pushInsets(insets);
                return v.onApplyWindowInsets(insets);
            }
        });

        setContentView(webView);
        enterImmersiveMode();
        if (Build.VERSION.SDK_INT >= 33) Api33.registerBack(this);
        webView.loadUrl(ASSET_ROOT + "index.html");
    }

    /**
     * Hand the safe area to the page as --sat/--sar/--sab/--sal (CSS px), next to env(safe-area-inset-*),
     * which not every WebView version fills in. Uses the stable insets (bars counted even while hidden),
     * so a swiped-in transient bar never covers a HUD button.
     */
    private void pushInsets(WindowInsets insets) {
        int t, r, b, l;
        if (Build.VERSION.SDK_INT >= 30) {
            int[] s = Api30.safeArea(insets);
            t = s[0]; r = s[1]; b = s[2]; l = s[3];
        } else {
            t = insets.getStableInsetTop();
            r = insets.getStableInsetRight();
            b = insets.getStableInsetBottom();
            l = insets.getStableInsetLeft();
            if (Build.VERSION.SDK_INT >= 28) {
                DisplayCutout c = insets.getDisplayCutout();
                if (c != null) {
                    t = Math.max(t, c.getSafeInsetTop());
                    r = Math.max(r, c.getSafeInsetRight());
                    b = Math.max(b, c.getSafeInsetBottom());
                    l = Math.max(l, c.getSafeInsetLeft());
                }
            }
        }
        float d = getResources().getDisplayMetrics().density;
        String js = "(function(s){s.setProperty('--sat','" + Math.round(t / d) + "px');s.setProperty('--sar','"
                + Math.round(r / d) + "px');s.setProperty('--sab','" + Math.round(b / d) + "px');s.setProperty('--sal','"
                + Math.round(l / d) + "px')})(document.documentElement.style)";
        if (js.equals(insetsJs)) return;
        insetsJs = js;
        webView.evaluateJavascript(js, null);
    }

    private void enterImmersiveMode() {
        if (Build.VERSION.SDK_INT >= 30) {
            Api30.hideBars(getWindow());
            return;
        }
        webView.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    /** Back button: the page walks sheet -> pause -> home -> "exit"; only "exit" closes the app. */
    void handleBack() {
        if (webView == null) return;
        webView.evaluateJavascript("window.__onBack?window.__onBack():'exit'", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                // evaluateJavascript returns JSON, so a JS string arrives quoted.
                if ("\"exit\"".equals(value)) finish();
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersiveMode();
    }

    @Override
    protected void onPause() {
        // Ask the game to pause before the WebView stops running its frame loop.
        webView.evaluateJavascript("window.__pause&&window.__pause()", null);
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
        // v6: wake the AudioContext again (Android suspends it in the background)
        webView.evaluateJavascript("window.__resume&&window.__resume()", null);
        enterImmersiveMode();
    }

    /** Android 12 and older (and 13+ never calls it, because enableOnBackInvokedCallback is on). */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /** API 30+ calls, kept out of MainActivity so older devices never load these classes. */
    static final class Api30 {
        static void hideBars(Window window) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController c = window.getInsetsController();
            if (c == null) return;
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        }

        static int[] safeArea(WindowInsets insets) {
            Insets i = insets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            return new int[] {i.top, i.right, i.bottom, i.left};
        }
    }

    /** API 33+: predictive back (the only Back path on Android 16 at targetSdk 36) and WebView darkening. */
    static final class Api33 {
        static void registerBack(final MainActivity activity) {
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, new OnBackInvokedCallback() {
                        @Override
                        public void onBackInvoked() {
                            activity.handleBack();
                        }
                    });
        }

        static void noAutoDark(WebSettings settings) {
            settings.setAlgorithmicDarkeningAllowed(false); // the game paints its own dark palette
        }
    }
}
