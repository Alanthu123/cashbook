package io.github.alanthu123.cashbook;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.provider.MediaStore;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int PICK = 10;
    private static final int MIC = 11;
    private static final int MAX_PHOTOS = 30;
    private static final int IMAGE_LIMIT = 10 * 1024 * 1024;
    private static final int BACKUP_LIMIT = 32 * 1024 * 1024;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final VoiceRecorder recorder = new VoiceRecorder();
    private final ArrayList<Uri> photoQueue = new ArrayList<>();
    private volatile boolean stopPhotoQueue;
    private volatile boolean recording;
    private volatile boolean foreground;
    private volatile boolean destroyed;
    private LocalLedger ledger;
    private DeepSeekLocal deepSeek;
    private ApiKeyVault vault;
    private WebView web;
    private WebMessagePort port;
    private int pickerId;
    private String pickerAction;
    private int microphoneId;
    private static MainActivity visible;
    private boolean refreshOnReturn;

    static boolean visible() { return visible != null; }

    static void receiptChanged() {
        if (visible != null) visible.notify("quickRefresh", true);
    }

    static void receiptStatusChanged() {
        if (visible != null) visible.notify("quickStatus", true);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        ledger = new LocalLedger(this);
        vault = new ApiKeyVault(this);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(255, 251, 244));
        setContentView(root);
        configureInsets(root);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(255, 251, 244));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new AssetsClient());
        web.setWebChromeClient(new WebChromeClient());
        clearPreviousVersionCaches();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::navigateBack);
        }
        web.loadUrl(ORIGIN + "/assets/index.html");
    }

    private void configureInsets(FrameLayout root) {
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
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return insets;
        });
        root.requestApplyInsets();
    }

    private final class AssetsClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getPath();
            if (!"https".equals(url.getScheme()) || !"appassets.androidplatform.net".equals(url.getHost()) ||
                    path == null || !path.matches("/assets/(index\\.html|app\\.js|daily\\.js|drafts\\.js|quick\\.js|" +
                            "android-home\\.js|journal\\.js|app\\.css|logo\\.png|art/(nunito\\.woff|paper\\.webp|" +
                            "(panda|bird|rabbit|owl|fox|cat|koala)-(stamp|sticker)\\.webp))")) {
                return unavailable();
            }
            String name = path.substring("/assets/".length());
            String mime = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript" :
                    name.endsWith(".css") ? "text/css" : name.endsWith(".woff") ? "font/woff" :
                    name.endsWith(".webp") ? "image/webp" : "image/png";
            try {
                String encoding = mime.startsWith("text/") ? "UTF-8" : null;
                return new WebResourceResponse(mime, encoding, 200, "OK",
                        Collections.singletonMap("Cache-Control", "no-store"), getAssets().open(name));
            } catch (java.io.IOException missing) {
                return unavailable();
            }
        }

        private WebResourceResponse unavailable() {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (!url.equals(ORIGIN + "/assets/index.html")) return;
            if (port != null) port.close();
            WebMessagePort[] channel = web.createWebMessageChannel();
            port = channel[0];
            WebMessagePort current = port;
            current.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override
                public void onMessage(WebMessagePort sender, WebMessage message) {
                    if (sender == port) receive(message.getData());
                }
            });
            web.postWebMessage(new WebMessage("cashbook-android", new WebMessagePort[]{channel[1]}), Uri.parse(ORIGIN));
        }
    }

    private void receive(String message) {
        if (message == null || message.length() > 1024 * 1024) return;
        int id = 0;
        try {
            JSONObject payload = new JSONObject(message);
            id = payload.getInt("id");
            JSONObject args = payload.optJSONObject("args");
            if (args == null) args = new JSONObject();
            String action = payload.getString("action");
            switch (action) {
                case "clearKey":
                    if (QuickAccess.enabled(this)) QuickAccess.configure(this, false);
                    execute(id, () -> { vault.clear(); return true; });
                    return;
                case "quickState":
                    reply(id, QuickAccess.state(this));
                    return;
                case "quickMode":
                    ReceiptMode.select(this, args.getBoolean("independent"));
                    reply(id, QuickAccess.state(this));
                    return;
                case "quickConfigure":
                    QuickAccess.configure(this, args.getBoolean("enable"));
                    reply(id, QuickAccess.state(this));
                    return;
                case "quickLauncher":
                    QuickAccess.setLauncher(this, args.getBoolean("show"));
                    reply(id, QuickAccess.state(this));
                    return;
                case "quickDuration":
                    QuickAccess.duration(this, args.getInt("seconds"));
                    reply(id, QuickAccess.state(this));
                    return;
                case "quickAccess":
                    QuickAccess.accessibility(this);
                    reply(id, true);
                    return;
                case "quickAppInfo":
                case "quickBattery":
                    QuickAccess.backgroundSettings(this, "quickBattery".equals(action));
                    reply(id, true);
                    return;
                case "quickTile":
                    QuickAccess.addTile(this);
                    reply(id, true);
                    return;
                case "quickRoute":
                    reply(id, QuickAccess.takeRoute());
                    return;
                case "storage":
                    StorageOverview.show(this, true);
                    reply(id, true);
                    return;
                case "openLegacy":
                    if (!hasLegacyAddress()) throw new IllegalArgumentException("没有已连接的旧版账本");
                    startActivity(new Intent(this, ServerActivity.class));
                    reply(id, true);
                    return;
                case "pricing":
                    startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://api-docs.deepseek.com/zh-cn/quick_start/pricing/")));
                    reply(id, true);
                    return;
                case "pickPhotos":
                case "restore":
                case "export":
                    chooseFile(id, action, args.optBoolean("fromFiles"));
                    return;
                case "record":
                    if (!vault.hasKey()) throw new IllegalArgumentException("请先填写 DeepSeek API 密钥");
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        if (microphoneId != 0) throw new IllegalStateException("请处理录音权限提示");
                        microphoneId = id;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC);
                        return;
                    }
                    break;
                case "cancelPhotos":
                    stopPhotoQueue = true;
                    reply(id, true);
                    return;
                default:
                    break;
            }
            int callId = id;
            JSONObject arguments = args;
            execute(callId, () -> action(action, arguments));
        } catch (Exception error) {
            if (id != 0) error(id, error);
        }
    }

    private Object action(String action, JSONObject args) throws Exception {
        switch (action) {
            case "settings":
                return ledger.overview().put("apiKey", vault.hasKey()).put("legacy", hasLegacyAddress())
                        .put("quick", QuickAccess.supported()).put("pending", new QuickLedger(ledger).pending())
                        .put("version", packageInfo().versionName).put("categories", new JSONArray(ledger.expenseCategories()));
            case "quickFind":
                JSONObject found = ledger.find(args.getString("id"));
                if (found == null) throw new IllegalArgumentException("这笔流水已删除");
                return found;
            case "quickReview":
                return new QuickLedger(ledger).review(args.getString("id"));
            case "quickDiscard":
                new QuickLedger(ledger).discard(args.getString("id"));
                return true;
            case "quickConfirm":
                JSONArray quick = ledger.preview(args.getJSONArray("rows"), this::historicalRate);
                return new QuickLedger(ledger).confirm(args.getString("id"), quick, args.optBoolean("another"));
            case "saveKey":
                vault.save(args.getString("value"));
                return true;
            case "list":
                return ledger.list(args.getString("month"), args.optInt("page", 0), args.optString("category"),
                        args.optString("day"));
            case "statistics":
                return ledger.monthStats(args.getString("month"));
            case "addCategory":
                ledger.addExpenseCategory(args.getString("name"));
                return new JSONArray(ledger.expenseCategories());
            case "photoQueue":
                return pickedPhotos(false);
            case "removePhoto":
                int index = args.getInt("index");
                synchronized (photoQueue) {
                    if (index >= 0 && index < photoQueue.size()) photoQueue.remove(index);
                }
                return pickedPhotos(false);
            case "recognizePhotos":
                List<Uri> images;
                synchronized (photoQueue) {
                    images = new ArrayList<>(photoQueue);
                }
                if (images.isEmpty()) throw new IllegalArgumentException("请先选择图片");
                stopPhotoQueue = false;
                return recognize(images);
            case "usage":
                return ledger.usage(args.getString("month"));
            case "balance":
                return ai().balance(vault.read());
            case "preview":
                return ledger.preview(args.getJSONArray("rows"), this::historicalRate);
            case "save":
                JSONArray prepared = ledger.preview(args.getJSONArray("rows"), this::historicalRate);
                return ledger.save(prepared, true);
            case "delete":
                ledger.remove(args.getString("id"));
                return true;
            case "record":
                if (!foreground) throw new IllegalStateException("请在应用前台开始录音");
                recorder.start(level -> notify("audioLevel", level));
                recording = true;
                if (!foreground) {
                    recording = false;
                    recorder.cancel();
                    throw new IllegalStateException("录音已停止");
                }
                return true;
            case "cancelRecord":
                recording = false;
                recorder.cancel();
                return true;
            case "stopRecord":
                recording = false;
                byte[] wav = recorder.finish();
                String apiKey = vault.read();
                String transcript = ai().transcribe(apiKey, wav);
                notify("transcript", transcript);
                return chat(args, apiKey, transcript);
            case "chat":
                String message = LocalLedger.text(args, "message", 2000);
                if (message.isEmpty()) throw new IllegalArgumentException("请先录音或输入记账内容");
                return chat(args, vault.read(), message);
            case "speak":
                String speech = LocalLedger.text(args, "text", 300);
                if (speech.isEmpty()) throw new IllegalArgumentException("没有可朗读的内容");
                return ai().speech(vault.read(), speech);
            default:
                throw new IllegalArgumentException("当前版本无法执行此操作");
        }
    }

    private DeepSeekLocal ai() throws Exception {
        if (deepSeek == null) {
            deepSeek = new DeepSeekLocal(this, event -> {
                try {
                    ledger.logUsage(event);
                } catch (android.database.SQLException error) {
                    notify("usageIssue", "手机无法写入本次 API 用量。");
                }
            });
        }
        return deepSeek;
    }

    private JSONObject historicalRate(String currency, String day) throws Exception {
        if (!vault.hasKey()) throw new IllegalArgumentException("填写 DeepSeek 密钥查询历史汇率，或手填汇率");
        return ai().historicalRate(vault.read(), currency, day);
    }

    private JSONObject chat(JSONObject args, String key, String text) throws Exception {
        JSONArray history = args.optJSONArray("history");
        JSONArray drafts = args.optJSONArray("drafts");
        return ai().chat(key, text, history == null ? new JSONArray() : history, drafts == null ? new JSONArray() : drafts,
                ledger.expenseCategories());
    }

    private boolean hasLegacyAddress() {
        return !getSharedPreferences("cashbook_connection", MODE_PRIVATE).getString("server_address", "").isEmpty();
    }

    private void chooseFile(int id, String action, boolean fromFiles) {
        if (pickerAction != null) throw new IllegalStateException("请完成当前文件选择");
        Intent file;
        if ("export".equals(action)) {
            file = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json")
                    .putExtra(Intent.EXTRA_TITLE, "Cashbook-" + LocalDate.now() + ".json");
        } else if ("pickPhotos".equals(action)) {
            if (!vault.hasKey()) throw new IllegalArgumentException("请先填写 DeepSeek API 密钥");
            int remaining;
            synchronized (photoQueue) {
                remaining = MAX_PHOTOS - photoQueue.size();
            }
            if (remaining == 0) throw new IllegalArgumentException("每批最多选择 30 张图片");
            if (!fromFiles && Build.VERSION.SDK_INT >= 33) {
                try {
                    Intent picker = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
                    int max = Math.min(remaining, MediaStore.getPickImagesMaxLimit());
                    if (max > 1) picker.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, max);
                    launchPicker(picker, id, action);
                    return;
                } catch (ActivityNotFoundException | SecurityException ignored) {
                    // Fall back to the system document picker.
                }
            }
            file = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/png", "image/jpeg", "image/webp", "image/gif"})
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, remaining > 1);
        } else {
            file = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*");
        }
        file.addCategory(Intent.CATEGORY_OPENABLE);
        launchPicker(file, id, action);
    }

    private void launchPicker(Intent file, int id, String action) {
        startActivityForResult(file, PICK);
        pickerId = id;
        pickerAction = action;
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK || pickerAction == null) return;
        int id = pickerId;
        String action = pickerAction;
        pickerAction = null;
        pickerId = 0;
        if (result != RESULT_OK || data == null) {
            reply(id, JSONObject.NULL);
            return;
        }
        List<Uri> files = selectedFiles(data);
        if (files.isEmpty()) {
            error(id, new IllegalArgumentException("未选到可读取的文件"));
            return;
        }
        execute(id, () -> {
            Uri file = files.get(0);
            if ("pickPhotos".equals(action)) {
                boolean full = false;
                synchronized (photoQueue) {
                    for (Uri uri : files) {
                        if (photoQueue.contains(uri)) continue;
                        if (photoQueue.size() == MAX_PHOTOS) {
                            full = true;
                            break;
                        }
                        photoQueue.add(uri);
                    }
                }
                return pickedPhotos(full);
            }
            if ("export".equals(action)) {
                byte[] dataBytes = ledger.backup();
                try (OutputStream out = getContentResolver().openOutputStream(file, "wt")) {
                    if (out == null) throw new java.io.IOException("无法保存到所选位置");
                    out.write(dataBytes);
                }
                return true;
            }
            try (InputStream in = getContentResolver().openInputStream(file)) {
                int added = ledger.restore(DeepSeekLocal.read(in, BACKUP_LIMIT));
                return ledger.overview().put("added", added);
            }
        });
    }

    private static List<Uri> selectedFiles(Intent intent) {
        ArrayList<Uri> files = new ArrayList<>();
        Uri single = intent.getData();
        if (single != null && "content".equals(single.getScheme())) files.add(single);
        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri uri = clip.getItemAt(i).getUri();
                if (uri != null && "content".equals(uri.getScheme()) && !files.contains(uri)) files.add(uri);
            }
        }
        return files;
    }

    private JSONObject pickedPhotos(boolean full) throws Exception {
        JSONArray items = new JSONArray();
        synchronized (photoQueue) {
            for (int i = 0; i < photoQueue.size(); i++) items.put(displayName(photoQueue.get(i), i));
        }
        return new JSONObject().put("items", items).put("full", full);
    }

    private JSONObject recognize(List<Uri> images) throws Exception {
        String key = vault.read();
        List<String> categories = ledger.expenseCategories();
        JSONArray rows = new JSONArray();
        JSONArray failed = new JSONArray();
        for (int i = 0; i < images.size() && !stopPhotoQueue && !destroyed; i++) {
            Uri uri = images.get(i);
            String name = displayName(uri, i);
            notify("photoProgress", (i + 1) + " / " + images.size() + " · " + name);
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                JSONArray entries = ai().recognize(key, DeepSeekLocal.read(in, IMAGE_LIMIT), categories);
                if (entries.length() == 0) failed.put(name + " · 未找到可记账交易");
                for (int n = 0; n < entries.length(); n++) {
                    rows.put(entries.getJSONObject(n).put("imageName", name));
                }
                synchronized (photoQueue) {
                    photoQueue.remove(uri);
                }
            } catch (Exception error) {
                failed.put(name + " · " + ("文件或接口响应超过大小限制".equals(error.getMessage())
                        ? "图片超过 10 MB" : userMessage(error)));
            }
        }
        return new JSONObject().put("rows", rows).put("failures", failed).put("stopped", stopPhotoQueue)
                .put("remaining", pickedPhotos(false));
    }

    private String displayName(Uri uri, int index) {
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) {
                String name = cursor.getString(0);
                return name.substring(0, Math.min(name.length(), 100));
            }
        } catch (RuntimeException ignored) {}
        return "图片 " + (index + 1);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != MIC || microphoneId == 0) return;
        int id = microphoneId;
        microphoneId = 0;
        if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED) {
            reply(id, false);
        } else {
            error(id, new IllegalArgumentException("请允许麦克风访问，或使用文字输入"));
        }
    }

    interface Work {
        Object run() throws Exception;
    }

    private void execute(int id, Work work) {
        worker.execute(() -> {
            try {
                reply(id, work.run());
            } catch (Exception error) {
                error(id, error);
            }
        });
    }

    private void reply(int id, Object result) {
        send("id", id, "result", result);
    }

    private void error(int id, Exception error) {
        send("id", id, "error", userMessage(error));
    }

    private void notify(String event, Object detail) {
        send("event", event, "detail", detail);
    }

    private void send(String type, Object key, String field, Object value) {
        runOnUiThread(() -> {
            if (port == null || destroyed) return;
            try {
                port.postMessage(new WebMessage(new JSONObject().put(type, key).put(field, value).toString()));
            } catch (IllegalStateException | org.json.JSONException ignored) {
                // The page may have closed while work was running.
            }
        });
    }

    private static String userMessage(Exception error) {
        if (error instanceof org.json.JSONException) return "收到的数据格式有误";
        if (error instanceof java.io.IOException || error instanceof IllegalArgumentException || error instanceof IllegalStateException) {
            return error.getMessage() == null ? "操作失败，请重试" : error.getMessage();
        }
        return "操作失败，请稍后重试";
    }

    private PackageInfo packageInfo() throws PackageManager.NameNotFoundException {
        return getPackageManager().getPackageInfo(getPackageName(), 0);
    }

    private void clearPreviousVersionCaches() {
        try {
            PackageInfo info = packageInfo();
            long version = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
            SharedPreferences upgrades = getSharedPreferences("cashbook_app_versions", MODE_PRIVATE);
            if (upgrades.getLong("cache_cleaned_version", 0) < version) {
                cleanCacheChildren(getCacheDir(), getCacheDir().getCanonicalPath());
                web.clearCache(true);
                upgrades.edit().putLong("cache_cleaned_version", version).apply();
            }
        } catch (PackageManager.NameNotFoundException | java.io.IOException ignored) {
            // Start normally and retry cleanup on a later launch.
        }
    }

    private static void cleanCacheChildren(File directory, String cacheRoot) throws java.io.IOException {
        File[] items = directory.listFiles();
        if (items == null) return;
        for (File item : items) {
            if (!item.getCanonicalPath().startsWith(cacheRoot + File.separator)) continue;
            if (item.isDirectory() && !java.nio.file.Files.isSymbolicLink(item.toPath())) cleanCacheChildren(item, cacheRoot);
            item.delete();
        }
    }

    private void navigateBack() {
        web.evaluateJavascript("window.cashbookBack && window.cashbookBack()", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    public void onBackPressed() {
        navigateBack();
    }

    @Override
    protected void onStart() {
        super.onStart();
        foreground = true;
        visible = this;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        refreshOnReturn = true;
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (port != null && (refreshOnReturn || QuickAccess.hasRoute())) {
            notify("quickRefresh", true);
        } else if (port != null && QuickAccess.supported()) {
            notify("quickStatus", true);
        }
        refreshOnReturn = false;
    }

    @Override
    protected void onStop() {
        super.onStop();
        foreground = false;
        if (visible == this) visible = null;
        refreshOnReturn = QuickAccess.supported();
        if (recording) {
            recording = false;
            worker.execute(recorder::cancel);
            notify("recordingStopped", "");
        }
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        stopPhotoQueue = true;
        if (port != null) port.close();
        if (web != null) web.destroy();
        worker.execute(() -> {
            recorder.cancel();
            ledger.close();
        });
        worker.shutdown();
        super.onDestroy();
    }
}
