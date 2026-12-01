package com.callupapp.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Foreground location share. Runs only while the session says this worker is clocked on,
 * and each fix re-reads the timesheet. A closed shift stops the service.
 * The auth token stays in memory. The service is not sticky, so a killed process does not resume tracking.
 * Nothing here stores a trail of positions.
 */
public class LocationShareService extends Service {
    static final String ACTION_START = "com.callupapp.app.location.START";
    static final String ACTION_STOP = "com.callupapp.app.location.STOP";
    static final String NOTIFICATION_TEXT = "CallUp is sharing your location while you're clocked on";
    static final long INTERVAL_MS = 60000L;
    static final float MIN_METRES = 50f;
    private static final int NOTIFICATION_ID = 7041;
    private static final String CHANNEL_ID = "callup-location";

    static final class Session {
        String uid = "";
        String name = "";
        String companyId = "";
        String weekStart = "";
        String entryId = "";
        String idToken = "";
        String refreshToken = "";
        String apiKey = "";
        String projectId = "heartwood-9f37f";
    }

    interface StopListener {
        void onStopped(String reason);
    }

    private static volatile Session session;
    private static volatile StopListener stopListener;

    private HandlerThread thread;
    private Handler handler;
    private LocationCallback callback;
    private long lastSentAt;
    private Location lastSent;
    private boolean uploads;
    private boolean stopped;

    static void hold(Session next) {
        session = next;
    }

    static void setStopListener(StopListener listener) {
        stopListener = listener;
    }

    static void updateToken(String idToken, String refreshToken) {
        Session current = session;
        if (current == null) return;
        if (idToken != null && !idToken.isEmpty()) current.idToken = idToken;
        if (refreshToken != null && !refreshToken.isEmpty()) current.refreshToken = refreshToken;
    }

    static void clear() {
        session = null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        thread = new HandlerThread("callup-location");
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : "";
        if (ACTION_STOP.equals(action) || session == null || session.idToken.isEmpty()) {
            finish("stopped");
            return START_NOT_STICKY;
        }
        promote();
        listen();
        return START_NOT_STICKY;
    }

    private void promote() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Location sharing", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription(NOTIFICATION_TEXT);
            channel.setSound(null, null);
            manager.createNotificationChannel(channel);
        }
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("CallUp")
            .setContentText(NOTIFICATION_TEXT)
            .setSmallIcon(R.drawable.ic_stat_callup)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void listen() {
        if (callback != null) return;
        LocationRequest request = new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, INTERVAL_MS)
            .setMinUpdateIntervalMillis(INTERVAL_MS)
            .setMinUpdateDistanceMeters(0)
            .setWaitForAccurateLocation(false)
            .build();
        callback = new LocationCallback() {
            @Override
            public void onLocationResult(LocationResult result) {
                Location location = result != null ? result.getLastLocation() : null;
                if (location != null) handler.post(() -> onFix(location));
            }
        };
        try {
            LocationServices.getFusedLocationProviderClient(this).requestLocationUpdates(request, callback, thread.getLooper());
        } catch (SecurityException ex) {
            finish("permission");
        }
    }

    private void onFix(Location location) {
        Session current = session;
        if (current == null) {
            finish("stopped");
            return;
        }
        if (!freshEnough(location)) return;
        if (uploads) return;
        uploads = true;
        try {
            String open = shiftState(current);
            if ("auth".equals(open)) {
                finish("auth");
                return;
            }
            if ("closed".equals(open)) {
                clockOff(current);
                finish("shift-closed");
                return;
            }
            if (!"open".equals(open)) return;
            if (writePosition(current, location)) {
                lastSentAt = System.currentTimeMillis();
                lastSent = location;
            }
        } finally {
            uploads = false;
        }
    }

    /** Once a minute, including when the worker has not moved, so last-seen stays current. */
    private boolean freshEnough(Location location) {
        if (lastSent == null || lastSentAt == 0) return true;
        long elapsed = System.currentTimeMillis() - lastSentAt;
        if (elapsed >= INTERVAL_MS) return true;
        return lastSent.distanceTo(location) > MIN_METRES && elapsed >= 15000L;
    }

    /** "open" while the clock entry is open or on a break. "closed" when that shift has ended. "skip" when the read failed. */
    private String shiftState(Session current) {
        String url = "https://firestore.googleapis.com/v1/projects/" + current.projectId
            + "/databases/(default)/documents/timesheets/" + current.uid + "_" + current.weekStart;
        HttpResult result = request(current, "GET", url, null);
        if (result.code == 401) {
            if (!refresh(current)) return "auth";
            result = request(current, "GET", url, null);
        }
        if (result.code == 404) return "closed";
        if (result.code < 200 || result.code >= 300 || result.body == null) return "skip";
        try {
            JSONObject fields = new JSONObject(result.body).optJSONObject("fields");
            if (fields == null) return "closed";
            JSONObject entries = mapFields(fields.optJSONObject("entries"));
            JSONObject entry = entries != null ? mapFields(entries.optJSONObject(current.entryId)) : null;
            if (entry == null) return "closed";
            String source = stringField(entry, "source");
            String status = stringField(entry, "status");
            if (!"clock".equals(source)) return "closed";
            if ("open".equals(status) || "break".equals(status)) return "open";
            return "closed";
        } catch (Exception ex) {
            return "skip";
        }
    }

    private boolean writePosition(Session current, Location location) {
        double lat = location.getLatitude();
        double lng = location.getLongitude();
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
        double accuracy = location.hasAccuracy() ? location.getAccuracy() : 0;
        if (accuracy < 0 || accuracy > 100000) accuracy = 0;
        try {
            JSONObject fields = new JSONObject();
            fields.put("uid", new JSONObject().put("stringValue", current.uid));
            fields.put("name", new JSONObject().put("stringValue", current.name));
            fields.put("companyId", new JSONObject().put("stringValue", current.companyId));
            fields.put("clockedOn", new JSONObject().put("booleanValue", true));
            fields.put("sharing", new JSONObject().put("stringValue", "gps"));
            fields.put("lat", new JSONObject().put("doubleValue", lat));
            fields.put("lng", new JSONObject().put("doubleValue", lng));
            fields.put("accuracy", new JSONObject().put("doubleValue", accuracy));
            fields.put("weekStart", new JSONObject().put("stringValue", current.weekStart));
            fields.put("entryId", new JSONObject().put("stringValue", current.entryId));
            JSONObject update = new JSONObject();
            update.put("name", docName(current));
            update.put("fields", fields);
            JSONObject transform = new JSONObject();
            transform.put("fieldPath", "updatedAt");
            transform.put("setToServerValue", "REQUEST_TIME");
            JSONObject write = new JSONObject();
            write.put("update", update);
            write.put("updateTransforms", new org.json.JSONArray().put(transform));
            JSONObject body = new JSONObject().put("writes", new org.json.JSONArray().put(write));
            return commit(current, body);
        } catch (Exception ex) {
            return false;
        }
    }

    private void clockOff(Session current) {
        try {
            JSONObject update = new JSONObject();
            update.put("name", docName(current));
            update.put("fields", new JSONObject().put("clockedOn", new JSONObject().put("booleanValue", false)));
            JSONObject mask = new JSONObject().put("fieldPaths", new org.json.JSONArray().put("clockedOn").put("clockedOffAt"));
            JSONObject transform = new JSONObject();
            transform.put("fieldPath", "clockedOffAt");
            transform.put("setToServerValue", "REQUEST_TIME");
            JSONObject write = new JSONObject();
            write.put("update", update);
            write.put("updateMask", mask);
            write.put("updateTransforms", new org.json.JSONArray().put(transform));
            commit(current, new JSONObject().put("writes", new org.json.JSONArray().put(write)));
        } catch (Exception ignored) {
            // A failed clock-off still stops the service. The web app retries when it is open.
        }
    }

    private boolean commit(Session current, JSONObject body) {
        String url = "https://firestore.googleapis.com/v1/projects/" + current.projectId + "/databases/(default)/documents:commit";
        HttpResult result = request(current, "POST", url, body.toString());
        if (result.code == 401 && refresh(current)) result = request(current, "POST", url, body.toString());
        return result.code >= 200 && result.code < 300;
    }

    private String docName(Session current) {
        String path = "heartwood".equals(current.companyId)
            ? "liveLocations/" + current.uid
            : "companies/" + current.companyId + "/liveLocations/" + current.uid;
        return "projects/" + current.projectId + "/databases/(default)/documents/" + path;
    }

    private boolean refresh(Session current) {
        if (current.refreshToken.isEmpty() || current.apiKey.isEmpty()) return false;
        HttpURLConnection conn = null;
        try {
            String form = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(current.refreshToken, "UTF-8");
            conn = (HttpURLConnection) new URL("https://securetoken.googleapis.com/v1/token?key=" + URLEncoder.encode(current.apiKey, "UTF-8")).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            conn.setDoOutput(true);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(form.getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            String body = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
            if (code < 200 || code >= 300) return false;
            JSONObject json = new JSONObject(body);
            String next = json.optString("id_token", "");
            if (next.isEmpty()) return false;
            current.idToken = next;
            String rotated = json.optString("refresh_token", "");
            if (!rotated.isEmpty()) current.refreshToken = rotated;
            return true;
        } catch (Exception ex) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private HttpResult request(Session current, String method, String url, @Nullable String json) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setRequestMethod(method);
            conn.setRequestProperty("Authorization", "Bearer " + current.idToken);
            if (json != null) {
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(json.getBytes(StandardCharsets.UTF_8));
                }
            }
            int code = conn.getResponseCode();
            String body = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
            return new HttpResult(code, body);
        } catch (Exception ex) {
            return new HttpResult(0, null);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readStream(InputStream stream) throws Exception {
        if (stream == null) return "";
        StringBuilder builder = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) builder.append(line);
        }
        return builder.toString();
    }

    private static JSONObject mapFields(JSONObject value) {
        if (value == null) return null;
        JSONObject map = value.optJSONObject("mapValue");
        return map != null ? map.optJSONObject("fields") : null;
    }

    private static String stringField(JSONObject fields, String key) {
        JSONObject value = fields.optJSONObject(key);
        return value != null ? value.optString("stringValue", "") : "";
    }

    private void finish(String reason) {
        if (stopped) return;
        stopped = true;
        session = null;
        if (callback != null) {
            try {
                LocationServices.getFusedLocationProviderClient(this).removeLocationUpdates(callback);
            } catch (Exception ignored) { /* already stopped */ }
            callback = null;
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        StopListener listener = stopListener;
        if (listener != null) new Handler(Looper.getMainLooper()).post(() -> listener.onStopped(reason));
    }

    @Override
    public void onDestroy() {
        if (thread != null) thread.quitSafely();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static final class HttpResult {
        final int code;
        final String body;
        HttpResult(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }
}
