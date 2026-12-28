package com.chery.carcontrol;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.util.Log;

/**
 * 紧凑两行桌面小组件 Provider（4x2，2 排布局）：
 * - 第一行：车名 / 状态胶囊 / 续航 / 油电剩余量 + 车模型；
 * - 第二行：解锁、空调、车窗、后备箱快捷按钮（点击后需指纹验证）。
 *
 * 渲染逻辑复用 CarWidgetProvider.buildCompactViews，数据与配置与标准版共用。
 */
public class CompactCarWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetManager == null || appWidgetIds == null || appWidgetIds.length == 0) return;
        try {
            appWidgetManager.updateAppWidget(appWidgetIds, CarWidgetProvider.buildCompactViews(context));
        } catch (Exception err) {
            Log.w(CarWidgetProvider.TAG, "紧凑版小组件刷新失败", err);
        }
    }
}
