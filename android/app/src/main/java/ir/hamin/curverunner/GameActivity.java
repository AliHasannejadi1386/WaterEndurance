package ir.hamin.curverunner;

import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;

public final class GameActivity extends ComponentActivity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private WebView web;
    private FrameLayout root, splash;
    private View progressFill;
    private Insets safe = Insets.NONE;
    private boolean pageLoaded, revealing;
    private long lastBackPress;

    private void sendInsets() {
        if (!pageLoaded || web == null || isDestroyed()) return;
        String js = "(() => {const px=[" + safe.left + "," + safe.top + "," +
            safe.right + "," + safe.bottom + "];" +
            "['left','top','right','bottom'].forEach((s,i)=>document.documentElement.style" +
            ".setProperty('--native-'+s,Math.ceil(px[i]/(window.devicePixelRatio||1))+'px'));" +
            "window.dispatchEvent(new Event('safeareachange'));})()";
        web.evaluateJavascript(js, null);
    }

    private void applySystemBars() {
        if (root == null || isFinishing() || isDestroyed()) return;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), root);
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
        ViewCompat.requestApplyInsets(getWindow().getDecorView());
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            getWindow().setNavigationBarContrastEnforced(false);
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF061830);
        setContentView(root);
        applySystemBars();

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets cutout = insets.getInsets(
                WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.mandatorySystemGestures()
            );
            Insets topCutout = insets.getInsets(
                WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.captionBar()
            );
            Insets pad = Insets.of(cutout.left, topCutout.top, cutout.right, cutout.bottom);
            if (!safe.equals(pad)) {
                safe = pad;
                sendInsets();
            }
            return insets;
        });

        showSplash();
        initWebView();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (web != null && pageLoaded) {
                    web.evaluateJavascript(
                        "(() => {" +
                        "const panel = document.getElementById('waterPanel');" +
                        "if (panel && panel.classList.contains('open')) { document.getElementById('closeWater')?.click(); return 'handled'; }" +
                        "const st = document.body.dataset.state;" +
                        "if (st === 'playing') { document.getElementById('pause')?.click(); return 'handled'; }" +
                        "if (st === 'paused') { document.getElementById('continue')?.click(); return 'handled'; }" +
                        "if (st === 'over') { document.getElementById('home')?.click(); return 'handled'; }" +
                        "return 'menu';" +
                        "})()",
                        result -> {
                            if (result != null && result.contains("menu")) {
                                long now = System.currentTimeMillis();
                                if (now - lastBackPress < 1800) finish();
                                else lastBackPress = now;
                            }
                        }
                    );
                } else {
                    finish();
                }
            }
        });
    }

    private void showSplash() {
        float dp = getResources().getDisplayMetrics().density;
        splash = new FrameLayout(this);
        splash.setBackgroundColor(0xFF061830);
        splash.setClickable(true);
        root.addView(splash, new FrameLayout.LayoutParams(-1, -1));

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.ic_launcher);
        int iconSize = Math.round(96 * dp);
        FrameLayout.LayoutParams iconLp = new FrameLayout.LayoutParams(iconSize, iconSize, Gravity.CENTER);
        iconLp.bottomMargin = Math.round(20 * dp);
        splash.addView(icon, iconLp);

        FrameLayout track = new FrameLayout(this);
        GradientDrawable rail = new GradientDrawable();
        rail.setColor(0xFF10325A);
        rail.setCornerRadius(3 * dp);
        track.setBackground(rail);
        track.setClipToOutline(true);
        FrameLayout.LayoutParams trackLp = new FrameLayout.LayoutParams(Math.round(168 * dp), Math.round(6 * dp), Gravity.CENTER);
        trackLp.topMargin = Math.round(52 * dp);
        splash.addView(track, trackLp);

        progressFill = new View(this);
        progressFill.setBackground(new GradientDrawable(
            GradientDrawable.Orientation.LEFT_RIGHT,
            new int[]{0xFF18CAFF, 0xFF2CE9DC, 0xFFFFDF41}
        ));
        progressFill.setPivotX(0);
        progressFill.setScaleX(0.15f);
        track.addView(progressFill, new FrameLayout.LayoutParams(-1, -1));
        progressFill.animate().scaleX(0.75f).setDuration(900).start();
    }

    private void revealGame() {
        if (revealing || splash == null || isDestroyed()) return;
        revealing = true;
        if (progressFill != null) progressFill.animate().scaleX(1f).setDuration(160).start();
        splash.animate().alpha(0f).setStartDelay(160).setDuration(280).withEndAction(() -> {
            if (splash != null) {
                root.removeView(splash);
                splash = null;
                progressFill = null;
            }
        }).start();
    }

    private void initWebView() {
        try {
            web = new WebView(this);
        } catch (RuntimeException unavailable) {
            new android.app.AlertDialog.Builder(this)
                .setMessage("Enable or update Android System WebView to play Water Endurance.")
                .setPositiveButton(android.R.string.ok, (d, w) -> finish())
                .setOnCancelListener(d -> finish())
                .show();
            return;
        }
        web.setBackgroundColor(0xFF061830);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setLongClickable(false);
        web.setOnLongClickListener(v -> true);
        WebView.setWebContentsDebuggingEnabled(false);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/game/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();

        boolean hasBridge = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageLoaded = true;
                sendInsets();
                if (!hasBridge) root.postDelayed(GameActivity.this::revealGame, 350);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                WebResourceResponse resp = loader.shouldInterceptRequest(req.getUrl());
                return resp != null ? resp : new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, null);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return true;
            }
        });

        if (hasBridge) {
            WebViewCompat.addWebMessageListener(
                web,
                "CurveAndroid",
                Collections.singleton(ORIGIN),
                (view, msg, origin, isMainFrame, reply) -> {
                    if (!isMainFrame || isDestroyed()) return;
                    if ("ready".equals(msg.getData())) {
                        view.postVisualStateCallback(1, new WebView.VisualStateCallback() {
                            @Override
                            public void onComplete(long id) {
                                revealGame();
                            }
                        });
                    }
                }
            );
        }

        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(ORIGIN + "/game/index.html");
        // Safety fallback in case visual callback is delayed on older WebViews
        root.postDelayed(this::revealGame, 4500);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) applySystemBars();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (root != null) root.post(this::applySystemBars);
    }

    @Override
    protected void onPause() {
        if (web != null) {
            web.evaluateJavascript("if(document.body.dataset.state==='playing')document.getElementById('pause')?.click()", null);
            web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        applySystemBars();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
