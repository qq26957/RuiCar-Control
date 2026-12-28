package com.chery.carcontrol;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.widget.Toast;

import androidx.annotation.RequiresApi;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 桌面小组件按钮点击后的指纹验证页（透明、无标题、不进入最近任务）：
 * 只有系统生物识别（指纹 / 面容）验证通过，才把动作一次性转发给 MainActivity 执行；
 * 取消、失败或设备不支持时仅提示并关闭，不执行任何指令，防止桌面误触。
 * API 28+ 使用平台 BiometricPrompt；API 26/27 回退到系统锁屏凭据确认页。
 */
public class WidgetActionActivity extends Activity {

    /** 转发给 MainActivity 的动作名（lock / climate / windows / trunk） */
    public static final String EXTRA_WIDGET_ACTION = "widget_action";

    private static final String STATE_SETTLED = "settled";
    private static final int REQUEST_KEYGUARD = 5001;

    /** 生物识别错误码（平台 BiometricPrompt 未公开这些常量，按系统框架定义） */
    private static final int BIOMETRIC_ERROR_HW_UNAVAILABLE = 1;
    private static final int BIOMETRIC_ERROR_TIMEOUT = 3;
    private static final int BIOMETRIC_ERROR_CANCELED = 5;
    private static final int BIOMETRIC_ERROR_LOCKOUT = 7;
    private static final int BIOMETRIC_ERROR_LOCKOUT_PERMANENT = 9;
    private static final int BIOMETRIC_ERROR_USER_CANCELED = 10;
    private static final int BIOMETRIC_ERROR_NO_BIOMETRICS = 11;
    private static final int BIOMETRIC_ERROR_HW_NOT_PRESENT = 12;
    private static final int BIOMETRIC_ERROR_NEGATIVE_BUTTON = 13;

    /** 待执行动作 */
    private String action = "";
    /** 验证结果是否已处理（防止重复回调） */
    private final AtomicBoolean settled = new AtomicBoolean(false);
    /** 验证进行中的取消信号 */
    private CancellationSignal biometricSignal;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null && savedInstanceState.getBoolean(STATE_SETTLED, false)) {
            finish();
            return;
        }
        String requested = getIntent() == null ? null : getIntent().getStringExtra(EXTRA_WIDGET_ACTION);
        if (!isSupportedAction(requested)) {
            finish();
            return;
        }
        action = requested;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            showBiometricPrompt();
        } else {
            showKeyguardConfirm();
        }
    }

    private boolean isSupportedAction(String value) {
        return CarWidgetProvider.ACTION_LOCK.equals(value)
                || CarWidgetProvider.ACTION_CLIMATE.equals(value)
                || CarWidgetProvider.ACTION_WINDOWS.equals(value)
                || CarWidgetProvider.ACTION_TRUNK.equals(value);
    }

    private String subtitleForAction() {
        if (CarWidgetProvider.ACTION_LOCK.equals(action)) {
            return getString(R.string.widget_verify_subtitle_lock);
        }
        if (CarWidgetProvider.ACTION_CLIMATE.equals(action)) {
            return getString(R.string.widget_verify_subtitle_climate);
        }
        if (CarWidgetProvider.ACTION_WINDOWS.equals(action)) {
            return getString(R.string.widget_verify_subtitle_windows);
        }
        return getString(R.string.widget_verify_subtitle_trunk);
    }

    @RequiresApi(Build.VERSION_CODES.P)
    private void showBiometricPrompt() {
        BiometricPrompt prompt;
        try {
            prompt = new BiometricPrompt.Builder(this)
                    .setTitle(getString(R.string.widget_verify_title))
                    .setSubtitle(subtitleForAction())
                    .setNegativeButton(getString(R.string.widget_verify_cancel), getMainExecutor(),
                            (dialog, which) -> finishWithMessage(R.string.widget_verify_cancelled))
                    .setConfirmationRequired(false)
                    .build();
        } catch (Exception err) {
            finishWithMessage(R.string.widget_verify_unavailable);
            return;
        }

        final CancellationSignal signal = new CancellationSignal();
        biometricSignal = signal;
        try {
            prompt.authenticate(signal, getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    onVerified();
                }

                @Override
                public void onAuthenticationError(int errorCode, CharSequence errString) {
                    switch (errorCode) {
                        case BIOMETRIC_ERROR_CANCELED:
                        case BIOMETRIC_ERROR_USER_CANCELED:
                        case BIOMETRIC_ERROR_NEGATIVE_BUTTON:
                            finishWithMessage(R.string.widget_verify_cancelled);
                            break;
                        case BIOMETRIC_ERROR_NO_BIOMETRICS:
                            finishWithMessage(R.string.widget_verify_not_enrolled);
                            break;
                        case BIOMETRIC_ERROR_HW_UNAVAILABLE:
                        case BIOMETRIC_ERROR_TIMEOUT:
                        case BIOMETRIC_ERROR_LOCKOUT:
                        case BIOMETRIC_ERROR_LOCKOUT_PERMANENT:
                        case BIOMETRIC_ERROR_HW_NOT_PRESENT:
                        default:
                            finishWithMessage(R.string.widget_verify_failed);
                            break;
                    }
                }

                @Override
                public void onAuthenticationFailed() {
                    // 单次识别未匹配不结束验证，等待用户重试
                }
            });
        } catch (Exception err) {
            finishWithMessage(R.string.widget_verify_unavailable);
        }
    }

    /** API 26/27 兜底：系统锁屏凭据确认页（等同本机验证） */
    private void showKeyguardConfirm() {
        try {
            KeyguardManager keyguard = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (keyguard == null || !keyguard.isDeviceSecure()) {
                finishWithMessage(R.string.widget_verify_unavailable);
                return;
            }
            Intent intent = keyguard.createConfirmDeviceCredentialIntent(
                    getString(R.string.widget_verify_title), subtitleForAction());
            if (intent == null) {
                finishWithMessage(R.string.widget_verify_unavailable);
                return;
            }
            startActivityForResult(intent, REQUEST_KEYGUARD);
        } catch (Exception err) {
            finishWithMessage(R.string.widget_verify_unavailable);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_KEYGUARD) return;
        if (resultCode == RESULT_OK) {
            onVerified();
        } else {
            finishWithMessage(R.string.widget_verify_cancelled);
        }
    }

    /** 验证通过：把动作一次性转发给主界面执行 */
    private void onVerified() {
        if (!settled.compareAndSet(false, true)) return;
        releaseSignal();
        Intent intent = new Intent(this, MainActivity.class);
        intent.putExtra(EXTRA_WIDGET_ACTION, action);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try {
            startActivity(intent);
        } catch (Exception ignored) {
            // 启动主界面失败时不执行任何指令
        }
        finish();
    }

    /** 未通过验证：提示原因并关闭，不执行指令 */
    private void finishWithMessage(int messageRes) {
        if (!settled.compareAndSet(false, true)) return;
        releaseSignal();
        Toast.makeText(getApplicationContext(), messageRes, Toast.LENGTH_SHORT).show();
        finish();
    }

    private void releaseSignal() {
        if (biometricSignal != null) {
            try {
                biometricSignal.cancel();
            } catch (Exception ignored) {
                // 忽略取消失败
            }
            biometricSignal = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putBoolean(STATE_SETTLED, settled.get());
    }

    @Override
    protected void onDestroy() {
        releaseSignal();
        super.onDestroy();
    }
}
