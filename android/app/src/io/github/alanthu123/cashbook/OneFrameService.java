package io.github.alanthu123.cashbook;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.ResultReceiver;

/**
 * Short foreground lifetime required by MediaProjection. No screenshot,
 * projection grant or API key ever reaches this service or its intent.
 * Only the visible activity can consume its own one-time system grant.
 */
public final class OneFrameService extends Service {
    private static final String CHANNEL = "one_frame_receipt";
    private static final String REPLY = "ready";
    private static final int NOTIFICATION = 10303;
    static final int READY = 1;
    private final Handler main = new Handler(Looper.getMainLooper());
    private ResultReceiver owner;

    static void start(Context c, ResultReceiver reply) {
        c.startForegroundService(new Intent(c, OneFrameService.class).putExtra(REPLY, reply));
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, OneFrameService.class));
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        ResultReceiver reply = intent == null ? null : intent.getParcelableExtra(REPLY);
        if (owner != null) {
            if (reply != null) reply.send(0, null);
            return START_NOT_STICKY;
        }
        owner = reply;
        if (owner == null || !QuickAccess.enabled(this) || !QuickAccess.unlocked(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            NotificationManager notifications = getSystemService(NotificationManager.class);
            notifications.createNotificationChannel(new NotificationChannel(
                    CHANNEL, "临时截图", NotificationManager.IMPORTANCE_LOW));
            Notification notification = new Notification.Builder(this, CHANNEL)
                    .setSmallIcon(R.drawable.ic_receipt).setContentTitle("Cashbook · 临时截图")
                    .setContentText("截取一张后立即停止共享，确认后才发送")
                    .setVisibility(Notification.VISIBILITY_PRIVATE).setOngoing(true).build();
            startForeground(NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            main.postDelayed(this::stopSelf, 6000);
            owner.send(READY, null);
        } catch (RuntimeException denied) {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        stopForeground(STOP_FOREGROUND_REMOVE);
        if (owner != null) owner.send(0, null);
        owner = null;
        super.onDestroy();
    }
}
