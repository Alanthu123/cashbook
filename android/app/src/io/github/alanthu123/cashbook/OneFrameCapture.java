package io.github.alanthu123.cashbook;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ResultReceiver;
import android.os.SystemClock;
import java.nio.ByteBuffer;

/** All lifecycle operations and the single ImageReader acquisition run on the main thread. */
final class OneFrameCapture {
    interface Listener {
        boolean canCapture();
        void complete(Bitmap frame, String error);
    }

    private final Activity host;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private MediaProjection projection;
    private ImageReader reader;
    private VirtualDisplay display;
    private boolean closed;
    private long expires;
    private final MediaProjection.Callback callback = new MediaProjection.Callback() {
        @Override public void onStop() { fail("系统已停止共享，本次未发送"); }
    };

    OneFrameCapture(Activity host, Listener listener) {
        this.host = host;
        this.listener = listener;
    }

    void start(Intent grant) {
        if (closed || expires != 0) return;
        expires = SystemClock.elapsedRealtime() + 4500;
        main.postDelayed(() -> fail("临时截图超时，本次未发送"), 4500);
        try {
            OneFrameService.start(host, new ResultReceiver(main) {
                private Intent consent = grant;
                @Override protected void onReceiveResult(int status, Bundle extras) {
                    Intent token = consent;
                    consent = null;
                    if (closed) return;
                    if (status != OneFrameService.READY || token == null || !permitted()) {
                        fail("系统未允许临时截图，本次未发送");
                        return;
                    }
                    open(token);
                }
            });
        } catch (RuntimeException denied) {
            fail("无法启动临时截图，本次未发送");
        }
    }

    private boolean permitted() {
        return !closed && SystemClock.elapsedRealtime() < expires && listener.canCapture();
    }

    private void open(Intent grant) {
        try {
            MediaProjectionManager manager = host.getSystemService(MediaProjectionManager.class);
            projection = manager.getMediaProjection(Activity.RESULT_OK, grant);
            if (projection == null) { fail("本次共享未授权"); return; }
            projection.registerCallback(callback, main);
            Rect bounds = host.getWindowManager().getMaximumWindowMetrics().getBounds();
            int longest = Math.max(bounds.width(), bounds.height());
            if (longest < 1) { fail("无法读取屏幕尺寸"); return; }
            float scale = Math.min(1f, 2400f / longest);
            int width = Math.max(1, Math.round(bounds.width() * scale));
            int height = Math.max(1, Math.round(bounds.height() * scale));
            int dpi = Math.max(1, Math.round(host.getResources().getConfiguration().densityDpi * scale));
            reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 1);
            reader.setOnImageAvailableListener(this::firstFrame, main);
            display = projection.createVirtualDisplay("Cashbook single receipt", width, height, dpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, main);
            if (display == null) fail("系统不支持此页面的临时截图");
        } catch (RuntimeException | OutOfMemoryError unavailable) {
            fail("临时截图不可用，请手动记账");
        }
    }

    private void firstFrame(ImageReader source) {
        if (closed || source != reader) return;
        if (!permitted()) { fail("画面已切换，本次未发送"); return; }
        Bitmap frame = null;
        try (Image image = source.acquireNextImage()) {
            if (image == null) return;
            // Stop capture before reading, encoding, previewing or uploading any pixels.
            source.setOnImageAvailableListener(null, null);
            endProjection();
            frame = copy(image);
        } catch (RuntimeException | OutOfMemoryError unreadable) {
            if (frame != null) frame.recycle();
            fail("无法读取本次截图，请手动记账");
            return;
        }
        boolean deliver = permitted();
        close();
        if (deliver) listener.complete(frame, null);
        else {
            frame.recycle();
            listener.complete(null, "画面已切换，本次未发送");
        }
    }

    private static Bitmap copy(Image image) {
        Image.Plane plane = image.getPlanes()[0];
        int width = image.getWidth(), height = image.getHeight(), stride = plane.getRowStride();
        if (plane.getPixelStride() != 4 || stride < width * 4) throw new IllegalArgumentException();
        ByteBuffer data = plane.getBuffer();
        Bitmap pixels = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        try {
            if (stride == width * 4) pixels.copyPixelsFromBuffer(data);
            else {
                // Ignore row padding, including devices that omit it after the final row.
                ByteBuffer packed = ByteBuffer.allocateDirect(width * height * 4);
                int base = data.position();
                for (int y = 0; y < height; y++) {
                    int start = base + y * stride;
                    data.limit(start + width * 4).position(start);
                    packed.put(data);
                }
                packed.flip();
                pixels.copyPixelsFromBuffer(packed);
            }
            return pixels;
        } catch (RuntimeException | OutOfMemoryError error) {
            pixels.recycle();
            throw error;
        }
    }

    private void fail(String message) {
        if (closed) return;
        close();
        listener.complete(null, message);
    }

    private void endProjection() {
        if (display != null) {
            try { display.release(); } catch (RuntimeException ignored) {}
            display = null;
        }
        if (projection != null) {
            try { projection.unregisterCallback(callback); } catch (RuntimeException ignored) {}
            try { projection.stop(); } catch (RuntimeException ignored) {}
            projection = null;
        }
    }

    void close() {
        if (closed) return;
        closed = true;
        main.removeCallbacksAndMessages(null);
        endProjection();
        if (reader != null) {
            try { reader.close(); } catch (RuntimeException ignored) {}
            reader = null;
        }
        try { OneFrameService.stop(host); } catch (RuntimeException ignored) {}
    }
}
