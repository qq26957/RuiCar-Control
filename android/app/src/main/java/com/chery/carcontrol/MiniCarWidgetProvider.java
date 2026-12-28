package com.chery.carcontrol;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.util.Log;

/**
 * 迷你桌面小组件 Provider（2x2，两行信息布局）：
 * - 第一行：车名 / 状态胶囊；
 * - 第二行：综合续航 + 小尺寸车模型；
 * - 底部：油量 / 电量百分比胶囊；无车控按钮。
 *
 * 渲染逻辑复用 CarWidgetProvider.buildMiniViews，数据与配置与其它尺寸共用。
 */
public class MiniCarWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetManager == null || appWidgetIds == null || appWidgetIds.length == 0) return;
        try {
            appWidgetManager.updateAppWidget(appWidgetIds, CarWidgetProvider.buildMiniViews(context));
        } catch (Exception err) {
            Log.w(CarWidgetProvider.TAG, "迷你版小组件刷新失败", err);
        }
    }
}
