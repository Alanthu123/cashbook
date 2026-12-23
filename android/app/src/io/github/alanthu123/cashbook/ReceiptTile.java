package io.github.alanthu123.cashbook;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import android.widget.Toast;

public final class ReceiptTile extends TileService {
    @Override public void onStartListening() {
        Tile tile = getQsTile();
        if (tile == null) return;
        boolean enabled = QuickAccess.enabled(this);
        boolean ready = enabled && QuickAccess.connected();
        tile.setState(ready ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        tile.setLabel("截图记账");
        if (Build.VERSION.SDK_INT >= 29) tile.setSubtitle(ready ? "点击识别一张" : !enabled ? "点击设置" :
                "off".equals(QuickAccess.systemSwitch(this)) ? "可临时截一张" : "点击检查连接");
        tile.updateTile();
    }

    @Override public void onClick() {
        if (isLocked()) {
            Toast.makeText(this, "请解锁后在账单页重新点击", Toast.LENGTH_SHORT).show();
            return;
        }
        Intent intent = QuickAccess.trigger(this).putExtra("panel", true);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 109, intent,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        } else startActivityAndCollapse(intent);
    }
}
