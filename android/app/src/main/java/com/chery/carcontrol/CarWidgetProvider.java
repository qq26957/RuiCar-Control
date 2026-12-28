package com.chery.carcontrol;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 桌面小组件 Provider：
 * - 标准版（4x3，3 排布局）：车名/状态/续航 + 车模型 + 能源剩余量 + 底部车控按钮；
 * - 紧凑版（4x2，2 排布局）：第一行车辆信息 + 车图，第二行车控按钮（见 CompactCarWidgetProvider）。
 *
 * 两组小组件共用同一份车辆状态快照与外观配置（自定义车辆名称 / 模型图片）。
 * 所有车控按钮点击后都由 WidgetActionActivity 进行指纹验证，
 * 验证通过才转发动作给 MainActivity；点击车图 / 标题区域则直接打开 App。
 */
public class CarWidgetProvider extends AppWidgetProvider {

    static final String ACTION_LOCK = "lock";
    static final String ACTION_CLIMATE = "climate";
    static final String ACTION_WINDOWS = "windows";
    static final String ACTION_TRUNK = "trunk";

    static final String TAG = "CarWidgetProvider";

    private static final int REQ_OPEN_APP = 100;
    private static final int REQ_ACTION_LOCK = 201;
    private static final int REQ_ACTION_CLIMATE = 202;
    private static final int REQ_ACTION_WINDOWS = 203;
    private static final int REQ_ACTION_TRUNK = 204;

    /* ── 文字 / 状态配色 ── */
    private static final int COLOR_LOCKED = 0xFF2F9E6E;
    private static final int COLOR_UNLOCKED = 0xFFC4841D;
    private static final int COLOR_CHARGING = 0xFF2F9E6E;
    private static final int COLOR_NEUTRAL = 0xFF748296;

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetManager == null || appWidgetIds == null || appWidgetIds.length == 0) return;
        try {
            appWidgetManager.updateAppWidget(appWidgetIds, buildViews(context));
        } catch (Exception err) {
            Log.w(TAG, "标准版小组件刷新失败", err);
        }
    }

    /** 前端同步车辆摘要 / 自定义配置后刷新所有桌面小组件实例（标准版 + 紧凑版 + 迷你版） */
    static void updateAllWidgets(Context context) {
        if (context == null) return;
        try {
            Context appContext = context.getApplicationContext();
            AppWidgetManager manager = AppWidgetManager.getInstance(appContext);

            // 三种尺寸分别更新，单一尺寸失败不影响其它尺寸
            int[] ids = manager.getAppWidgetIds(new ComponentName(appContext, CarWidgetProvider.class));
            if (ids != null && ids.length > 0) {
                try {
                    manager.updateAppWidget(ids, buildViews(appContext));
                } catch (Exception err) {
                    Log.w(TAG, "更新标准版小组件失败", err);
                }
            }

            int[] compactIds = manager.getAppWidgetIds(
                    new ComponentName(appContext, CompactCarWidgetProvider.class));
            if (compactIds != null && compactIds.length > 0) {
                try {
                    manager.updateAppWidget(compactIds, buildCompactViews(appContext));
                } catch (Exception err) {
                    Log.w(TAG, "更新紧凑版小组件失败", err);
                }
            }

            int[] miniIds = manager.getAppWidgetIds(
                    new ComponentName(appContext, MiniCarWidgetProvider.class));
            if (miniIds != null && miniIds.length > 0) {
                try {
                    manager.updateAppWidget(miniIds, buildMiniViews(appContext));
                } catch (Exception err) {
                    Log.w(TAG, "更新迷你版小组件失败", err);
                }
            }
        } catch (Exception ignored) {
            // 桌面 / 系统异常时不影响前台功能
        }
    }

    /** 标准版（4x3）布局 */
    static RemoteViews buildViews(Context context) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_car_control);
        WidgetData data = WidgetData.parse(WidgetStateStore.load(context));
        String customName = WidgetStateStore.loadCustomName(context);

        bindHeader(context, views, data, customName);
        bindStatusChip(context, views, data);
        bindRange(context, views, data);
        bindCarImage(context, views, data);
        bindEnergy(context, views, data);
        boolean showCharge = bindChargeCapsule(context, views, data);
        views.setViewVisibility(R.id.widget_range_caption,
                showCharge ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.widget_updated_at, buildUpdatedText(context, data));

        // 齿轮 / 车图 / 车名 / 刷新：点击直接打开 App（无需指纹）
        PendingIntent openApp = openAppPendingIntent(context);
        views.setOnClickPendingIntent(R.id.widget_btn_settings, openApp);
        views.setOnClickPendingIntent(R.id.widget_car_image, openApp);
        views.setOnClickPendingIntent(R.id.widget_car_name, openApp);
        views.setOnClickPendingIntent(R.id.widget_btn_refresh, openApp);
        views.setOnClickPendingIntent(R.id.widget_updated_at, openApp);

        bindButtons(context, views, data);
        return views;
    }

    /** 紧凑版（4x2，两行）布局 */
    static RemoteViews buildCompactViews(Context context) {
        RemoteViews views = new RemoteViews(
                context.getPackageName(), R.layout.widget_car_control_compact);
        WidgetData data = WidgetData.parse(WidgetStateStore.load(context));
        String customName = WidgetStateStore.loadCustomName(context);

        bindHeader(context, views, data, customName);
        bindStatusChip(context, views, data);
        bindRange(context, views, data);
        bindCarImage(context, views, data);
        bindEnergy(context, views, data);

        // 紧凑版不展示齿轮与刷新图标：车图 / 车名点击直接打开 App
        PendingIntent openApp = openAppPendingIntent(context);
        views.setOnClickPendingIntent(R.id.widget_car_image, openApp);
        views.setOnClickPendingIntent(R.id.widget_car_name, openApp);

        boolean showCharge = bindChargeCapsule(context, views, data);
        if (showCharge) {
            // 充电中隐藏油电胶囊，由充电信息胶囊替代
            views.setViewVisibility(R.id.widget_fuel_group, View.GONE);
            views.setViewVisibility(R.id.widget_battery_group, View.GONE);
        }

        bindButtons(context, views, data);
        return views;
    }

    /** 迷你版（2x2）布局：仅展示信息，无车控按钮 */
    static RemoteViews buildMiniViews(Context context) {
        RemoteViews views = new RemoteViews(
                context.getPackageName(), R.layout.widget_car_control_mini);
        WidgetData data = WidgetData.parse(WidgetStateStore.load(context));
        String customName = WidgetStateStore.loadCustomName(context);

        bindHeader(context, views, data, customName);
        bindStatusChip(context, views, data);
        bindRange(context, views, data);
        bindCarImage(context, views, data);
        bindEnergy(context, views, data);
        views.setTextViewText(R.id.widget_updated_at, buildUpdatedText(context, data));

        boolean showCharge = bindChargeCapsule(context, views, data);
        if (showCharge) {
            // 充电中隐藏油电胶囊，由充电信息胶囊替代
            views.setViewVisibility(R.id.widget_fuel_group, View.GONE);
            views.setViewVisibility(R.id.widget_battery_group, View.GONE);
        }

        // 迷你版无按钮：车图 / 车名 / 更新时间点击直接打开 App
        PendingIntent openApp = openAppPendingIntent(context);
        views.setOnClickPendingIntent(R.id.widget_car_image, openApp);
        views.setOnClickPendingIntent(R.id.widget_car_name, openApp);
        views.setOnClickPendingIntent(R.id.widget_updated_at, openApp);
        return views;
    }

    /** 车名：自定义名称优先，其次车辆名称，最后占位文案 */
    private static void bindHeader(
            Context context, RemoteViews views, WidgetData data, String customName) {
        String name;
        if (customName != null && !customName.isEmpty()) {
            name = customName;
        } else if (data.hasData && !data.name.isEmpty()) {
            name = data.name;
        } else {
            name = context.getString(R.string.widget_name_empty);
        }
        views.setTextViewText(R.id.widget_car_name, name);
    }

    /** 状态胶囊：未同步 / 充电中 / 已解锁 / 已锁车，并随状态切换语义配色 */
    private static void bindStatusChip(Context context, RemoteViews views, WidgetData data) {
        views.setTextViewText(R.id.widget_status_chip, buildStatusText(context, data));

        int bgRes;
        int textColor;
        if (!data.hasData) {
            bgRes = R.drawable.widget_chip_bg;
            textColor = COLOR_NEUTRAL;
        } else if (data.charging) {
            bgRes = R.drawable.widget_chip_bg_charging;
            textColor = COLOR_CHARGING;
        } else if (!data.locked) {
            bgRes = R.drawable.widget_chip_bg_unlocked;
            textColor = COLOR_UNLOCKED;
        } else {
            bgRes = R.drawable.widget_chip_bg_locked;
            textColor = COLOR_LOCKED;
        }
        views.setInt(R.id.widget_status_chip, "setBackgroundResource", bgRes);
        views.setTextColor(R.id.widget_status_chip, textColor);
    }

    /** 大号综合续航（电量续航 + 油量续航，按动力类型隐藏不适用部分） */
    private static void bindRange(Context context, RemoteViews views, WidgetData data) {
        String placeholder = context.getString(R.string.widget_value_placeholder);
        boolean hasEvRange = data.hasData && data.showBattery && data.evRangeKm >= 0;
        boolean hasFuelRange = data.hasData && data.showFuel && data.fuelRangeKm >= 0;
        boolean hasRange = hasEvRange || hasFuelRange;
        int totalRange = 0;
        if (hasEvRange) totalRange += data.evRangeKm;
        if (hasFuelRange) totalRange += data.fuelRangeKm;
        views.setTextViewText(R.id.widget_range_value,
                hasRange ? String.valueOf(totalRange) : placeholder);
        views.setTextViewText(R.id.widget_range_unit, context.getString(R.string.widget_range_unit));
    }

    /** 车模型：优先使用自定义模型图片，否则按车型展示内置 SUV / 轿车模型 */
    private static void bindCarImage(Context context, RemoteViews views, WidgetData data) {
        Bitmap custom = WidgetStateStore.loadCustomImage(context);
        if (custom != null) {
            views.setImageViewBitmap(R.id.widget_car_image, custom);
        } else {
            views.setImageViewResource(R.id.widget_car_image,
                    "sedan".equals(data.bodyType)
                            ? R.drawable.widget_car_sedan
                            : R.drawable.widget_car_suv);
        }
    }

    /** 能源剩余量（纯油车隐藏电量胶囊，纯电车隐藏油量胶囊） */
    private static void bindEnergy(Context context, RemoteViews views, WidgetData data) {
        boolean showBattery = !data.hasData || data.showBattery;
        boolean showFuel = !data.hasData || data.showFuel;
        if (showFuel) {
            views.setViewVisibility(R.id.widget_fuel_group, View.VISIBLE);
            views.setTextViewText(R.id.widget_fuel_percent,
                    formatPercent(context, data.hasData && data.fuelPercent >= 0, data.fuelPercent));
        } else {
            views.setViewVisibility(R.id.widget_fuel_group, View.GONE);
        }
        if (showBattery) {
            views.setViewVisibility(R.id.widget_battery_group, View.VISIBLE);
            views.setTextViewText(R.id.widget_battery_percent,
                    formatPercent(context, data.hasData && data.batteryPercent >= 0, data.batteryPercent));
        } else {
            views.setViewVisibility(R.id.widget_battery_group, View.GONE);
        }
    }

    /**
     * 充电信息胶囊：充电中且有功率或预计剩余时间时展示（如「7.2 kW · 约2小时25分」）。
     * 紧凑版 / 迷你版用它替代油电胶囊，标准版用它替换「综合续航」标题。
     *
     * @return 是否展示了充电信息（供调用方决定隐藏原油电胶囊或续航标题）
     */
    private static boolean bindChargeCapsule(Context context, RemoteViews views, WidgetData data) {
        boolean charging = data.hasData && data.charging;
        boolean hasPower = charging && data.chargePowerKw >= 0;
        boolean hasRemain = charging && data.chargeRemainMin >= 0;
        boolean show = hasPower || hasRemain;
        views.setViewVisibility(R.id.widget_charge_group, show ? View.VISIBLE : View.GONE);
        if (show) {
            views.setTextViewText(R.id.widget_charge_summary, buildChargeSummary(context, data));
        }
        return show;
    }

    /** 充电摘要：「功率 · 预计剩余时间」，缺任一项时只展示有数据的一项 */
    private static String buildChargeSummary(Context context, WidgetData data) {
        boolean hasPower = data.chargePowerKw >= 0;
        boolean hasRemain = data.chargeRemainMin >= 0;
        String power = hasPower
                ? context.getString(R.string.widget_charge_power_format, data.chargePowerKw)
                : "";
        String remain = hasRemain
                ? buildChargeRemainText(context, data.chargeRemainMin)
                : "";
        if (hasPower && hasRemain) {
            return context.getString(R.string.widget_charge_summary_format, power, remain);
        }
        return hasPower ? power : remain;
    }

    /** 预计剩余充电时间：分钟数转为「约2小时25分」语义 */
    private static String buildChargeRemainText(Context context, int minutes) {
        if (minutes <= 0) return context.getString(R.string.widget_charge_remain_soon);
        return context.getString(R.string.widget_charge_remain_format,
                formatChargeDuration(context, minutes));
    }

    private static String formatChargeDuration(Context context, int minutes) {
        int hours = minutes / 60;
        int mins = minutes % 60;
        if (hours <= 0) return context.getString(R.string.widget_duration_min, mins);
        if (mins == 0) return context.getString(R.string.widget_duration_hour, hours);
        return context.getString(R.string.widget_duration_hour_min, hours, mins);
    }

    /** 底部车控按钮（图标/背景随状态切换，点击后需指纹验证） */
    private static void bindButtons(Context context, RemoteViews views, WidgetData data) {
        boolean locked = data.locked;
        bindButton(views, context, R.id.widget_btn_lock,
                locked ? R.string.widget_btn_unlock : R.string.widget_btn_lock,
                locked ? R.drawable.ic_widget_unlock : R.drawable.ic_widget_lock,
                R.drawable.ic_widget_lock_active,
                data.hasData && !locked,
                ACTION_LOCK, REQ_ACTION_LOCK);

        bindButton(views, context, R.id.widget_btn_climate,
                R.string.widget_btn_climate,
                R.drawable.ic_widget_snow,
                R.drawable.ic_widget_snow_active,
                data.hasData && data.climateOn,
                ACTION_CLIMATE, REQ_ACTION_CLIMATE);

        bindButton(views, context, R.id.widget_btn_windows,
                R.string.widget_btn_windows,
                R.drawable.ic_widget_window,
                R.drawable.ic_widget_window_active,
                data.hasData && !data.windowsClosed,
                ACTION_WINDOWS, REQ_ACTION_WINDOWS);

        bindButton(views, context, R.id.widget_btn_trunk,
                R.string.widget_btn_trunk,
                R.drawable.ic_widget_trunk,
                R.drawable.ic_widget_trunk_active,
                data.hasData && data.trunkOpen,
                ACTION_TRUNK, REQ_ACTION_TRUNK);
    }

    /** 状态胶囊：未同步 / 充电中 / 已解锁 / 已锁车 */
    private static String buildStatusText(Context context, WidgetData data) {
        if (!data.hasData) return context.getString(R.string.widget_updated_placeholder);
        if (data.charging) return context.getString(R.string.widget_status_charging);
        if (!data.locked) return context.getString(R.string.widget_status_unlocked);
        return context.getString(R.string.widget_status_locked);
    }

    private static String formatPercent(Context context, boolean available, int percent) {
        if (!available) return context.getString(R.string.widget_value_placeholder);
        int clamped = Math.max(0, Math.min(100, percent));
        return context.getString(R.string.widget_percent_format, clamped);
    }

    private static void bindButton(
            RemoteViews views,
            Context context,
            int buttonId,
            int descriptionRes,
            int iconRes,
            int activeIconRes,
            boolean active,
            String action,
            int requestCode) {
        views.setImageViewResource(buttonId, active ? activeIconRes : iconRes);
        views.setContentDescription(buttonId, context.getString(descriptionRes));
        views.setInt(buttonId, "setBackgroundResource",
                active ? R.drawable.widget_btn_bg_active : R.drawable.widget_btn_bg);
        views.setOnClickPendingIntent(buttonId, actionPendingIntent(context, action, requestCode));
    }

    /** 更新时间：HH:mm 更新 / 未同步（只显示时分，保持信息行紧凑） */
    private static String buildUpdatedText(Context context, WidgetData data) {
        if (!data.hasData || data.updatedAt <= 0L) {
            return context.getString(R.string.widget_updated_placeholder);
        }
        String timeText = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(data.updatedAt));
        return context.getString(R.string.widget_updated_format, timeText);
    }

    /** 点击车图 / 标题区域：直接打开 App（无需指纹） */
    private static PendingIntent openAppPendingIntent(Context context) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, REQ_OPEN_APP, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** 点击车控按钮：先进入透明指纹验证页，验证通过后才执行动作 */
    private static PendingIntent actionPendingIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, WidgetActionActivity.class);
        intent.putExtra(WidgetActionActivity.EXTRA_WIDGET_ACTION, action);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** 前端同步过来的车辆摘要（对应 src/services/native.ts 的 WidgetPayload） */
    static final class WidgetData {
        boolean hasData;
        String name = "";
        String bodyType = "suv";
        boolean locked = true;
        boolean trunkOpen;
        boolean climateOn;
        boolean windowsClosed = true;
        boolean charging;
        double chargePowerKw = -1;
        int chargeRemainMin = -1;
        boolean showBattery = true;
        boolean showFuel = true;
        int batteryPercent = -1;
        int evRangeKm = -1;
        int fuelPercent = -1;
        int fuelRangeKm = -1;
        long updatedAt;

        static WidgetData parse(String json) {
            WidgetData data = new WidgetData();
            if (json == null || json.isEmpty()) return data;
            try {
                JSONObject obj = new JSONObject(json);
                data.hasData = obj.optBoolean("hasData", false);
                data.name = obj.optString("name", "");
                data.bodyType = obj.optString("bodyType", "suv");
                data.locked = obj.optBoolean("locked", true);
                data.trunkOpen = obj.optBoolean("trunkOpen", false);
                data.climateOn = obj.optBoolean("climateOn", false);
                data.windowsClosed = obj.optBoolean("windowsClosed", true);
                data.charging = obj.optBoolean("charging", false);
                data.showBattery = obj.optBoolean("showBattery", true);
                data.showFuel = obj.optBoolean("showFuel", true);
                data.batteryPercent = readInt(obj, "batteryPercent");
                data.evRangeKm = readInt(obj, "evRangeKm");
                data.fuelPercent = readInt(obj, "fuelPercent");
                data.fuelRangeKm = readInt(obj, "fuelRangeKm");
                data.updatedAt = obj.optLong("updatedAt", 0L);
                double powerKw = obj.optDouble("chargingPowerKw", -1);
                data.chargePowerKw = Double.isNaN(powerKw) || powerKw < 0 ? -1 : powerKw;
                int remainMin = readInt(obj, "chargingRemainMin");
                data.chargeRemainMin = remainMin < 0 ? -1 : remainMin;
            } catch (Exception ignored) {
                // 数据损坏时按空数据展示占位内容
            }
            return data;
        }

        private static int readInt(JSONObject obj, String key) {
            if (!obj.has(key) || obj.isNull(key)) return -1;
            double value = obj.optDouble(key, Double.NaN);
            if (Double.isNaN(value)) return -1;
            return (int) Math.round(value);
        }
    }
}
