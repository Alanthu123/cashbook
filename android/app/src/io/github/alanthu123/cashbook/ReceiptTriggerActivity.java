package io.github.alanthu123.cashbook;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;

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
        if (!QuickAccess.enabled(this) || !QuickAccess.connected() || !new ApiKeyVault(this).hasKey()) {
            QuickAccess.open(this, "setup", "");
            finish();
            return;
        }
        getWindow().setGravity(Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL);
        if (needsTap()) {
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
            expires = SystemClock.elapsedRealtime() + 2200;
        }
        main.postDelayed(this::finish, Math.max(1, expires - SystemClock.elapsedRealtime()));
    }

    @Override protected void onResume() { super.onResume(); resumed = true; }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus && !needsTap() && !armed) arm(getIntent().getBooleanExtra("panel", false) ? 450 : 125);
    }

    private void arm(int delay) {
        armed = true;
        main.postDelayed(() -> {
            if (!isFinishing() && resumed && hasWindowFocus() && SystemClock.elapsedRealtime() < expires) {
                ReceiptService.captureFromUser();
            }
            finish();
            overridePendingTransition(0, 0);
        }, delay);
    }

    @Override protected void onPause() {
        resumed = false;
        super.onPause();
        finish();
    }

    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
