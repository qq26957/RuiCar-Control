package com.chery.carcontrol;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import java.io.File;
import java.io.FileOutputStream;

/**
 * 桌面小组件状态与外观配置存储：
 * - 车辆状态快照：由 Vue 端（见 src/composables/useDesktopWidget.ts）序列化为 JSON 后
 *   通过 CheryNativePlugin.updateWidget 写入 SharedPreferences，Provider 渲染时读取；
 * - 自定义配置：小组件自定义车辆名称与模型图片（由 CheryNativePlugin.setWidgetConfig 写入），
 *   图片经缩放压缩后保存为应用私有目录下的 PNG 文件，Provider 刷新时解码为 Bitmap 展示。
 */
final class WidgetStateStore {

    private static final String PREFS_NAME = "chery_widget_state";
    private static final String KEY_STATE = "state";
    private static final String KEY_CUSTOM_NAME = "custom_name";
    private static final String KEY_IMAGE_SIG = "custom_image_sig";

    /** 自定义模型图片最终保存尺寸上限（与小组件车图区域比例接近，控制 RemoteViews 事务体积） */
    private static final String IMAGE_FILE_NAME = "widget_car_custom.png";
    private static final int IMAGE_MAX_WIDTH = 360;
    private static final int IMAGE_MAX_HEIGHT = 240;

    /** 自定义模型图片解码缓存：图片文件未变化时复用同一 Bitmap，避免每次刷新小组件都重复解码 */
    private static Bitmap cachedCustomImage;
    private static String cachedCustomImageTag = "";

    private WidgetStateStore() {
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    static void save(Context context, String payload) {
        if (context == null || payload == null) return;
        prefs(context).edit().putString(KEY_STATE, payload).apply();
    }

    static String load(Context context) {
        if (context == null) return "";
        return prefs(context).getString(KEY_STATE, "");
    }

    /** 保存小组件自定义车辆名称（空字符串表示使用车辆原始名称） */
    static void saveCustomName(Context context, String name) {
        if (context == null) return;
        String value = name == null ? "" : name.trim();
        prefs(context).edit().putString(KEY_CUSTOM_NAME, value).apply();
    }

    static String loadCustomName(Context context) {
        if (context == null) return "";
        String value = prefs(context).getString(KEY_CUSTOM_NAME, "");
        return value == null ? "" : value.trim();
    }

    private static File imageFile(Context context) {
        return new File(context.getApplicationContext().getFilesDir(), IMAGE_FILE_NAME);
    }

    /** 读取自定义模型图片；未设置或解码失败返回 null（由调用方回退内置车型模型） */
    static synchronized Bitmap loadCustomImage(Context context) {
        if (context == null) return null;
        try {
            File file = imageFile(context);
            if (!file.exists() || file.length() == 0) {
                invalidateImageCache();
                return null;
            }
            String tag = file.lastModified() + "|" + file.length();
            if (cachedCustomImage != null && !cachedCustomImage.isRecycled()
                    && tag.equals(cachedCustomImageTag)) {
                return cachedCustomImage;
            }
            Bitmap decoded = BitmapFactory.decodeFile(file.getAbsolutePath());
            if (decoded == null) {
                invalidateImageCache();
                return null;
            }
            cachedCustomImage = decoded;
            cachedCustomImageTag = tag;
            return decoded;
        } catch (Exception err) {
            return null;
        }
    }

    /** 清除解码缓存（图片写入 / 删除后调用，确保下次加载重新解码） */
    private static synchronized void invalidateImageCache() {
        cachedCustomImage = null;
        cachedCustomImageTag = "";
    }

    /**
     * 保存自定义模型图片（data:image/... 的 Base64 DataURL）。
     * 传入空字符串或非法数据时清除已有图片；图片内容未变化时跳过重复解码。
     */
    static void saveCustomImage(Context context, String dataUrl) {
        if (context == null) return;
        if (dataUrl == null || !dataUrl.startsWith("data:image/")) {
            clearCustomImage(context);
            return;
        }
        int comma = dataUrl.indexOf(',');
        if (comma < 0 || comma >= dataUrl.length() - 1) {
            clearCustomImage(context);
            return;
        }

        SharedPreferences prefs = prefs(context);
        File file = imageFile(context);
        String signature = String.valueOf(dataUrl.hashCode());
        if (prefs.getString(KEY_IMAGE_SIG, "").equals(signature) && file.exists() && file.length() > 0) {
            return;
        }

        try {
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);

            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                clearCustomImage(context);
                return;
            }

            int sample = 1;
            while (bounds.outWidth / (sample * 2) > IMAGE_MAX_WIDTH * 2
                    || bounds.outHeight / (sample * 2) > IMAGE_MAX_HEIGHT * 2) {
                sample *= 2;
            }
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            Bitmap decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (decoded == null) {
                clearCustomImage(context);
                return;
            }

            float scale = Math.min(1f, Math.min(
                    IMAGE_MAX_WIDTH / (float) decoded.getWidth(),
                    IMAGE_MAX_HEIGHT / (float) decoded.getHeight()));
            int targetW = Math.max(1, Math.round(decoded.getWidth() * scale));
            int targetH = Math.max(1, Math.round(decoded.getHeight() * scale));
            Bitmap scaled = decoded;
            if (targetW != decoded.getWidth() || targetH != decoded.getHeight()) {
                scaled = Bitmap.createScaledBitmap(decoded, targetW, targetH, true);
            }

            FileOutputStream out = new FileOutputStream(file);
            try {
                scaled.compress(Bitmap.CompressFormat.PNG, 100, out);
                out.flush();
            } finally {
                out.close();
            }
            if (scaled != decoded) scaled.recycle();
            decoded.recycle();
            prefs.edit().putString(KEY_IMAGE_SIG, signature).apply();
            invalidateImageCache();
        } catch (Exception err) {
            // 图片解析或写入失败时保留原有配置，不打断小组件刷新
        }
    }

    /** 清除自定义模型图片与签名，恢复按车型显示内置模型 */
    static void clearCustomImage(Context context) {
        if (context == null) return;
        try {
            File file = imageFile(context);
            if (file.exists()) {
                // noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        } catch (Exception ignored) {
            // 删除失败不影响后续逻辑
        }
        prefs(context).edit().remove(KEY_IMAGE_SIG).apply();
        invalidateImageCache();
    }
}
