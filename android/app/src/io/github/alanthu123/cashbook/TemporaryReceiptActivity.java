package io.github.alanthu123.cashbook;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.projection.MediaProjectionConfig;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Private recovery sheet over the transaction. It never starts a projection on its own. */
public final class TemporaryReceiptActivity extends Activity implements OneFrameCapture.Listener {
    private static final int CONSENT = 113;
    private static TemporaryReceiptActivity open;
    private enum Phase { OFFER, SYSTEM, RETURNING, FRAME, ENCODING, PREVIEW, SENDING, RESULT, CLOSED }
    private Phase phase = Phase.OFFER;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final BroadcastReceiver lock = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent intent) { dismiss(); }
    };
    private boolean listening, resumed;
    private long deadline;
    private ReceiptWork work;
    private Intent permission;
    private OneFrameCapture capture;
    private byte[] jpeg;
    private ImageView preview;
    private LinearLayout card;

    static boolean currentlyOpen() { return open != null; }
    static void turnOff() { if (open != null) open.dismiss(); }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (currentlyOpen() || saved != null || !QuickAccess.supported() || !QuickAccess.enabled(this)
                || !QuickAccess.unlocked(this) || !new ApiKeyVault(this).hasKey() || MainActivity.visible()) {
            phase = Phase.CLOSED;
            finish();
            return;
        }
        open = this;
        work = new ReceiptWork(this);
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        try {
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(lock, filter, RECEIVER_NOT_EXPORTED);
            else registerReceiver(lock, filter);
            listening = true;
        } catch (RuntimeException unavailable) {
            dismiss();
            return;
        }
        String state = QuickAccess.systemSwitch(this);
        String title = "off".equals(state) ? "无障碍开关已关闭" :
                "on".equals(state) ? "截图服务暂未连接" : "暂时无法连接截图服务";
        panel(title, "在付款页点「临时截一张」，按系统提示共享整个屏幕。截一张就停止，预览确认后才发给 DeepSeek。");
        button("临时截一张", true, this::authorize);
        button("检查无障碍和后台设置", false, () -> navigate("setup", ""));
        button("取消", false, this::dismiss);
        expire(30000);
    }

    private void authorize() {
        if (phase != Phase.OFFER || !available()) return;
        phase = Phase.SYSTEM;
        expire(60000);
        try {
            MediaProjectionManager manager = getSystemService(MediaProjectionManager.class);
            // Keep the payment app in place. A separate app picker may foreground a
            // different task. Only proceed if our activity actually returns to focus.
            Intent ask = Build.VERSION.SDK_INT >= 34
                    ? manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
                    : manager.createScreenCaptureIntent();
            card.setVisibility(View.INVISIBLE);
            startActivityForResult(ask, CONSENT);
        } catch (RuntimeException unavailable) {
            problem("此手机暂不支持临时截图");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != CONSENT || phase != Phase.SYSTEM) return;
        if (result != RESULT_OK || data == null || !work.allowed() || expired()) {
            dismiss();
            return;
        }
        permission = data;
        phase = Phase.RETURNING;
        // No preview or dialog is present during the one allowed acquisition.
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE |
                WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        getWindow().setLayout(1, 1);
        setContentView(new View(this));
        expire(3500);
        waitForScene();
    }

    private boolean available() {
        return resumed && !isFinishing() && !expired() && hasWindowFocus() && work.allowed()
                && !MainActivity.visible();
    }

    private void waitForScene() {
        if (phase != Phase.RETURNING || !resumed || !hasWindowFocus()) return;
        phase = Phase.FRAME;
        expire(6000);
        main.postDelayed(() -> {
            if (!canCapture() || permission == null) { dismiss(); return; }
            Intent grant = permission;
            permission = null;
            capture = new OneFrameCapture(this, this);
            capture.start(grant);
        }, 420);
    }

    @Override public boolean canCapture() { return phase == Phase.FRAME && available(); }

    @Override public void complete(Bitmap frame, String error) {
        capture = null;
        if (!canCapture()) {
            if (frame != null) frame.recycle();
            dismiss();
            return;
        }
        if (frame == null) {
            problem(error);
            return;
        }
        phase = Phase.ENCODING;
        expire(8000);
        worker.execute(() -> {
            try {
                byte[] image = ReceiptWork.encode(frame);
                main.post(() -> review(image));
            } catch (RuntimeException | OutOfMemoryError invalid) {
                main.post(() -> problem(ReceiptWork.message(invalid)));
            }
        });
    }

    private void review(byte[] image) {
        if (phase != Phase.ENCODING || !available()) {
            Arrays.fill(image, (byte) 0);
            dismiss();
            return;
        }
        jpeg = image;
        phase = Phase.PREVIEW;
        expire(60000);
        panel("已停止共享 · 尚未发送", "请确认没有密码、验证码或聊天内容。下图和分类将发给 DeepSeek 识别并计费，明确的单笔自动入账。");
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 2;
        Bitmap thumbnail;
        try { thumbnail = BitmapFactory.decodeByteArray(image, 0, image.length, options); }
        catch (OutOfMemoryError invalid) { thumbnail = null; }
        if (thumbnail == null) { problem("无法预览这张截图，未发送"); return; }
        preview = new ImageView(this);
        preview.setImageBitmap(thumbnail);
        preview.setScaleType(ImageView.ScaleType.FIT_CENTER);
        preview.setContentDescription("待确认的截图，点按放大或缩小");
        preview.setFilterTouchesWhenObscured(true);
        preview.setOnClickListener(view -> {
            if (phase != Phase.PREVIEW || !available()) return;
            boolean large = !view.isSelected();
            view.setSelected(large);
            view.setLayoutParams(new LinearLayout.LayoutParams(-1, dp(large ? 590 : 240)));
        });
        card.addView(preview, new LinearLayout.LayoutParams(-1, dp(240)));
        text("点图可放大查看，取消后丢弃本次截图", 12, 0xff557467, false).setGravity(Gravity.CENTER);
        button("确认发送给 DeepSeek", true, this::send);
        button("取消并丢弃", false, this::dismiss);
    }

    private void send() {
        if (phase != Phase.PREVIEW || jpeg == null || !available()) return;
        byte[] image = jpeg;
        jpeg = null;
        clearPreview();
        phase = Phase.SENDING;
        expire(85000);
        panel("正在识别这一张截图", "共享已停止。取消可阻止尚未完成的入账，已发出的请求可能计费。");
        button("取消入账", false, this::dismiss);
        worker.execute(() -> {
            try {
                QuickLedger.Outcome result = work.recognize(image);
                main.post(() -> outcome(result));
            } catch (Exception | OutOfMemoryError failure) {
                main.post(() -> problem(ReceiptWork.message(failure)));
            }
        });
    }

    private void outcome(QuickLedger.Outcome result) {
        if (result == null || phase != Phase.SENDING || !available()) { dismiss(); return; }
        MainActivity.receiptChanged();
        phase = Phase.RESULT;
        String action = "edit".equals(result.type) ? "点此修改" :
                "review".equals(result.type) ? "点此核对" : "手动记账";
        panel(result.caption, null);
        button(action, true, () -> navigate(result.type, result.id));
        expire(QuickAccess.seconds(this) * 1000);
    }

    private void problem(String message) {
        if (phase == Phase.CLOSED || isFinishing()) return;
        clearPreview();
        phase = Phase.RESULT;
        panel(message, "请先查看账本。受保护的页面可改用手动记账。");
        button("手动记账", true, () -> navigate("manual", ""));
        button("返回原页面", false, this::dismiss);
        expire(15000);
    }

    private void navigate(String type, String id) {
        if (available()) QuickAccess.open(this, type, id);
        dismiss();
    }


    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void panel(String title, String body) {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE |
                WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        getWindow().setDimAmount(0.24f);
        getWindow().setGravity(Gravity.CENTER);
        ScrollView scroll = new ScrollView(this);
        scroll.setSaveEnabled(false);
        card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(20), dp(18), dp(20), dp(16));
        GradientDrawable surface = new GradientDrawable();
        surface.setColor(Color.WHITE);
        surface.setCornerRadius(dp(22));
        scroll.setBackground(surface);
        scroll.setClipToOutline(true);
        scroll.addView(card, new ScrollView.LayoutParams(-1, -2));
        text(title, 19, 0xff103d32, true);
        if (body != null) text(body, 14, 0xff465d56, false);
        setContentView(scroll);
        int space = getResources().getDisplayMetrics().widthPixels - dp(32);
        getWindow().setLayout(Math.max(1, Math.min(space, dp(360))), WindowManager.LayoutParams.WRAP_CONTENT);
    }

    private TextView text(String label, int sp, int tint, boolean bold) {
        TextView view = new TextView(this);
        view.setSaveEnabled(false);
        view.setText(label);
        view.setTextColor(tint);
        view.setTextSize(sp);
        view.setPadding(0, 0, 0, dp(6));
        view.setLineSpacing(dp(2), 1f);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        card.addView(view, new LinearLayout.LayoutParams(-1, -2));
        return view;
    }

    private void button(String title, boolean primary, Runnable action) {
        Button button = new Button(this);
        button.setText(title);
        button.setTextSize(15);
        button.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        button.setTextColor(primary ? Color.WHITE : 0xff145341);
        button.setMinHeight(dp(46));
        button.setPadding(dp(10), dp(8), dp(10), dp(8));
        button.setAllCaps(false);
        button.setFilterTouchesWhenObscured(true);
        GradientDrawable fill = new GradientDrawable();
        fill.setColor(primary ? 0xff12664f : 0xffeff5f2);
        fill.setCornerRadius(dp(14));
        button.setBackground(fill);
        button.setOnClickListener(view -> {
            if (view.getParent() != card || !view.isShown() || !available()) return;
            view.setEnabled(false);
            action.run();
        });
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(8);
        card.addView(button, params);
    }

    private final Runnable expiryCallback = this::dismiss;

    private void expire(long ms) {
        deadline = SystemClock.elapsedRealtime() + ms;
        main.removeCallbacks(expiryCallback);
        main.postDelayed(expiryCallback, ms);
    }

    private boolean expired() { return SystemClock.elapsedRealtime() >= deadline; }

    private void clearPreview() {
        if (preview != null) {
            preview.setImageDrawable(null);
            preview = null;
        }
        if (jpeg != null) {
            Arrays.fill(jpeg, (byte) 0);
            jpeg = null;
        }
    }

    private void release() {
        if (phase == Phase.CLOSED) return;
        phase = Phase.CLOSED;
        if (work != null) work.cancel();
        if (capture != null) capture.close();
        capture = null;
        permission = null;
        main.removeCallbacks(expiryCallback);
        clearPreview();
    }

    private void dismiss() {
        release();
        if (!isFinishing()) {
            finish();
            overridePendingTransition(0, 0);
        }
    }

    @Override public void onBackPressed() { dismiss(); }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (work == null || !work.allowed() || expired()) dismiss();
        else waitForScene();
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) waitForScene();
        else if (phase == Phase.FRAME) dismiss();
    }

    @Override protected void onPause() {
        resumed = false;
        // Only the system's one-time sharing prompt may cover us and return.
        if (phase != Phase.SYSTEM && phase != Phase.CLOSED) dismiss();
        super.onPause();
    }

    @Override protected void onDestroy() {
        release();
        if (listening) unregisterReceiver(lock);
        // Drain pending encodes so their bitmaps and JPEG buffers are released.
        worker.shutdown();
        if (open == this) open = null;
        super.onDestroy();
    }
}
