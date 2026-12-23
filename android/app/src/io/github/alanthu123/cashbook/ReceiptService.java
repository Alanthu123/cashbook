package io.github.alanthu123.cashbook;

import android.accessibilityservice.AccessibilityButtonController;
import android.accessibilityservice.AccessibilityService;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.widget.Toast;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Receipt-only access. No window tree, gestures, keyboard filtering or background
 * monitoring. A single request comes from a system shortcut, quick tile or a
 * user tap in the optional OEM launcher entry. No screenshot is written to disk.
 */
public class ReceiptService extends AccessibilityService {
    private static volatile ReceiptService active;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private ReceiptPill pill;
    private volatile ReceiptWork current;
    private AccessibilityButtonController controller;
    private boolean listening, workerBusy;

    private final AccessibilityButtonController.AccessibilityButtonCallback shortcut =
            new AccessibilityButtonController.AccessibilityButtonCallback() {
                @Override public void onClicked(AccessibilityButtonController controller) {
                    if (active == ReceiptService.this) begin();
                }
            };

    private final BroadcastReceiver screenOff = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { cancel(); }
    };

    static boolean bound() { return active != null; }

    static boolean connected() {
        ReceiptService service = active;
        if (service == null || "off".equals(QuickAccess.systemSwitch(service))) return false;
        try { return service.getServiceInfo() != null; }
        catch (RuntimeException detached) { return false; }
    }

    static void captureFromUser() {
        ReceiptService service = active;
        if (service != null) service.begin();
    }

    static void turnOff() {
        ReceiptService service = active;
        if (service != null) {
            service.cancel();
            // Called only on the explicit in-app off switch or key removal.
            try { service.disableSelf(); } catch (RuntimeException ignored) { /* in-app consent is already off */ }
        }
    }

    @Override protected void onServiceConnected() {
        if (!QuickAccess.supported() || ReceiptMode.independent(this) !=
                (this instanceof IndependentReceiptService)) return;
        if (active != null && active != this) active.disconnect();
        if (pill == null) pill = new ReceiptPill(this);
        if (!listening) {
            // The optional accessibility button is not present on every OEM build.
            // A failure there must not crash the service or disable the tile.
            try {
                if (!(this instanceof IndependentReceiptService)) controller = getAccessibilityButtonController();
                if (controller != null) controller.registerAccessibilityButtonCallback(shortcut, main);
            } catch (RuntimeException unsupported) { controller = null; }
            IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
            try {
                if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenOff, filter, RECEIVER_NOT_EXPORTED);
                else registerReceiver(screenOff, filter);
                listening = true;
            } catch (RuntimeException unavailable) {
                // Fail closed unless lock transitions can cancel the current operation.
                releaseButton();
                return;
            }
        }
        active = this;
        QuickAccess.connectionChanged(this, true);
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) { /* intentionally unused */ }
    @Override public void onInterrupt() { cancel(); }

    private boolean unlocked() {
        return QuickAccess.unlocked(this);
    }

    private boolean allowed(ReceiptWork job) {
        return current == job && active == this && job.allowed();
    }

    private void begin() {
        if (!unlocked() || active != this || !connected() || TemporaryReceiptActivity.currentlyOpen()) return;
        if (current != null || workerBusy) {
            Toast.makeText(this, "上一笔还在处理中，请稍后重试", Toast.LENGTH_SHORT).show();
            return;
        }
        if (!QuickAccess.enabled(this) || !new ApiKeyVault(this).hasKey()) {
            QuickAccess.open(this, "setup", "");
            return;
        }
        if (MainActivity.visible()) {
            Toast.makeText(this, "请先切换到要识别的付款或收款详情", Toast.LENGTH_SHORT).show();
            return;
        }
        ReceiptWork job = new ReceiptWork(this);
        current = job;
        pill.dismiss();
        main.postDelayed(() -> {
            if (!allowed(job) || !connected() || MainActivity.visible() || TemporaryReceiptActivity.currentlyOpen()) {
                if (current == job) cancel();
                return;
            }
            try {
                takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                    @Override public void onSuccess(ScreenshotResult screen) {
                        HardwareBuffer buffer = screen.getHardwareBuffer();
                        if (!allowed(job) || !connected() || MainActivity.visible() || TemporaryReceiptActivity.currentlyOpen()) {
                            buffer.close();
                            if (current == job) cancel();
                            return;
                        }
                        job.captured = true;
                        pill.show("正在识别这笔收支", "点此取消入账", 85000, ReceiptService.this::cancel);
                        try {
                            workerBusy = true;
                            worker.execute(() -> recognize(job, screen, buffer));
                        } catch (java.util.concurrent.RejectedExecutionException stopped) {
                            workerBusy = false;
                            buffer.close();
                            if (current == job) cancel();
                        }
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
        ReceiptWork job = current;
        current = null;
        if (job != null) job.cancel();
    }

    private void recognize(ReceiptWork job, ScreenshotResult result, HardwareBuffer buffer) {
        try {
            byte[] image;
            try (HardwareBuffer owned = buffer) {
                if (!allowed(job)) return;
                Bitmap hardware = Bitmap.wrapHardwareBuffer(owned, result.getColorSpace());
                if (hardware == null) throw new IllegalArgumentException("无法读取截图");
                try { image = ReceiptWork.encode(hardware.copy(Bitmap.Config.ARGB_8888, false)); }
                finally { hardware.recycle(); }
            }
            QuickLedger.Outcome outcome = job.recognize(image);
            if (outcome != null) main.post(() -> finish(job, outcome));
        } catch (Exception | OutOfMemoryError problem) {
            final String message = ReceiptWork.message(problem);
            main.post(() -> failed(job, message));
        } finally {
            // A lock or revocation may have interrupted a job before a result
            // existed. Don't let it block all subsequent shortcut presses.
            main.post(() -> {
                workerBusy = false;
                if (current == job) cancel();
            });
        }
    }

    private void failed(ReceiptWork job, String message) {
        finish(job, new QuickLedger.Outcome("manual", "", message));
    }

    private void finish(ReceiptWork job, QuickLedger.Outcome result) {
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

    private void releaseButton() {
        if (controller == null) return;
        try { controller.unregisterAccessibilityButtonCallback(shortcut); }
        catch (RuntimeException ignored) { /* already detached */ }
        controller = null;
    }

    private void disconnect() {
        boolean wasActive = active == this;
        if (wasActive) active = null;
        cancel();
        releaseButton();
        if (listening) {
            try { unregisterReceiver(screenOff); } catch (IllegalArgumentException ignored) {}
            listening = false;
        }
        if (wasActive) QuickAccess.connectionChanged(this, false);
    }

    @Override public void onDestroy() {
        disconnect();
        worker.shutdown();
        super.onDestroy();
    }
}
