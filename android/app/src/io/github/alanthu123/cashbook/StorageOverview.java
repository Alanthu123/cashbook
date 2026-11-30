package io.github.alanthu123.cashbook;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.usage.StorageStats;
import android.app.usage.StorageStatsManager;
import android.content.pm.PackageManager;
import android.os.Process;
import android.text.format.Formatter;
import java.io.IOException;

final class StorageOverview {
    private StorageOverview() {}

    static void show(Activity activity) {
        show(activity, false);
    }

    static void show(Activity activity, boolean localLedger) {
        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("手机存储占用")
                .setMessage("正在计算…")
                .setPositiveButton("完成", null)
                .setNeutralButton("刷新", null)
                .create();
        dialog.setOnShowListener(ignored -> {
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(view -> refresh(activity, dialog, localLedger));
            refresh(activity, dialog, localLedger);
        });
        dialog.show();
    }

    private static void refresh(Activity activity, AlertDialog dialog, boolean localLedger) {
        dialog.setMessage("正在计算…");
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setEnabled(false);
        new Thread(() -> {
            String message = readStats(activity, localLedger);
            activity.runOnUiThread(() -> {
                if (!dialog.isShowing() || activity.isDestroyed()) return;
                dialog.setMessage(message);
                dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setEnabled(true);
            });
        }, "cashbook-storage-stats").start();
    }

    private static String readStats(Activity activity, boolean localLedger) {
        try {
            StorageStatsManager manager = activity.getSystemService(StorageStatsManager.class);
            if (manager == null) return "这台手机暂时无法读取应用存储统计。";
            StorageStats stats = manager.queryStatsForPackage(
                    activity.getApplicationInfo().storageUuid, activity.getPackageName(), Process.myUserHandle());
            return "总占用   " + size(activity, stats.getAppBytes() + stats.getDataBytes()) +
                    "\n\n应用本体   " + size(activity, stats.getAppBytes()) +
                    "\n应用数据（含缓存）   " + size(activity, stats.getDataBytes()) +
                    "\n其中缓存   " + size(activity, stats.getCacheBytes()) +
                    "\n\n" + (localLedger ? "手机账本已计入应用数据。" : "此页面的账本历史和小票由服务器保存。") +
                    "公共目录里的导出文件和 APK 由手机文件管理器统计。";
        } catch (IOException | PackageManager.NameNotFoundException | RuntimeException error) {
            return "暂时无法读取存储用量，请刷新，或在手机的应用信息中查看。";
        }
    }

    private static String size(Activity activity, long bytes) {
        return Formatter.formatShortFileSize(activity, bytes);
    }
}
