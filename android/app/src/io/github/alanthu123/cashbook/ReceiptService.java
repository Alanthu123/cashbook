package io.github.alanthu123.cashbook;

import android.accessibilityservice.AccessibilityButtonController;
import android.accessibilityservice.AccessibilityService;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;

/**
 * Receipt-only access. No window tree, gestures, keyboard filtering or background
 * monitoring. A single request comes from a system shortcut, quick tile or a
 * user tap in the optional OEM launcher entry. No screenshot is written to disk.
 */
public final class ReceiptService extends AccessibilityService {
    private static volatile ReceiptService active;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private ReceiptPill pill;
    private volatile Job current;
    private boolean listening;

    private static final class Job {
        boolean captured;
        boolean committed;
        boolean cancelled;
    }

    private final AccessibilityButtonController.AccessibilityButtonCallback shortcut =
            new AccessibilityButtonController.AccessibilityButtonCallback() {
                @Override public void onClicked(AccessibilityButtonController controller) {
                    if (active == ReceiptService.this) begin();
                }
            };

    private final BroadcastReceiver screenOff = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { cancel(); }
    };

    static boolean connected() { return active != null; }

    static void captureFromUser() {
        ReceiptService service = active;
        if (service != null) service.begin();
    }

    static void turnOff() {
        ReceiptService service = active;
        if (service != null) {
            service.cancel();
            service.disableSelf();
        }
    }

    @Override protected void onServiceConnected() {
        if (!QuickAccess.supported()) { disableSelf(); return; }
        active = this;
        if (listening) return;
        pill = new ReceiptPill(this);
        getAccessibilityButtonController().registerAccessibilityButtonCallback(shortcut, main);
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenOff, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(screenOff, filter);
        listening = true;
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) { /* intentionally unused */ }
    @Override public void onInterrupt() { cancel(); }

    private boolean unlocked() {
        return getSystemService(PowerManager.class).isInteractive() && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    private boolean allowed(Job job) {
        return current == job && active == this && QuickAccess.enabled(this) && unlocked();
    }

    private void begin() {
        if (!unlocked() || current != null || active != this) return;
        if (!QuickAccess.enabled(this) || !new ApiKeyVault(this).hasKey()) {
            QuickAccess.open(this, "setup", "");
            return;
        }
        if (MainActivity.visible()) {
            Toast.makeText(this, "请先切换到要识别的付款或收款详情", Toast.LENGTH_SHORT).show();
            return;
        }
        Job job = new Job();
        current = job;
        pill.dismiss();
        main.postDelayed(() -> {
            if (!allowed(job) || MainActivity.visible()) {
                if (current == job) cancel();
                return;
            }
            try {
                takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                    @Override public void onSuccess(ScreenshotResult screen) {
                        HardwareBuffer buffer = screen.getHardwareBuffer();
                        if (!allowed(job)) {
                            buffer.close();
                            if (current == job) cancel();
                            return;
                        }
                        job.captured = true;
                        pill.show("正在识别这笔收支", "点此取消入账", 85000, ReceiptService.this::cancel);
                        worker.execute(() -> recognize(job, screen, buffer));
                    }

                    @Override public void onFailure(int code) {
                        failed(job, code == ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT ?
                                "操作太快，请稍后重试" : "页面受保护或无法截屏");
                    }
                });
            } catch (RuntimeException error) { failed(job, "当前页面无法截屏"); }
        }, 75);
        main.postDelayed(() -> {
            if (current == job && !job.captured) failed(job, "截图超时，请重试");
        }, 5000);
    }

    private void cancel() {
        if (pill != null) pill.dismiss();
        Job job = current;
        if (job != null) {
            synchronized (job) {
                if (!job.committed) job.cancelled = true;
                current = null;
            }
        }
    }

    private void recognize(Job job, ScreenshotResult result, HardwareBuffer buffer) {
        byte[] image = null;
        try {
            try (HardwareBuffer owned = buffer) {
                if (!allowed(job)) return;
                Bitmap hardware = Bitmap.wrapHardwareBuffer(owned, result.getColorSpace());
                if (hardware == null) throw new IllegalArgumentException("无法读取截图");
                try { image = encode(hardware); }
                finally { hardware.recycle(); }
            }
            if (!allowed(job)) return;
            try (LocalLedger ledger = new LocalLedger(this)) {
                DeepSeekLocal client = new DeepSeekLocal(this, event -> {
                    try { ledger.logUsage(event); } catch (RuntimeException ignored) {}
                });
                String key = new ApiKeyVault(this).read();
                if (!allowed(job)) return;
                JSONArray rows = client.recognize(key, image, ledger.expenseCategories(), true);
                Arrays.fill(image, (byte) 0);
                QuickLedger.Outcome outcome;
                synchronized (job) {
                    if (job.cancelled || !allowed(job)) return;
                    outcome = new QuickLedger(ledger).process(rows);
                    job.committed = true;
                }
                main.post(() -> finish(job, outcome));
            }
        } catch (Exception | OutOfMemoryError problem) {
            String detail = (problem instanceof java.io.IOException || problem instanceof IllegalArgumentException) ?
                    problem.getMessage() : null;
            final String message = detail == null ? "识别未完成，请手动核对" : detail;
            main.post(() -> failed(job, message));
        } finally {
            if (image != null) Arrays.fill(image, (byte) 0);
            main.post(() -> { if (current == job && !allowed(job)) cancel(); });
        }
    }

    private static byte[] encode(Bitmap hardware) {
        Bitmap pixels = hardware.copy(Bitmap.Config.ARGB_8888, false);
        if (pixels == null) throw new IllegalArgumentException("无法读取截图");
        try {
            int width = pixels.getWidth(), height = pixels.getHeight();
            // Skip the status/navigation strips. Reject blank secure surfaces, never retry or bypass them.
            int trim = Math.max(1, Math.min(width, height) / 13);
            Bitmap content = Bitmap.createBitmap(pixels, 0, trim, width, height - 2 * trim);
            try {
                int min = 255, max = 0, visible = 0;
                for (int y = 1; y < 60; y++) for (int x = 1; x < 40; x++) {
                    int color = content.getPixel(x * width / 40, y * content.getHeight() / 60);
                    int intensity = ((color >> 16 & 255) + (color >> 8 & 255) + (color & 255)) / 3;
                    min = Math.min(min, intensity);
                    max = Math.max(max, intensity);
                    if (intensity > 12) visible++;
                }
                if (max - min < 16 || visible < 30) throw new IllegalArgumentException("页面受保护或截图为空");
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                if (!content.compress(Bitmap.CompressFormat.JPEG, 91, bytes) || bytes.size() > 10 * 1024 * 1024) {
                    throw new IllegalArgumentException("截图过大，请用图片导入");
                }
                return bytes.toByteArray();
            } finally { content.recycle(); }
        } finally { pixels.recycle(); }
    }

    private void failed(Job job, String message) {
        finish(job, new QuickLedger.Outcome("manual", "", message));
    }

    private void finish(Job job, QuickLedger.Outcome result) {
        if (current != job) return;
        if (!allowed(job)) { cancel(); return; }
        current = null;
        MainActivity.receiptChanged();
        String hint = "edit".equals(result.type) ? "点此修改" :
                "review".equals(result.type) ? "点此核对" : "点此手动记账";
        pill.show(result.caption, hint, QuickAccess.seconds(this) * 1000,
                () -> { if (unlocked()) QuickAccess.open(this, result.type, result.id); });
    }

    @Override public boolean onUnbind(Intent intent) {
        disconnect();
        return super.onUnbind(intent);
    }

    private void disconnect() {
        if (active == this) active = null;
        cancel();
        if (listening) {
            getAccessibilityButtonController().unregisterAccessibilityButtonCallback(shortcut);
            unregisterReceiver(screenOff);
            listening = false;
        }
    }

    @Override public void onDestroy() {
        disconnect();
        worker.shutdown();
        super.onDestroy();
    }
}
