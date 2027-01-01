package com.matjark.tasks;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends AppCompatActivity {

    private static final String APP_URL = "https://matjark.vercel.app/";
    private static final int REQ_NOTIFICATIONS = 1001;

    private WebView webView;
    private SwipeRefreshLayout swipeRefresh;
    private ValueCallback<Uri[]> filePathCallback;
    private long lastBackPressTime = 0L;

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
        registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                if (result.getData().getClipData() != null) {
                    int count = result.getData().getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = result.getData().getClipData().getItemAt(i).getUri();
                    }
                } else if (result.getData().getData() != null) {
                    results = new Uri[]{result.getData().getData()};
                } else if (result.getData().getDataString() != null) {
                    results = new Uri[]{Uri.parse(result.getData().getDataString())};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        });

    @SuppressLint({"SetJavaScriptEnabled", "BatteryLife"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor("#0b1426"));
        setContentView(R.layout.activity_main);

        TaskMonitorService.createChannelsStatic(this);
        requestNotificationPermissionIfNeeded();
        startBackgroundMonitorService();
        requestBatteryOptimizationExemptionIfNeeded();

        swipeRefresh = findViewById(R.id.swipe_refresh);
        webView = findViewById(R.id.web_view);

        swipeRefresh.setColorSchemeColors(Color.parseColor("#d4af6a"), Color.parseColor("#0b1426"));
        swipeRefresh.setOnRefreshListener(() -> webView.reload());

        // تعطيل السحب للتحديث إلا عندما تكون الصفحة في أعلى الشاشة تماماً لمنع تعارض التمرير
        webView.getViewTreeObserver().addOnScrollChangedListener(() -> {
            if (webView != null && swipeRefresh != null) {
                swipeRefresh.setEnabled(webView.getScrollY() == 0);
            }
        });

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setSupportZoom(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setUserAgentString(settings.getUserAgentString() + " MatjarkTasksAPK/2.1");

        webView.addJavascriptInterface(new AndroidNotificationBridge(), "AndroidApp");

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url == null || url.isEmpty()) return;
            if (url.startsWith("blob:") || url.startsWith("data:")) {
                Toast.makeText(MainActivity.this, "جارٍ تجهيز الملف للتنزيل...", Toast.LENGTH_SHORT).show();
                return;
            }
            try {
                Uri dlUri = Uri.parse(url);
                String guessName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                DownloadManager.Request req = new DownloadManager.Request(dlUri);
                if (mimetype != null && !mimetype.isEmpty()) req.setMimeType(mimetype);
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null) req.addRequestHeader("Cookie", cookie);
                if (userAgent != null) req.addRequestHeader("User-Agent", userAgent);
                req.setTitle(guessName);
                req.setDescription("جارٍ تنزيل الملف من متجرك");
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, guessName);
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(req);
                    Toast.makeText(MainActivity.this, "بدأ تنزيل: " + guessName, Toast.LENGTH_SHORT).show();
                    return;
                }
            } catch (Exception ignored) {
            }
            openExternalUri(Uri.parse(url));
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                swipeRefresh.setRefreshing(false);
                CookieManager.getInstance().flush();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleOverrideUri(request.getUrl());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView tempView = new WebView(MainActivity.this);
                tempView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        Uri u = request.getUrl();
                        if (u != null && !handleOverrideUri(u)) {
                            openExternalUri(u);
                        }
                        v.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(tempView);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }
                MainActivity.this.filePathCallback = filePathCallback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    fileChooserLauncher.launch(intent);
                } catch (Exception e) {
                    MainActivity.this.filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){ try { return typeof window.__handleAndroidBack === 'function' ? window.__handleAndroidBack() : 'none'; } catch(e) { return 'none'; } })()",
                    result -> {
                        if (result != null && result.contains("handled")) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPressTime < 2200L) {
                            moveTaskToBack(true);
                        } else {
                            lastBackPressTime = now;
                            Toast.makeText(MainActivity.this, "اضغط زر الرجوع مرة أخرى للخروج من التطبيق", Toast.LENGTH_SHORT).show();
                        }
                    }
                );
            }
        });

        if (getIntent() != null && getIntent().getBooleanExtra("open_azkar_popup", false)) {
            webView.loadUrl(APP_URL + "?azkar_popup=1");
        } else {
            webView.loadUrl(APP_URL);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getBooleanExtra("open_azkar_popup", false) && webView != null) {
            webView.evaluateJavascript(
                "(function(){ try { if (typeof window.showAdhanTasksPopup === 'function') window.showAdhanTasksPopup({fromExternalNotification:true}); else localStorage.setItem('azkar_pending_popup','1'); } catch(e){} })()",
                null
            );
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
        startBackgroundMonitorService();
    }

    private void startBackgroundMonitorService() {
        try {
            Intent serviceIntent = new Intent(this, TaskMonitorService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
        } catch (Exception ignored) {
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    REQ_NOTIFICATIONS
                );
            }
        }
    }

    @SuppressLint("BatteryLife")
    private void requestBatteryOptimizationExemptionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                SharedPreferences prefs = getSharedPreferences(TaskMonitorService.PREFS_NAME, MODE_PRIVATE);
                if (prefs.getBoolean("asked_battery_opt", false)) return;
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                    prefs.edit().putBoolean("asked_battery_opt", true).apply();
                    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                }
            } catch (Exception ignored) {
            }
        }
    }

    private boolean handleOverrideUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
        if ("whatsapp".equals(scheme) || "tel".equals(scheme) || "mailto".equals(scheme)
                || "rawbt".equals(scheme) || "intent".equals(scheme)
                || host.contains("wa.me") || host.contains("api.whatsapp.com")
                || host.contains("maps.google.com") || host.contains("goo.gl")) {
            openExternalUri(uri);
            return true;
        }
        return false;
    }

    private void openExternalUri(Uri uri) {
        if (uri == null) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            runOnUiThread(() ->
                Toast.makeText(MainActivity.this, "لا يوجد تطبيق مناسب لفتح هذا الرابط", Toast.LENGTH_SHORT).show()
            );
        }
    }

    private String sanitizeFileName(String rawName) {
        String n = rawName != null ? rawName.trim() : "invoice.pdf";
        n = n.replaceAll("[\\\\/:*?\"<>|]+", "_");
        if (n.isEmpty() || ".".equals(n) || "..".equals(n)) n = "invoice.pdf";
        return n;
    }

    private byte[] decodeBase64Payload(String raw) {
        if (raw == null || raw.isEmpty()) return new byte[0];
        String clean = raw;
        int comma = clean.indexOf(',');
        if (comma >= 0 && clean.substring(0, comma).contains("base64")) {
            clean = clean.substring(comma + 1);
        }
        return Base64.decode(clean, Base64.DEFAULT);
    }

    private boolean isPackageInstalled(String pkg) {
        try {
            getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void saveBytesToDownloads(byte[] data, String fileName, String mimeType) {
        String safeName = sanitizeFileName(fileName);
        String mime = (mimeType != null && !mimeType.isEmpty()) ? mimeType : "application/pdf";
        try {
            Uri savedUri = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                savedUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (savedUri != null) {
                    try (OutputStream os = getContentResolver().openOutputStream(savedUri)) {
                        if (os != null) os.write(data);
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    getContentResolver().update(savedUri, values, null, null);
                }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(data);
                }
                savedUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", outFile);
            }
            final Uri openUri = savedUri;
            runOnUiThread(() -> {
                Toast.makeText(MainActivity.this, "تم حفظ الملف في التنزيلات: " + safeName, Toast.LENGTH_LONG).show();
                if (openUri != null) {
                    try {
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                        viewIntent.setDataAndType(openUri, mime);
                        viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(Intent.createChooser(viewIntent, "فتح " + safeName));
                    } catch (Exception ignored) {
                    }
                }
            });
        } catch (Exception e) {
            runOnUiThread(() ->
                Toast.makeText(MainActivity.this, "تعذّر حفظ الملف: " + e.getMessage(), Toast.LENGTH_LONG).show()
            );
        }
    }

    private void shareBytesNative(byte[] data, String fileName, String mimeType, String text, String waPhone) {
        String safeName = sanitizeFileName(fileName);
        String mime = (mimeType != null && !mimeType.isEmpty()) ? mimeType : "application/pdf";
        try {
            File dir = new File(getCacheDir(), "shared_files");
            if (!dir.exists()) dir.mkdirs();
            File outFile = new File(dir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(data);
            }
            Uri contentUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", outFile);

            String digitsPhone = waPhone != null ? waPhone.replaceAll("\\D+", "") : "";
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(mime);
            sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            if (text != null && !text.isEmpty()) {
                sendIntent.putExtra(Intent.EXTRA_TEXT, text);
            }
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            // إذا حُدّد رقم عميل وكان واتساب مثبتاً نفتح المحادثة مباشرة مع إرفاق ملف الـ PDF
            if (!digitsPhone.isEmpty()) {
                String waPkg = isPackageInstalled("com.whatsapp") ? "com.whatsapp"
                        : (isPackageInstalled("com.whatsapp.w4b") ? "com.whatsapp.w4b" : null);
                if (waPkg != null) {
                    try {
                        Intent waIntent = new Intent(sendIntent);
                        waIntent.setPackage(waPkg);
                        waIntent.putExtra("jid", digitsPhone + "@s.whatsapp.net");
                        waIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(waIntent);
                        return;
                    } catch (Exception ignored) {
                    }
                }
            }

            Intent chooser = Intent.createChooser(sendIntent, "إرسال " + safeName);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(chooser);
        } catch (Exception e) {
            runOnUiThread(() ->
                Toast.makeText(MainActivity.this, "تعذّر مشاركة الملف: " + e.getMessage(), Toast.LENGTH_LONG).show()
            );
        }
    }

    public class AndroidNotificationBridge {
        @JavascriptInterface
        public boolean isNativeFileBridge() {
            return true;
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null || url.isEmpty()) return;
            new Handler(Looper.getMainLooper()).post(() -> openExternalUri(Uri.parse(url)));
        }

        @JavascriptInterface
        public void saveFileBase64(String base64Data, String fileName, String mimeType) {
            try {
                byte[] bytes = decodeBase64Payload(base64Data);
                if (bytes.length == 0) return;
                new Handler(Looper.getMainLooper()).post(() -> saveBytesToDownloads(bytes, fileName, mimeType));
            } catch (Exception e) {
                new Handler(Looper.getMainLooper()).post(() ->
                    Toast.makeText(MainActivity.this, "خطأ في تجهيز الملف للتنزيل", Toast.LENGTH_SHORT).show()
                );
            }
        }

        @JavascriptInterface
        public void shareFileBase64(String base64Data, String fileName, String mimeType, String text, String waPhone) {
            try {
                byte[] bytes = decodeBase64Payload(base64Data);
                if (bytes.length == 0) return;
                new Handler(Looper.getMainLooper()).post(() -> shareBytesNative(bytes, fileName, mimeType, text, waPhone));
            } catch (Exception e) {
                new Handler(Looper.getMainLooper()).post(() ->
                    Toast.makeText(MainActivity.this, "خطأ في تجهيز الملف للإرسال", Toast.LENGTH_SHORT).show()
                );
            }
        }

        @JavascriptInterface
        public void postNotification(String title, String body, String tag) {
            new Handler(Looper.getMainLooper()).post(() ->
                TaskMonitorService.fireHighPriorityAlert(MainActivity.this, title, body, tag)
            );
        }

        @JavascriptInterface
        public void syncAuth(String apiUrl, String apiKey, String accessToken, String refreshToken, String userEmail, String userName) {
            try {
                SharedPreferences prefs = getSharedPreferences(TaskMonitorService.PREFS_NAME, MODE_PRIVATE);
                prefs.edit()
                    .putString("api_url", apiUrl != null ? apiUrl : "")
                    .putString("api_key", apiKey != null ? apiKey : "")
                    .putString("access_token", accessToken != null ? accessToken : "")
                    .putString("refresh_token", refreshToken != null ? refreshToken : "")
                    .putString("user_email", userEmail != null ? userEmail : "")
                    .putString("user_name", userName != null ? userName : "")
                    .apply();
                startBackgroundMonitorService();
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void syncDigest(String digestJson) {
            try {
                SharedPreferences prefs = getSharedPreferences(TaskMonitorService.PREFS_NAME, MODE_PRIVATE);
                prefs.edit().putString("overdue_digest_json", digestJson != null ? digestJson : "").apply();
            } catch (Exception ignored) {
            }
        }
    }
}
