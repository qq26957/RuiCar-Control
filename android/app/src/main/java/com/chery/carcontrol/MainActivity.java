package com.chery.carcontrol;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 注册自定义原生插件（必须在 super.onCreate 之前）
        registerPlugin(CheryNativePlugin.class);

        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // 允许 WebView 在 https://localhost 下访问局域网 http 网关（OpenLinko）
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings()
                    .setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // singleTask 已存在实例时由这里接收小组件转发的新 Intent（包含 widget_action）
        setIntent(intent);
    }
}
