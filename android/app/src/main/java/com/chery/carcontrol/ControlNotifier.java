package com.chery.carcontrol;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.List;

/**
 * 远程控车系统通知：解锁、开窗、后备箱等高级别控车操作成功后弹出状态栏通知。
 *
 * - 固定通知 ID：多次调用始终复用同一条通知（等效删除旧通知再推送），不会堆叠多条；
 * - 多操作合并：短时间内（30 秒）且上一条通知仍在通知栏时，新操作会追加进同一条通知，
 *   标题显示操作数量，展开后逐条列出，实现「多条信息融合成一条」；
 * - 通知被用户划掉或超出合并窗口后，再次操作会从单条重新开始。
 */
final class ControlNotifier {

    private static final String CHANNEL_ID = "chery_control_events";
    private static final String CHANNEL_NAME = "远程控车提醒";
    private static final String CHANNEL_DESC = "远程解锁、开关车窗、后备箱等控车操作执行后的提醒";
    private static final int NOTIFICATION_ID = 2001;

    private static final String PREFS_NAME = "chery_control_notify";
    private static final String KEY_ITEMS = "items";
    private static final String KEY_LAST_AT = "last_at";

    /** 同一批操作的合并时间窗口 */
    private static final long MERGE_WINDOW_MS = 30_000L;
    private static final int MAX_ITEMS = 8;

    private ControlNotifier() {}

    /** 系统通知开关与权限是否允许展示通知 */
    static boolean notificationsEnabled(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean granted = ContextCompat.checkSelfPermission(
                    context, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
            if (!granted) return false;
        }
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        return manager != null && manager.areNotificationsEnabled();
    }

    /** Android 8.0+ 必须先创建通知渠道，重要性设为高以便下拉通知栏查看 */
    private static void ensureChannel(Context context) {
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(CHANNEL_DESC);
        channel.enableVibration(true);
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    private static boolean isNotificationActive(Context context) {
        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return false;
        try {
            StatusBarNotification[] active = manager.getActiveNotifications();
            if (active == null) return false;
            for (StatusBarNotification item : active) {
                if (item.getId() == NOTIFICATION_ID) return true;
            }
        } catch (Exception ignored) {
            // 个别 ROM 查询失败时按无活动通知处理
        }
        return false;
    }

    /**
     * 推送一条控车通知；若上一条通知仍存在且在合并窗口内，则把新操作合并进同一条通知。
     * 返回是否成功发出通知（无通知权限 / 系统关闭通知时返回 false）。
     */
    static boolean show(Context context, String vehicleName, List<String> items) {
        if (items == null || items.isEmpty()) return false;
        if (!notificationsEnabled(context)) return false;

        Context app = context.getApplicationContext();
        ensureChannel(app);

        long now = System.currentTimeMillis();
        SharedPreferences prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long lastAt = prefs.getLong(KEY_LAST_AT, 0L);
        boolean merging = isNotificationActive(app)
                && lastAt > 0L
                && now - lastAt <= MERGE_WINDOW_MS;

        List<String> merged = new ArrayList<>();
        if (merging) {
            merged.addAll(parseStored(prefs.getString(KEY_ITEMS, "[]")));
        }
        for (String raw : items) {
            if (raw == null) continue;
            String label = raw.trim();
            if (label.isEmpty()) continue;
            // 同一操作重复执行时只保留最新一次，避免列表冗长
            merged.remove(label);
            merged.add(label);
        }
        while (merged.size() > MAX_ITEMS) {
            merged.remove(0);
        }
        if (merged.isEmpty()) return false;

        String safeVehicle = TextUtils.isEmpty(vehicleName) ? "我的座驾" : vehicleName.trim();
        String title;
        String summary;
        if (merged.size() == 1) {
            title = safeVehicle + " · " + merged.get(0);
            summary = "远程控车操作已执行";
        } else {
            title = safeVehicle + " · 已执行 " + merged.size() + " 项操作";
            summary = TextUtils.join("、", merged);
        }

        StringBuilder expanded = new StringBuilder();
        for (int i = 0; i < merged.size(); i++) {
            if (i > 0) expanded.append('\n');
            expanded.append("• ").append(merged.get(i));
        }

        NotificationCompat.BigTextStyle style = new NotificationCompat.BigTextStyle()
                .setBigContentTitle(title)
                .bigText(expanded.toString());
        NotificationCompat.Builder builder = new NotificationCompat.Builder(app, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_control)
                .setContentTitle(title)
                .setContentText(summary)
                .setStyle(style)
                .setAutoCancel(true)
                .setOnlyAlertOnce(merging)
                .setCategory(NotificationCompat.CATEGORY_EVENT)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setWhen(now)
                .setShowWhen(true)
                .setContentIntent(buildLaunchIntent(app));

        try {
            NotificationManagerCompat.from(app).notify(NOTIFICATION_ID, builder.build());
        } catch (SecurityException err) {
            return false;
        }

        prefs.edit()
                .putLong(KEY_LAST_AT, now)
                .putString(KEY_ITEMS, toJson(merged))
                .apply();
        return true;
    }

    private static PendingIntent buildLaunchIntent(Context context) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
                context,
                0,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String toJson(List<String> items) {
        JSONArray array = new JSONArray();
        for (String item : items) {
            array.put(item);
        }
        return array.toString();
    }

    private static List<String> parseStored(String json) {
        List<String> result = new ArrayList<>();
        if (json == null || json.isEmpty()) return result;
        try {
            JSONArray array = new JSONArray(json);
            for (int i = 0; i < array.length(); i++) {
                String item = array.optString(i, "");
                if (!item.isEmpty()) result.add(item);
            }
        } catch (Exception ignored) {
            // 存储损坏时重新开始一批
        }
        return result;
    }
}
