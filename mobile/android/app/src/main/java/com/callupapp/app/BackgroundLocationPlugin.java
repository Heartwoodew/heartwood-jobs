package com.callupapp.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Bridge from the hosted CallUp page to the foreground location service.
 * Tokens are copied into the service memory and are not written to disk or logs.
 */
@CapacitorPlugin(
    name = "BackgroundLocation",
    permissions = {
        @Permission(strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }, alias = "location"),
        @Permission(strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }, alias = "background"),
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
    }
)
public class BackgroundLocationPlugin extends Plugin {
    private void watchStops() {
        LocationShareService.setStopListener(reason -> {
            JSObject data = new JSObject();
            data.put("reason", reason == null ? "stopped" : reason);
            notifyListeners("stopped", data);
        });
    }

    @PluginMethod
    public void permissions(PluginCall call) {
        call.resolve(permissionObject());
    }

    @PluginMethod
    public void requestWhileInUse(PluginCall call) {
        if (fine()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("location", call, "whileInUseCallback");
    }

    @PermissionCallback
    private void whileInUseCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", fine());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestBackground(PluginCall call) {
        if (!fine()) {
            call.reject("while-in-use-required");
            return;
        }
        if (Build.VERSION.SDK_INT < 29 || background()) {
            JSObject ret = new JSObject();
            ret.put("granted", fine());
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("background", call, "backgroundCallback");
    }

    @PermissionCallback
    private void backgroundCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", background() || (Build.VERSION.SDK_INT < 29 && fine()));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || notifications()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", notifications() || Build.VERSION.SDK_INT < 33);
        call.resolve(ret);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!(background() || (Build.VERSION.SDK_INT < 29 && fine()))) {
            call.reject("background-denied");
            return;
        }
        LocationShareService.Session session = new LocationShareService.Session();
        session.uid = call.getString("uid", "");
        session.name = call.getString("name", "Staff");
        session.companyId = call.getString("companyId", "");
        session.weekStart = call.getString("weekStart", "");
        session.entryId = call.getString("entryId", "");
        session.idToken = call.getString("idToken", "");
        session.refreshToken = call.getString("refreshToken", "");
        session.apiKey = call.getString("apiKey", "");
        session.projectId = call.getString("projectId", "heartwood-9f37f");
        if (session.uid.isEmpty() || session.companyId.isEmpty() || session.entryId.isEmpty() || session.weekStart.isEmpty() || session.idToken.isEmpty()) {
            call.reject("missing-session");
            return;
        }
        if (session.name.length() > 80) session.name = session.name.substring(0, 80);
        watchStops();
        LocationShareService.hold(session);
        Intent intent = new Intent(getContext(), LocationShareService.class);
        intent.setAction(LocationShareService.ACTION_START);
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        LocationShareService.clear();
        Intent intent = new Intent(getContext(), LocationShareService.class);
        intent.setAction(LocationShareService.ACTION_STOP);
        try {
            getContext().startService(intent);
        } catch (Exception ignored) {
            // The service was not running. There is nothing left to stop.
        }
        call.resolve();
    }

    @PluginMethod
    public void updateToken(PluginCall call) {
        LocationShareService.updateToken(call.getString("idToken", ""), call.getString("refreshToken", ""));
        call.resolve();
    }

    private JSObject permissionObject() {
        JSObject ret = new JSObject();
        ret.put("fine", fine());
        ret.put("background", background() || (Build.VERSION.SDK_INT < 29 && fine()));
        ret.put("notifications", notifications() || Build.VERSION.SDK_INT < 33);
        return ret;
    }

    private boolean fine() {
        return granted(Manifest.permission.ACCESS_FINE_LOCATION);
    }

    private boolean background() {
        if (Build.VERSION.SDK_INT < 29) return fine();
        return granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION);
    }

    private boolean notifications() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return granted(Manifest.permission.POST_NOTIFICATIONS);
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }
}
