package com.chery.carcontrol;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.view.Surface;
import android.view.Window;
import android.webkit.WebSettings;

import androidx.activity.result.ActivityResult;
import androidx.annotation.RequiresApi;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationListenerCompat;
import androidx.core.location.LocationManagerCompat;
import androidx.core.location.LocationRequestCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 自定义原生插件：把 Vue 页面需要的 Android 原生能力通过 Capacitor 桥接出去。
 *
 * JS 侧调用方式（见 src/services/native.ts）：
 *   registerPlugin('CheryNative').openNavigation({ lat, lng, label })
 *   registerPlugin('CheryNative').getDeviceInfo()
 *   registerPlugin('CheryNative').setImmersive({ enabled })
 *   registerPlugin('CheryNative').reverseGeocode({ lat, lng })
 *   registerPlugin('CheryNative').openAmapSearch({ keyword, lat, lng })
 *   registerPlugin('CheryNative').getPreciseLocation({ timeout, maxAccuracy })
 *   registerPlugin('CheryNative').startPreciseLocationWatch({ interval })
 *   registerPlugin('CheryNative').stopPreciseLocationWatch()
 *   registerPlugin('CheryNative').startCompassWatch()
 *   registerPlugin('CheryNative').stopCompassWatch()
 *   registerPlugin('CheryNative').openAppSettings()
 *   registerPlugin('CheryNative').authenticateBiometric({ title, subtitle, cancelText })
 *   registerPlugin('CheryNative').updateWidget({ payload })
 *   registerPlugin('CheryNative').setWidgetConfig({ name, image })
 *   registerPlugin('CheryNative').getWidgetAction()
 *   registerPlugin('CheryNative').pinWidget({ type })
 *   registerPlugin('CheryNative').requestNotificationPermission()
 *   registerPlugin('CheryNative').pushControlNotification({ vehicleName, items })
 */
@CapacitorPlugin(
        name = "CheryNative",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = { Manifest.permission.POST_NOTIFICATIONS })
        })
public class CheryNativePlugin extends Plugin {

    /**
     * 调起本地地图 App 导航到车辆坐标。
     * 依次尝试高德 -> 百度 -> 系统 geo: 协议，均不可用时返回 opened=false 由前端兜底。
     */
    @PluginMethod
    public void openNavigation(PluginCall call) {
        Double lat = call.getDouble("lat");
        Double lng = call.getDouble("lng");
        String label = call.getString("label", "车辆位置");

        if (lat == null || lng == null) {
            call.reject("缺少坐标参数 lat / lng");
            return;
        }

        String encodedLabel = Uri.encode(label == null ? "车辆位置" : label);
        String coordinate = lat + "," + lng;

        // 1. 高德地图
        String amapUri = "androidamap://viewMap?sourceApplication=chery-car-control"
                + "&poiname=" + encodedLabel
                + "&lat=" + lat
                + "&lon=" + lng
                + "&dev=0";
        if (tryStartMap(amapUri, "com.autonavi.minimap")) {
            resolveOpened(call, "amap");
            return;
        }

        // 2. 百度地图
        String baiduUri = "baidumap://map/direction?destination=latlng:" + coordinate
                + "|name:" + encodedLabel
                + "&coord_type=gcj02&mode=driving&src=andr.chery.carcontrol";
        if (tryStartMap(baiduUri, "com.baidu.BaiduMap")) {
            resolveOpened(call, "baidu");
            return;
        }

        // 3. 系统通用 geo: 协议（会交给默认地图 App 或弹出选择器）
        try {
            Intent geoIntent = new Intent(Intent.ACTION_VIEW,
                    Uri.parse("geo:" + coordinate + "?q=" + coordinate + "(" + encodedLabel + ")"));
            geoIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(geoIntent);
            resolveOpened(call, "geo");
            return;
        } catch (ActivityNotFoundException ignored) {
            // 继续兜底
        } catch (Exception ignored) {
            // 继续兜底
        }

        JSObject ret = new JSObject();
        ret.put("opened", false);
        call.resolve(ret);
    }

    private boolean tryStartMap(String uri, String packageName) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
            intent.setPackage(packageName);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            return true;
        } catch (ActivityNotFoundException ignored) {
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void resolveOpened(PluginCall call, String app) {
        JSObject ret = new JSObject();
        ret.put("opened", true);
        ret.put("app", app);
        call.resolve(ret);
    }

    /** 读取原生设备信息，用于「我的 / 关于」页面展示 */
    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        String appVersion = "1.0.0";
        try {
            PackageInfo info = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
            if (info.versionName != null) {
                appVersion = info.versionName;
            }
        } catch (Exception ignored) {
            // 使用默认版本号
        }

        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("model", Build.MODEL);
        ret.put("manufacturer", Build.MANUFACTURER);
        ret.put("osVersion", Build.VERSION.RELEASE);
        ret.put("appVersion", appVersion);
        call.resolve(ret);
    }

    /** 切换沉浸式全屏（隐藏 / 显示状态栏与导航栏） */
    @PluginMethod
    public void setImmersive(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled", false);
        final boolean target = enabled != null && enabled;

        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(window, window.getDecorView());
            if (target) {
                controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }
            // 同步 WebView 的视口尺寸
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebSettings settings = getBridge().getWebView().getSettings();
                settings.setLoadWithOverviewMode(true);
            }
        });

        JSObject ret = new JSObject();
        ret.put("enabled", target);
        call.resolve(ret);
    }

    /**
     * 跳转到高德地图 App 并搜索指定关键字（搜索栏自动填入站点名称）。
     * 依次尝试高德 POI 搜索 scheme -> uri.amap.com 网页搜索（callnative=1 优先唤起 App），
     * 均不可用时返回 opened=false 由前端兜底。
     */
    @PluginMethod
    public void openAmapSearch(PluginCall call) {
        String keyword = call.getString("keyword");
        if (keyword == null || keyword.trim().isEmpty()) {
            call.reject("缺少搜索关键字参数 keyword");
            return;
        }
        String encodedKeyword = Uri.encode(keyword.trim());

        // 1. 高德地图 App 关键字搜索（搜索栏自动填入关键字）
        String amapUri = "androidamap://poi?sourceApplication=chery-car-control"
                + "&keywords=" + encodedKeyword
                + "&dev=0";
        if (tryStartMap(amapUri, "com.autonavi.minimap")) {
            resolveOpened(call, "amap");
            return;
        }

        // 2. 高德 URI 搜索页（callnative=1 时安装高德 App 会直接唤起）
        try {
            String url = "https://uri.amap.com/search?keyword=" + encodedKeyword
                    + "&callnative=1&src=chery-car-control";
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            resolveOpened(call, "web");
            return;
        } catch (ActivityNotFoundException ignored) {
            // 继续兜底
        } catch (Exception ignored) {
            // 继续兜底
        }

        JSObject ret = new JSObject();
        ret.put("opened", false);
        call.resolve(ret);
    }

    /**
     * 逆地理编码：经纬度 → 中文地址（用于行驶记录起止地点）。
     * 使用系统 Geocoder（国内 ROM 通常由系统 / 厂商服务提供）；
     * 服务不可用、无网络或未返回结果时返回空地址，由前端降级展示。
     */
    @PluginMethod
    public void reverseGeocode(PluginCall call) {
        Double lat = call.getDouble("lat");
        Double lng = call.getDouble("lng");
        if (lat == null || lng == null) {
            call.reject("缺少坐标参数 lat / lng");
            return;
        }
        final double targetLat = lat;
        final double targetLng = lng;
        final android.content.Context context = getContext().getApplicationContext();
        new Thread(() -> {
            String address = "";
            try {
                if (Geocoder.isPresent()) {
                    Geocoder geocoder = new Geocoder(context, Locale.getDefault());
                    List<Address> results = geocoder.getFromLocation(targetLat, targetLng, 1);
                    if (results != null && !results.isEmpty()) {
                        Address addr = results.get(0);
                        String line = addr.getAddressLine(0);
                        if (line != null && !line.trim().isEmpty()) {
                            address = line.trim();
                        } else {
                            address = joinAddress(addr);
                        }
                    }
                }
            } catch (Exception ignored) {
                // 系统未提供逆地理服务或网络不可用：返回空地址
            }
            final JSObject ret = new JSObject();
            ret.put("address", address);
            if (getActivity() != null) {
                getActivity().runOnUiThread(() -> call.resolve(ret));
            } else {
                call.resolve(ret);
            }
        }, "chery-reverse-geocode").start();
    }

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

    /** 生物识别进行中的取消信号，页面销毁时取消 */
    private CancellationSignal biometricSignal;

    /**
     * 保存 Vue 端同步的车辆摘要并刷新桌面小组件。
     * payload 为 JSON 字符串，字段见 src/services/native.ts 的 WidgetPayload。
     */
    @PluginMethod
    public void updateWidget(PluginCall call) {
        String payload = call.getString("payload");
        if (payload == null) {
            call.reject("缺少 payload 参数");
            return;
        }
        WidgetStateStore.save(getContext(), payload);
        CarWidgetProvider.updateAllWidgets(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    /**
     * 保存桌面小组件外观配置并刷新所有小组件（标准版 + 紧凑版）：
     * - name：自定义车辆名称（空字符串表示使用车辆原始名称）；
     * - image：模型图片 DataURL（空字符串表示恢复内置车型模型）。
     * 图片解码与落盘在后台线程执行，完成后回到 UI 线程 resolve。
     */
    @PluginMethod
    public void setWidgetConfig(PluginCall call) {
        String rawName = call.getString("name", "");
        String rawImage = call.getString("image", "");
        final String name = rawName == null ? "" : rawName.trim();
        final String image = rawImage == null ? "" : rawImage.trim();
        final Context appContext = getContext().getApplicationContext();

        new Thread(() -> {
            WidgetStateStore.saveCustomName(appContext, name);
            if (image.isEmpty()) {
                WidgetStateStore.clearCustomImage(appContext);
            } else {
                WidgetStateStore.saveCustomImage(appContext, image);
            }
            CarWidgetProvider.updateAllWidgets(appContext);

            final JSObject ret = new JSObject();
            ret.put("ok", true);
            Activity activity = getActivity();
            if (activity != null) {
                activity.runOnUiThread(() -> call.resolve(ret));
            } else {
                call.resolve(ret);
            }
        }, "chery-widget-config").start();
    }

    /**
     * 读取并消费一次小组件指纹验证后转发的动作（lock / climate / windows / trunk）。
     * 无待执行动作时返回空字符串 action。
     */
    @PluginMethod
    public void getWidgetAction(PluginCall call) {
        String action = "";
        Activity activity = getActivity();
        if (activity != null) {
            Intent intent = activity.getIntent();
            if (intent != null) {
                String pending = intent.getStringExtra(WidgetActionActivity.EXTRA_WIDGET_ACTION);
                if (pending != null && !pending.isEmpty()) {
                    action = pending;
                    intent.removeExtra(WidgetActionActivity.EXTRA_WIDGET_ACTION);
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("action", action);
        call.resolve(ret);
    }

    /**
     * 请求把指定尺寸的桌面小组件添加到桌面（系统弹出「添加小组件」确认框，由用户点确认完成）。
     * type：standard（4x3 标准版）/ compact（4x2 紧凑版）/ mini（2x2 迷你版）。
     * 返回 { supported, requested, status }，status：unsupported / added / dialog / ignored。
     * 部分国产桌面（小米/红米/vivo 等）虽然 isRequestPinAppWidgetSupported() 返回 true，
     * 但不会弹出确认框也不会添加；这里通过「组件数量是否增加 + 页面是否失焦」识别实际结果，
     * 识别为 ignored 时由前端展示手动添加指引，而不是误报已发送请求。
     */
    @PluginMethod
    public void pinWidget(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("页面不可用");
            return;
        }
        final Context appContext = getContext().getApplicationContext();
        String type = call.getString("type", "standard");
        final Class<?> providerClass;
        if ("compact".equals(type)) {
            providerClass = CompactCarWidgetProvider.class;
        } else if ("mini".equals(type)) {
            providerClass = MiniCarWidgetProvider.class;
        } else {
            providerClass = CarWidgetProvider.class;
        }

        activity.runOnUiThread(() -> {
            try {
                AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
                boolean supported = manager.isRequestPinAppWidgetSupported();
                if (!supported) {
                    resolvePinWidget(call, false, false, "unsupported");
                    return;
                }
                ComponentName provider = new ComponentName(appContext, providerClass);
                int beforeCount = manager.getAppWidgetIds(provider).length;
                boolean requested = manager.requestPinAppWidget(provider, null, null);
                if (!requested) {
                    resolvePinWidget(call, true, false, "ignored");
                    return;
                }
                waitPinWidgetResult(activity, manager, provider, beforeCount, call, 0);
            } catch (Exception err) {
                call.reject("添加小组件失败：" + err.getMessage());
            }
        });
    }

    private void waitPinWidgetResult(Activity activity, AppWidgetManager manager, ComponentName provider,
                                     int beforeCount, PluginCall call, int attempt) {
        if (activity.isFinishing() || activity.isDestroyed()) {
            resolvePinWidget(call, true, true, "dialog");
            return;
        }
        // 部分桌面（如小米）会跳过确认框直接添加组件
        if (manager.getAppWidgetIds(provider).length > beforeCount) {
            resolvePinWidget(call, true, true, "added");
            return;
        }
        // 系统确认框/小组件选择页已弹出时，当前页面会失去焦点
        if (!activity.hasWindowFocus()) {
            resolvePinWidget(call, true, true, "dialog");
            return;
        }
        if (attempt >= 15) {
            resolvePinWidget(call, true, true, "ignored");
            return;
        }
        new Handler(Looper.getMainLooper()).postDelayed(
                () -> waitPinWidgetResult(activity, manager, provider, beforeCount, call, attempt + 1),
                100);
    }

    private void resolvePinWidget(PluginCall call, boolean supported, boolean requested, String status) {
        JSObject ret = new JSObject();
        ret.put("supported", supported);
        ret.put("requested", requested);
        ret.put("status", status);
        call.resolve(ret);
    }

    /** 回到系统桌面，供手动添加小组件引导使用 */
    @PluginMethod
    public void openHome(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_HOME);
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().getApplicationContext().startActivity(intent);
            call.resolve();
        } catch (Exception err) {
            call.reject("无法返回桌面：" + err.getMessage());
        }
    }

    /**
     * 调起系统生物识别（指纹 / 面容）验证，用于解锁车辆前的二次确认。
     * 返回 { status: ok | cancelled | not_enrolled | unavailable | error, reason? }。
     * API 28+ 使用平台 BiometricPrompt；API 26/27 回退到系统锁屏凭据确认页。
     */
    @PluginMethod
    public void authenticateBiometric(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            resolveBiometric(call, "error", "页面不可用");
            return;
        }
        final String title = safeText(call.getString("title"), "指纹验证");
        final String subtitle = safeText(call.getString("subtitle"), "请验证指纹以继续操作");
        final String cancelText = safeText(call.getString("cancelText"), "取消");

        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                showBiometricPrompt(activity, call, title, subtitle, cancelText);
            } else {
                showKeyguardConfirm(call, title, subtitle);
            }
        });
    }

    @RequiresApi(Build.VERSION_CODES.P)
    private void showBiometricPrompt(
            Activity activity,
            PluginCall call,
            String title,
            String subtitle,
            String cancelText) {
        cancelBiometricSignal();
        final CancellationSignal signal = new CancellationSignal();
        biometricSignal = signal;
        final AtomicBoolean settled = new AtomicBoolean(false);

        BiometricPrompt prompt;
        try {
            prompt = new BiometricPrompt.Builder(activity)
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButton(cancelText, activity.getMainExecutor(),
                            (dialog, which) -> resolveBiometricOnce(call, settled, "cancelled", null))
                    .setConfirmationRequired(false)
                    .build();
        } catch (Exception err) {
            resolveBiometricOnce(call, settled, "unavailable", "当前设备不支持指纹验证");
            return;
        }

        try {
            prompt.authenticate(signal, activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    resolveBiometricOnce(call, settled, "ok", null);
                }

                @Override
                public void onAuthenticationError(int errorCode, CharSequence errString) {
                    String message = errString == null ? "" : errString.toString().trim();
                    switch (errorCode) {
                        case BIOMETRIC_ERROR_CANCELED:
                        case BIOMETRIC_ERROR_USER_CANCELED:
                        case BIOMETRIC_ERROR_NEGATIVE_BUTTON:
                            resolveBiometricOnce(call, settled, "cancelled", null);
                            break;
                        case BIOMETRIC_ERROR_NO_BIOMETRICS:
                            resolveBiometricOnce(call, settled, "not_enrolled", null);
                            break;
                        case BIOMETRIC_ERROR_HW_NOT_PRESENT:
                            resolveBiometricOnce(call, settled, "unavailable", null);
                            break;
                        case BIOMETRIC_ERROR_LOCKOUT:
                        case BIOMETRIC_ERROR_LOCKOUT_PERMANENT:
                            resolveBiometricOnce(call, settled, "error", "尝试次数过多，请稍后再试");
                            break;
                        case BIOMETRIC_ERROR_TIMEOUT:
                            resolveBiometricOnce(call, settled, "error", "验证超时，请重试");
                            break;
                        case BIOMETRIC_ERROR_HW_UNAVAILABLE:
                            resolveBiometricOnce(call, settled, "error", "生物识别硬件暂不可用，请稍后重试");
                            break;
                        default:
                            resolveBiometricOnce(call, settled, "error", message.isEmpty() ? null : message);
                            break;
                    }
                }

                @Override
                public void onAuthenticationFailed() {
                    // 单次识别未匹配不结束验证，等待用户重试
                }
            });
        } catch (Exception err) {
            resolveBiometricOnce(call, settled, "unavailable", "无法调起指纹验证");
        }
    }

    /** API 26/27 兜底：调起系统锁屏凭据确认页 */
    private void showKeyguardConfirm(PluginCall call, String title, String subtitle) {
        try {
            KeyguardManager keyguard =
                    (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
            if (keyguard == null || !keyguard.isDeviceSecure()) {
                resolveBiometric(call, "unavailable", "设备未设置锁屏，无法进行指纹验证");
                return;
            }
            Intent intent = keyguard.createConfirmDeviceCredentialIntent(title, subtitle);
            if (intent == null) {
                resolveBiometric(call, "unavailable", null);
                return;
            }
            startActivityForResult(call, intent, "onKeyguardResult");
        } catch (Exception err) {
            resolveBiometric(call, "error", "无法调起系统验证");
        }
    }

    @ActivityCallback
    private void onKeyguardResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result != null && result.getResultCode() == Activity.RESULT_OK) {
            resolveBiometric(call, "ok", null);
        } else {
            resolveBiometric(call, "cancelled", null);
        }
    }

    private String safeText(String value, String fallback) {
        if (value == null) return fallback;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? fallback : trimmed;
    }

    private void resolveBiometricOnce(
            PluginCall call, AtomicBoolean settled, String status, String reason) {
        if (!settled.compareAndSet(false, true)) return;
        resolveBiometric(call, status, reason);
    }

    private void resolveBiometric(PluginCall call, String status, String reason) {
        JSObject ret = new JSObject();
        ret.put("status", status);
        if (reason != null && !reason.isEmpty()) {
            ret.put("reason", reason);
        }
        call.resolve(ret);
    }

    private void cancelBiometricSignal() {
        if (biometricSignal != null) {
            try {
                biometricSignal.cancel();
            } catch (Exception ignored) {
                // 忽略取消失败
            }
            biometricSignal = null;
        }
    }

    /* ------------------------------ 高精度手机定位（GNSS 优先） ------------------------------ */

    /** 高精度定位持续监听的事件名，JS 侧通过 addListener('preciseLocation') 订阅 */
    private static final String EVENT_PRECISE_LOCATION = "preciseLocation";

    /** 主线程 Handler：定位回调与超时都在主线程处理，避免并发修改状态 */
    private final Handler locationHandler = new Handler(Looper.getMainLooper());

    /** 持续定位监听句柄（同一时间只保留一个） */
    private LocationListenerCompat watchLocationListener;

    private LocationManager locationManager() {
        return (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
    }

    /** 是否已授予「精确位置」权限（ACCESS_FINE_LOCATION） */
    private boolean hasPreciseLocationPermission() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    /**
     * 高精度定位源：GNSS（GPS）为主，Android 12+ 叠加系统融合定位（GNSS + 网络），
     * 网络定位仅作室内兜底；各 provider 都请求高精度质量（PRIORITY_HIGH_ACCURACY）。
     */
    private List<String> preciseLocationProviders(LocationManager lm) {
        List<String> providers = new ArrayList<>();
        addLocationProvider(lm, providers, LocationManager.GPS_PROVIDER);
        if (Build.VERSION.SDK_INT >= 31) {
            addLocationProvider(lm, providers, LocationManager.FUSED_PROVIDER);
        }
        addLocationProvider(lm, providers, LocationManager.NETWORK_PROVIDER);
        return providers;
    }

    private void addLocationProvider(LocationManager lm, List<String> providers, String provider) {
        try {
            if (!LocationManagerCompat.hasProvider(lm, provider)) return;
            if (!lm.isProviderEnabled(provider)) return;
            if (!providers.contains(provider)) {
                providers.add(provider);
            }
        } catch (Exception ignored) {
            // 个别机型查询 provider 会抛异常，跳过即可
        }
    }

    private LocationRequestCompat buildPreciseRequest(long intervalMs) {
        long interval = Math.max(1000L, intervalMs);
        return new LocationRequestCompat.Builder(interval)
                .setQuality(LocationRequestCompat.QUALITY_HIGH_ACCURACY)
                .setMinUpdateIntervalMillis(interval)
                .build();
    }

    /**
     * 单次获取高精度手机定位：并行请求 GNSS / 系统融合定位，在 timeout 内等待第一个
     * 新鲜且精度达到 maxAccuracy 的结果；超时则返回期间收到的最优结果。
     * 返回 { ok, lat, lng, accuracy, provider, stale } 或 { ok: false, reason }。
     */
    @PluginMethod
    public void getPreciseLocation(PluginCall call) {
        Integer timeoutArg = call.getInt("timeout");
        Integer maxAccuracyArg = call.getInt("maxAccuracy");
        final long timeoutMs = timeoutArg != null && timeoutArg > 0 ? timeoutArg : 12000L;
        final float maxAccuracy = maxAccuracyArg != null && maxAccuracyArg > 0 ? maxAccuracyArg : 80f;

        final LocationManager lm = locationManager();
        if (lm == null) {
            resolveLocationFailure(call, "unavailable");
            return;
        }
        if (!hasPreciseLocationPermission()) {
            resolveLocationFailure(call, "fine_permission_required");
            return;
        }
        if (!LocationManagerCompat.isLocationEnabled(lm)) {
            resolveLocationFailure(call, "location_disabled");
            return;
        }
        final List<String> providers = preciseLocationProviders(lm);
        if (providers.isEmpty()) {
            resolveLocationFailure(call, "location_disabled");
            return;
        }

        final AtomicBoolean done = new AtomicBoolean(false);
        final Location[] best = {null};
        final Runnable[] complete = new Runnable[1];
        final LocationListenerCompat[] listenerRef = new LocationListenerCompat[1];

        listenerRef[0] = location -> {
            if (location == null || done.get()) return;
            if (best[0] == null || isBetterFix(location, best[0])) {
                best[0] = location;
            }
            boolean fresh = System.currentTimeMillis() - location.getTime() <= 30000L;
            boolean accurate = location.hasAccuracy() && location.getAccuracy() <= maxAccuracy;
            if (fresh && accurate) {
                complete[0].run();
            }
        };

        complete[0] = () -> {
            if (!done.compareAndSet(false, true)) return;
            locationHandler.removeCallbacks(complete[0]);
            try {
                LocationManagerCompat.removeUpdates(lm, listenerRef[0]);
            } catch (Exception ignored) {
                // 取消失败不影响已拿到的结果
            }
            Location loc = best[0];
            if (loc == null) {
                resolveLocationFailure(call, "timeout");
                return;
            }
            boolean stale = System.currentTimeMillis() - loc.getTime() > 60000L;
            resolveLocationSuccess(call, loc, stale);
        };

        int registered = 0;
        for (String provider : providers) {
            try {
                LocationManagerCompat.requestLocationUpdates(lm, provider, buildPreciseRequest(1000L), listenerRef[0], Looper.getMainLooper());
                registered++;
            } catch (Exception ignored) {
                // 单个 provider 不可用时继续等待其它 provider
            }
        }
        if (registered == 0) {
            resolveLocationFailure(call, "unavailable");
            return;
        }
        locationHandler.postDelayed(complete[0], timeoutMs);
    }

    /**
     * 开启高精度定位持续监听：每次新定位通过 preciseLocation 事件推送
     * { lat, lng, accuracy, provider, time }。需已获得「精确位置」权限。
     */
    @PluginMethod
    public void startPreciseLocationWatch(PluginCall call) {
        Integer intervalArg = call.getInt("interval");
        long intervalMs = intervalArg != null && intervalArg >= 1000 ? intervalArg : 3000L;

        final LocationManager lm = locationManager();
        if (lm == null) {
            resolveWatchFailure(call, "unavailable");
            return;
        }
        if (!hasPreciseLocationPermission()) {
            resolveWatchFailure(call, "fine_permission_required");
            return;
        }
        if (!LocationManagerCompat.isLocationEnabled(lm)) {
            resolveWatchFailure(call, "location_disabled");
            return;
        }
        final List<String> providers = preciseLocationProviders(lm);
        if (providers.isEmpty()) {
            resolveWatchFailure(call, "location_disabled");
            return;
        }

        stopPreciseWatchInternal(lm);

        final LocationListenerCompat listener = location -> {
            if (location == null) return;
            JSObject data = new JSObject();
            data.put("lat", location.getLatitude());
            data.put("lng", location.getLongitude());
            data.put("accuracy", location.hasAccuracy() ? (double) location.getAccuracy() : 0d);
            data.put("provider", location.getProvider() == null ? "" : location.getProvider());
            data.put("time", location.getTime());
            notifyListeners(EVENT_PRECISE_LOCATION, data);
        };
        watchLocationListener = listener;

        LocationRequestCompat request = buildPreciseRequest(intervalMs);
        int registered = 0;
        for (String provider : providers) {
            try {
                LocationManagerCompat.requestLocationUpdates(lm, provider, request, listener, Looper.getMainLooper());
                registered++;
            } catch (Exception ignored) {
                // 跳过不可用的 provider
            }
        }
        if (registered == 0) {
            watchLocationListener = null;
            resolveWatchFailure(call, "unavailable");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    /** 关闭高精度定位持续监听 */
    @PluginMethod
    public void stopPreciseLocationWatch(PluginCall call) {
        stopPreciseWatchInternal(locationManager());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private void stopPreciseWatchInternal(LocationManager lm) {
        LocationListenerCompat listener = watchLocationListener;
        watchLocationListener = null;
        if (listener == null || lm == null) return;
        try {
            LocationManagerCompat.removeUpdates(lm, listener);
        } catch (Exception ignored) {
            // 忽略重复移除
        }
    }

    /* ------------------------------ 罗盘 / 陀螺仪朝向 ------------------------------ */

    /** 手机朝向事件名，JS 侧通过 addListener('compassHeading') 订阅 */
    private static final String EVENT_COMPASS_HEADING = "compassHeading";

    /** 罗盘传感器监听句柄（同一时间只保留一个） */
    private SensorEventListener compassListener;

    /** 旋转矩阵 / 方向解算复用缓存，避免每次传感器回调都分配数组 */
    private final float[] compassRotation = new float[9];
    private final float[] compassRemapped = new float[9];
    private final float[] compassOrientation = new float[3];

    /**
     * 开启手机朝向监听：优先使用旋转矢量传感器（含陀螺仪融合，指向稳定），
     * 无旋转矢量时回退到方向传感器；每次变化通过 compassHeading 事件推送
     * { heading: 手机正前方与正北的夹角（顺时针 0~360）, accuracy }。
     */
    @PluginMethod
    public void startCompassWatch(PluginCall call) {
        SensorManager sm = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sm == null) {
            resolveCompassFailure(call, "unavailable");
            return;
        }
        Sensor sensor = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (sensor == null) {
            sensor = sm.getDefaultSensor(Sensor.TYPE_ORIENTATION);
        }
        if (sensor == null) {
            resolveCompassFailure(call, "unavailable");
            return;
        }

        stopCompassWatchInternal(sm);

        final SensorEventListener listener = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                float heading = computeCompassHeading(event);
                if (Float.isNaN(heading)) return;
                JSObject data = new JSObject();
                data.put("heading", heading);
                data.put("accuracy", (double) event.accuracy);
                notifyListeners(EVENT_COMPASS_HEADING, data);
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int accuracy) {
                // 精度变化无需额外处理
            }
        };
        compassListener = listener;
        boolean registered;
        try {
            registered = sm.registerListener(
                    listener, sensor, SensorManager.SENSOR_DELAY_UI,
                    new Handler(Looper.getMainLooper()));
        } catch (Exception ignored) {
            registered = false;
        }
        if (!registered) {
            compassListener = null;
            resolveCompassFailure(call, "unavailable");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    /** 关闭手机朝向监听 */
    @PluginMethod
    public void stopCompassWatch(PluginCall call) {
        SensorManager sm = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        stopCompassWatchInternal(sm);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private void stopCompassWatchInternal(SensorManager sm) {
        SensorEventListener listener = compassListener;
        compassListener = null;
        if (listener == null || sm == null) return;
        try {
            sm.unregisterListener(listener);
        } catch (Exception ignored) {
            // 忽略重复移除
        }
    }

    private float computeCompassHeading(SensorEvent event) {
        if (event == null || event.values == null) return Float.NaN;
        float azimuth;
        if (event.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR) {
            if (event.values.length < 3) return Float.NaN;
            if (event.values.length >= 5) {
                float[] vec4 = new float[] {
                        event.values[0], event.values[1], event.values[2], event.values[3]
                };
                SensorManager.getRotationMatrixFromVector(compassRotation, vec4);
            } else {
                SensorManager.getRotationMatrixFromVector(compassRotation, event.values);
            }
            int rotation = Surface.ROTATION_0;
            try {
                Activity activity = getActivity();
                if (activity != null) {
                    rotation = activity.getWindowManager().getDefaultDisplay().getRotation();
                }
            } catch (Exception ignored) {
                // 获取失败时按竖屏处理
            }
            switch (rotation) {
                case Surface.ROTATION_90:
                    SensorManager.remapCoordinateSystem(
                            compassRotation, SensorManager.AXIS_Y, SensorManager.AXIS_MINUS_X, compassRemapped);
                    break;
                case Surface.ROTATION_180:
                    SensorManager.remapCoordinateSystem(
                            compassRotation, SensorManager.AXIS_MINUS_X, SensorManager.AXIS_MINUS_Y, compassRemapped);
                    break;
                case Surface.ROTATION_270:
                    SensorManager.remapCoordinateSystem(
                            compassRotation, SensorManager.AXIS_MINUS_Y, SensorManager.AXIS_X, compassRemapped);
                    break;
                default:
                    System.arraycopy(compassRotation, 0, compassRemapped, 0, compassRotation.length);
                    break;
            }
            SensorManager.getOrientation(compassRemapped, compassOrientation);
            azimuth = (float) Math.toDegrees(compassOrientation[0]);
        } else {
            azimuth = event.values[0];
        }
        if (Float.isNaN(azimuth) || Float.isInfinite(azimuth)) return Float.NaN;
        return (azimuth + 360f) % 360f;
    }

    private void resolveCompassFailure(PluginCall call, String reason) {
        JSObject ret = new JSObject();
        ret.put("ok", false);
        ret.put("reason", reason);
        call.resolve(ret);
    }

    /** 比较两次定位：新鲜优先，其次精度更高（accuracy 更小），再其次时间更新 */
    private boolean isBetterFix(Location candidate, Location current) {
        long now = System.currentTimeMillis();
        boolean candidateFresh = now - candidate.getTime() <= 30000L;
        boolean currentFresh = now - current.getTime() <= 30000L;
        if (candidateFresh != currentFresh) return candidateFresh;
        if (candidate.hasAccuracy() && current.hasAccuracy()) {
            return candidate.getAccuracy() < current.getAccuracy();
        }
        return candidate.getTime() > current.getTime();
    }

    private void resolveLocationSuccess(PluginCall call, Location location, boolean stale) {
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("lat", location.getLatitude());
        ret.put("lng", location.getLongitude());
        ret.put("accuracy", location.hasAccuracy() ? (double) location.getAccuracy() : 0d);
        ret.put("provider", location.getProvider() == null ? "" : location.getProvider());
        ret.put("stale", stale);
        call.resolve(ret);
    }

    private void resolveLocationFailure(PluginCall call, String reason) {
        JSObject ret = new JSObject();
        ret.put("ok", false);
        ret.put("reason", reason);
        call.resolve(ret);
    }

    private void resolveWatchFailure(PluginCall call, String reason) {
        JSObject ret = new JSObject();
        ret.put("ok", false);
        ret.put("reason", reason);
        call.resolve(ret);
    }

    /** 跳转到本应用的系统设置页（引导用户把位置权限改为「精确位置」） */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Intent intent = new Intent(
                    android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getContext().getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
        } catch (Exception ignored) {
            ret.put("opened", false);
        }
        call.resolve(ret);
    }

    /**
     * 检查并按需申请系统通知权限（Android 13+ 为 POST_NOTIFICATIONS 运行时权限）。
     * 返回 { granted: 当前是否可以在通知栏展示通知 }。
     */
    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            resolveNotificationPermission(call);
            return;
        }
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            resolveNotificationPermission(call);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            resolveNotificationPermission(call);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        resolveNotificationPermission(call);
    }

    private void resolveNotificationPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", ControlNotifier.notificationsEnabled(getContext()));
        call.resolve(ret);
    }

    /**
     * 推送远程控车操作的系统通知：
     * vehicleName 为车辆显示名称；items 为 JSON 字符串数组（如 ["解锁车辆","打开后备箱"]）。
     * 原生侧会复用同一条通知，并在合并窗口内把多次操作聚合为一条多操作提醒。
     */
    @PluginMethod
    public void pushControlNotification(PluginCall call) {
        String vehicleName = safeText(call.getString("vehicleName"), "我的座驾");
        String itemsJson = call.getString("items", "[]");
        List<String> items = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(itemsJson == null ? "[]" : itemsJson);
            for (int i = 0; i < array.length(); i++) {
                String item = array.optString(i, "");
                if (item != null && !item.trim().isEmpty()) {
                    items.add(item.trim());
                }
            }
        } catch (Exception ignored) {
            // JSON 解析失败时按无操作处理
        }
        boolean shown = ControlNotifier.show(
                getContext().getApplicationContext(), vehicleName, items);
        JSObject ret = new JSObject();
        ret.put("shown", shown);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        cancelBiometricSignal();
        stopPreciseWatchInternal(locationManager());
        stopCompassWatchInternal((SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE));
        locationHandler.removeCallbacksAndMessages(null);
        super.handleOnDestroy();
    }

    private String joinAddress(Address addr) {
        StringBuilder sb = new StringBuilder();
        String[] parts = new String[] {
                addr.getCountryName(),
                addr.getAdminArea(),
                addr.getLocality(),
                addr.getSubLocality(),
                addr.getThoroughfare(),
                addr.getSubThoroughfare(),
                addr.getFeatureName(),
        };
        for (String part : parts) {
            if (part == null) continue;
            String text = part.trim();
            if (text.isEmpty() || sb.indexOf(text) >= 0) continue;
            sb.append(text);
        }
        return sb.toString();
    }
}
