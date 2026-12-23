package io.github.alanthu123.cashbook;

import android.content.Context;
import android.graphics.Bitmap;
import java.io.ByteArrayOutputStream;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;

/** One user request. Both capture methods share the same cost, review and duplicate rules. */
final class ReceiptWork {
    private final Context context;
    private final boolean requiresService;
    private volatile boolean cancelled;
    private boolean committed;
    boolean captured;

    ReceiptWork(Context context) {
        this.context = context.getApplicationContext();
        requiresService = context instanceof ReceiptService;
    }

    boolean allowed() {
        return !cancelled && QuickAccess.enabled(context) && QuickAccess.unlocked(context)
                && (!requiresService || (ReceiptService.bound() && !"off".equals(QuickAccess.systemSwitch(context))))
                && new ApiKeyVault(context).hasKey();
    }

    synchronized void cancel() {
        if (!committed) cancelled = true;
    }

    // Takes ownership of the JPEG. Never hold the cancellation lock during network I/O.
    QuickLedger.Outcome recognize(byte[] image) throws Exception {
        try (LocalLedger ledger = new LocalLedger(context)) {
            if (!allowed()) return null;
            DeepSeekLocal client = new DeepSeekLocal(context, event -> {
                try { ledger.logUsage(event); } catch (RuntimeException ignored) {}
            });
            String key = new ApiKeyVault(context).read();
            List<String> categories = ledger.expenseCategories();
            if (!allowed()) return null;
            JSONArray rows = client.recognize(key, image, categories, true);
            Arrays.fill(image, (byte) 0);
            synchronized (this) {
                if (!allowed() || committed) return null;
                QuickLedger.Outcome outcome = new QuickLedger(ledger).process(rows);
                committed = true;
                return outcome;
            }
        } finally {
            Arrays.fill(image, (byte) 0);
        }
    }

    static String message(Throwable problem) {
        String detail = (problem instanceof java.io.IOException || problem instanceof IllegalArgumentException)
                ? problem.getMessage() : null;
        return detail == null ? "识别未完成，请手动核对" : detail;
    }

    /** Owns the bitmap. Trim the status bars and refuse blank or protected frames. */
    static byte[] encode(Bitmap pixels) {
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
}
