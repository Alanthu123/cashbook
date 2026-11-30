package io.github.alanthu123.cashbook;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.util.ArrayList;
import java.util.LinkedHashSet;

public final class ServerActivity extends Activity {
    private static final int PICK_FILES = 1;
    private static final int MICROPHONE = 2;
    static final int SAVE_EXPORT = 3;
    private static final int SURFACE = Color.rgb(245, 250, 247);
    private static final int INK = Color.rgb(21, 51, 39);
    private static final int ACCENT = Color.rgb(18, 99, 68);
    private static final String ADDRESS_KEY = "server_address";

    private SharedPreferences preferences;
    private ServerAddress address;
    private LinearLayout root;
    private FrameLayout page;
    private ProgressBar progress;
    private WebView web;
    private View errorPage;
    private ValueCallback<Uri[]> filePicker;
    private PermissionRequest microphone;
    private LedgerDownload download;

    @Override
    protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        preferences = getSharedPreferences("cashbook_connection", MODE_PRIVATE);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(SURFACE);
        setContentView(root);
        configureInsets();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::navigateBack);
        }
        String storedAddress = preferences.getString(ADDRESS_KEY, "");
        if (!storedAddress.isEmpty()) {
            try {
                openCashbook(ServerAddress.parse(storedAddress));
                return;
            } catch (IllegalArgumentException ignored) {
                // Leave an outdated address editable.
            }
        }
        showSetup(storedAddress);
    }

    private void configureInsets() {
        if (Build.VERSION.SDK_INT < 30) return;
        getWindow().setDecorFitsSystemWindows(false);
        WindowInsetsController controller = getWindow().getInsetsController();
        if (controller != null) {
            int appearance = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            controller.setSystemBarsAppearance(appearance, appearance);
        }
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
            return insets;
        });
        root.requestApplyInsets();
    }

    private void showSetup(String value) {
        root.removeAllViews();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_VERTICAL);
        panel.setPadding(dp(24), dp(24), dp(24), dp(24));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.cashbook_logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        panel.addView(logo, new LinearLayout.LayoutParams(dp(52), dp(52)));
        TextView title = text("连接 Cashbook", 26);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(-1, -2);
        titleParams.topMargin = dp(16);
        panel.addView(title, titleParams);
        TextView label = text("服务器地址", 15);
        LinearLayout.LayoutParams labelParams = new LinearLayout.LayoutParams(-1, -2);
        labelParams.topMargin = dp(20);
        panel.addView(label, labelParams);
        EditText input = addressInput(value);
        label.setLabelFor(input.getId());
        panel.addView(input, new LinearLayout.LayoutParams(-1, -2));
        TextView help = text("填写已部署的 Cashbook 地址。语音记账请使用 HTTPS。", 14);
        LinearLayout.LayoutParams helpParams = new LinearLayout.LayoutParams(-1, -2);
        helpParams.topMargin = dp(6);
        panel.addView(help, helpParams);
        Button connect = new Button(this);
        connect.setAllCaps(false);
        connect.setText("连接");
        connect.setTextColor(Color.WHITE);
        connect.setBackgroundTintList(android.content.res.ColorStateList.valueOf(ACCENT));
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(-1, dp(48));
        buttonParams.topMargin = dp(16);
        panel.addView(connect, buttonParams);
        connect.setOnClickListener(view -> applyAddress(input, null));
        Button storage = button("存储");
        storage.setOnClickListener(view -> StorageOverview.show(this));
        panel.addView(storage, new LinearLayout.LayoutParams(-1, dp(44)));
        scroll.addView(panel);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        panel.setFocusableInTouchMode(true);
        panel.requestFocus();
    }

    private void editAddress() {
        EditText input = addressInput(address.url);
        LinearLayout field = new LinearLayout(this);
        field.setPadding(dp(20), dp(6), dp(20), 0);
        field.addView(input, new LinearLayout.LayoutParams(-1, -2));
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("服务器地址")
                .setView(field)
                .setNegativeButton("取消", null)
                .setPositiveButton("连接", null)
                .create();
        dialog.setOnShowListener(ignored ->
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> applyAddress(input, dialog)));
        dialog.show();
    }

    private void applyAddress(EditText input, AlertDialog dialog) {
        try {
            ServerAddress next = ServerAddress.parse(input.getText().toString());
            preferences.edit().putString(ADDRESS_KEY, next.url).apply();
            if (dialog != null) dialog.dismiss();
            openCashbook(next);
        } catch (IllegalArgumentException error) {
            input.setError(error.getMessage());
        }
    }

    private void openCashbook(ServerAddress next) {
        releaseWebView();
        address = next;
        root.removeAllViews();

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(12), 0, dp(4), 0);
        TextView host = text(Uri.parse(next.origin).getEncodedAuthority(), 14);
        host.setSingleLine(true);
        host.setEllipsize(android.text.TextUtils.TruncateAt.END);
        bar.addView(host, new LinearLayout.LayoutParams(0, -2, 1));
        Button storage = button("存储");
        storage.setOnClickListener(view -> StorageOverview.show(this));
        bar.addView(storage, new LinearLayout.LayoutParams(-2, dp(48)));
        Button settings = button("服务器");
        settings.setOnClickListener(view -> editAddress());
        bar.addView(settings, new LinearLayout.LayoutParams(-2, dp(48)));
        root.addView(bar, new LinearLayout.LayoutParams(-1, -2));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        root.addView(progress, new LinearLayout.LayoutParams(-1, dp(3)));
        page = new FrameLayout(this);
        root.addView(page, new LinearLayout.LayoutParams(-1, 0, 1));
        try {
            web = new WebView(this);
        } catch (RuntimeException error) {
            showLoadError("请启用或更新手机的 Android System WebView，再重试。");
            return;
        }
        WebSettings settingsWeb = web.getSettings();
        settingsWeb.setJavaScriptEnabled(true);
        settingsWeb.setDomStorageEnabled(true);
        settingsWeb.setAllowFileAccess(false);
        settingsWeb.setAllowContentAccess(false);
        settingsWeb.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settingsWeb.setGeolocationEnabled(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new CashbookWebClient());
        web.setWebChromeClient(new CashbookChromeClient());
        download = new LedgerDownload(this, web, address);
        web.setDownloadListener(download::start);
        page.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(next.url);
    }

    private boolean displaysCashbook(String url) {
        String resource = url != null && url.startsWith("blob:") ? url.substring(5) : url;
        return address.matchesOrigin(resource);
    }

    private final class CashbookWebClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return false;
            Uri target = request.getUrl();
            if (displaysCashbook(target.toString())) return false;
            if (request.hasGesture()) openBrowser(target);
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            if (errorPage != null) {
                page.removeView(errorPage);
                errorPage = null;
            }
            progress.setProgress(0);
            progress.setVisibility(View.VISIBLE);
            if (!displaysCashbook(url)) {
                view.stopLoading();
                showLoadError("请使用服务器的最终地址。");
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showLoadError("无法连接 Cashbook，请检查网络和服务器地址。");
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
            if (request.isForMainFrame()) showLoadError("Cashbook 返回错误 " + error.getStatusCode() + "。");
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            if (address.matchesOrigin(error.getUrl())) showLoadError("服务器 HTTPS 证书无法验证。");
        }
    }

    private final class CashbookChromeClient extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int value) {
            progress.setProgress(value);
            progress.setVisibility(value == 100 || errorPage != null ? View.INVISIBLE : View.VISIBLE);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (!address.matchesOrigin(view.getUrl()) ||
                    (params.getMode() != FileChooserParams.MODE_OPEN &&
                     params.getMode() != FileChooserParams.MODE_OPEN_MULTIPLE)) {
                callback.onReceiveValue(null);
                return true;
            }
            if (filePicker != null) filePicker.onReceiveValue(null);
            filePicker = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
            String[] types = acceptedTypes(params.getAcceptTypes());
            intent.setType(types.length == 1 ? types[0] : "*/*");
            if (types.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(intent, PICK_FILES);
            } catch (ActivityNotFoundException error) {
                finishFilePicker(null);
                toast("找不到文件选择器");
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            boolean audioOnly = request.getResources().length == 1 &&
                    PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(request.getResources()[0]);
            if (!audioOnly || !address.allowsWebMicrophone() ||
                    !address.matchesOrigin(request.getOrigin().toString()) ||
                    !address.matchesOrigin(web.getUrl()) || microphone != null) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                return;
            }
            microphone = request;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MICROPHONE);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (microphone == request) microphone = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code != MICROPHONE || microphone == null) return;
        PermissionRequest pending = microphone;
        microphone = null;
        if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED &&
                web != null && address.matchesOrigin(pending.getOrigin().toString()) &&
                address.matchesOrigin(web.getUrl())) {
            pending.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            pending.deny();
        }
    }

    private String[] acceptedTypes(String[] accept) {
        LinkedHashSet<String> types = new LinkedHashSet<>();
        for (String entry : accept) {
            for (String value : entry.split(",")) {
                String type = value.trim().toLowerCase(java.util.Locale.ROOT);
                if (type.startsWith(".")) {
                    type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
                }
                if (type != null && type.contains("/")) types.add(type);
            }
        }
        return types.toArray(new String[0]);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SAVE_EXPORT && download != null) {
            download.finish(result == RESULT_OK && data != null ? data.getData() : null);
        } else if (request == PICK_FILES) {
            ArrayList<Uri> selected = new ArrayList<>();
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip == null) {
                    addSelected(selected, data.getData());
                } else {
                    for (int index = 0; index < clip.getItemCount(); index++) addSelected(selected, clip.getItemAt(index).getUri());
                }
            }
            finishFilePicker(selected.isEmpty() ? null : selected.toArray(new Uri[0]));
        }
    }

    private void addSelected(ArrayList<Uri> selected, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme()) &&
                checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED) {
            selected.add(uri);
        }
    }

    private void finishFilePicker(Uri[] result) {
        ValueCallback<Uri[]> callback = filePicker;
        filePicker = null;
        if (callback != null) callback.onReceiveValue(result);
    }

    private void showLoadError(String message) {
        if (errorPage != null) page.removeView(errorPage);
        progress.setVisibility(View.INVISIBLE);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setBackgroundColor(SURFACE);
        panel.setPadding(dp(24), dp(16), dp(24), dp(16));
        TextView info = text(message, 16);
        info.setGravity(Gravity.CENTER);
        panel.addView(info, new LinearLayout.LayoutParams(-1, -2));
        Button retry = button("重试");
        retry.setOnClickListener(view -> openCashbook(address));
        panel.addView(retry);
        page.addView(panel, new FrameLayout.LayoutParams(-1, -1));
        errorPage = panel;
    }

    void openBrowser(Uri uri) {
        if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException error) {
                toast("找不到可打开此链接的浏览器");
            }
        }
    }

    void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    private EditText addressInput(String value) {
        EditText input = new EditText(this);
        input.setId(View.generateViewId());
        input.setHint("https://cashbook.example.com");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setSingleLine();
        input.setText(value);
        return input;
    }

    private Button button(String label) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextColor(ACCENT);
        button.setAllCaps(false);
        return button;
    }

    private TextView text(String value, int size) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextColor(INK);
        view.setTextSize(size);
        return view;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void navigateBack() {
        if (web != null && web.canGoBack()) web.goBack();
        else finish();
    }

    @Override
    public void onBackPressed() {
        navigateBack();
    }

    private void releaseWebView() {
        finishFilePicker(null);
        if (microphone != null) {
            PermissionRequest pending = microphone;
            microphone = null;
            pending.deny();
        }
        if (download != null) {
            download.close();
            download = null;
        }
        if (web != null) {
            page.removeView(web);
            web.stopLoading();
            web.destroy();
            web = null;
        }
        errorPage = null;
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (web != null) {
            new Thread(() -> CookieManager.getInstance().flush(), "cashbook-flush-cookies").start();
        }
    }

    @Override
    protected void onDestroy() {
        releaseWebView();
        super.onDestroy();
    }
}
