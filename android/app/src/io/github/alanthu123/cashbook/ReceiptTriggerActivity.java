package io.github.alanthu123.cashbook;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.Toast;

/** A transparent, short-lived window waits for the shade to collapse. Never capture on recreation. */
public class ReceiptTriggerActivity extends Activity {
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean armed, resumed;
    private long expires;

    boolean needsTap() { return false; }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (saved != null || (getIntent().getFlags() & android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            finish();
            return;
        }
        if (!QuickAccess.unlocked(this) || TemporaryReceiptActivity.currentlyOpen()) {
            finish();
            return;
        }
        if (!QuickAccess.enabled(this) || !new ApiKeyVault(this).hasKey()) {
            QuickAccess.open(this, "setup", "");
            finish();
            return;
        }
        getWindow().setGravity(Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL);
        if (needsTap() && !QuickAccess.connected() && !"on".equals(QuickAccess.systemSwitch(this))) {
            // An external launcher may open only the consent panel, never the capture itself.
            recover();
            return;
        } else if (needsTap()) {
            Button prompt = new Button(this);
            prompt.setText("Cashbook · 点此截屏并识别");
            prompt.setAllCaps(false);
            prompt.setTextColor(0xff10543e);
            WindowManager.LayoutParams layout = getWindow().getAttributes();
            layout.y = Math.round(40 * getResources().getDisplayMetrics().density);
            getWindow().setAttributes(layout);
            prompt.setFilterTouchesWhenObscured(true);
            prompt.setOnClickListener(v -> {
                if (armed || !hasWindowFocus()) return;
                v.setEnabled(false);
                v.setVisibility(View.INVISIBLE);
                arm(120);
            });
            setContentView(prompt);
            getWindow().setLayout(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT);
            expires = SystemClock.elapsedRealtime() + 5500;
        } else {
            setContentView(new View(this));
            getWindow().setLayout(1, 1);
            expires = SystemClock.elapsedRealtime() + 3000;
        }
        main.postDelayed(this::finish, Math.max(1, expires - SystemClock.elapsedRealtime()));
    }

    @Override protected void onResume() { super.onResume(); resumed = true; }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (isFinishing()) return;
        if (focus && !needsTap() && !armed) arm(getIntent().getBooleanExtra("panel", false) ? 450 : 125);
        if (!focus && armed) finish();
    }

    private void arm(int delay) {
        armed = true;
        long deadline = Math.min(expires - 100, SystemClock.elapsedRealtime() + delay + 1650);
        main.postDelayed(() -> dispatch(deadline), delay);
    }

    private void dispatch(long deadline) {
        long now = SystemClock.elapsedRealtime();
        if (isFinishing()) return;
        if (!resumed || !hasWindowFocus() || now >= expires ||
                !QuickAccess.unlocked(this) || !QuickAccess.enabled(this) || TemporaryReceiptActivity.currentlyOpen()) {
            finish();
            return;
        }
        if (QuickAccess.connected()) {
            ReceiptService.captureFromUser();
        } else if (now < deadline && !"off".equals(QuickAccess.systemSwitch(this))) {
            // Briefly allow Android to rebind on wake. No stale shot after
            // a pause, lost focus, screen lock or return from Settings.
            main.postDelayed(() -> dispatch(deadline), 100);
            return;
        } else {
            recover();
            return;
        }
        finish();
        overridePendingTransition(0, 0);
    }

    private void recover() {
        if (!isFinishing() && QuickAccess.unlocked(this) && !TemporaryReceiptActivity.currentlyOpen()) {
            if (MainActivity.visible()) {
                Toast.makeText(this, "请先切换到要识别的付款或收款详情", Toast.LENGTH_SHORT).show();
            } else {
                startActivity(new Intent(this, TemporaryReceiptActivity.class)
                        .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION));
            }
        }
        finish();
        overridePendingTransition(0, 0);
    }

    @Override protected void onPause() {
        resumed = false;
        main.removeCallbacksAndMessages(null);
        super.onPause();
        if (!isFinishing()) finish();
    }

    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
