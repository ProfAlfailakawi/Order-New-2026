package kw.edu.alturath.order;

import android.Manifest;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.app.PendingIntent;
import android.app.Notification;
import android.util.Log;
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import kw.edu.glancekit.GlanceKit;
import org.json.JSONObject;

/**
 * The ongoing notification for the order on its way. Android uses data-only FCM for server start/update/end while closed,
 * and retains the free periodic JobScheduler read as recovery. It carries no amount, name, address or dish.
 */
final class OrderLiveNotice {

    private static final String TAG = "OrderLive";
    private static final String PREFS = "order.live";
    private static final String CHANNEL = "order_live";
    private static final String ALERTS = "order_live_alerts";
    private static final int ID = 4201;
    private static final int JOB_ID = 4202;

    private OrderLiveNotice() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean hasPhone(Context context) { return !prefs(context).getString("phone", "").isEmpty(); }

    /** The number the page is signed in with ("" when signed out): another person's card goes at once. */
    static void setPhone(Context context, String phone) {
        SharedPreferences p = prefs(context);
        if (phone.equals(p.getString("phone", ""))) return;
        String oldToken = p.getString("fcmToken", "");
        String oldDeviceId = p.getString("deviceId", "");
        String oldRegistrationId = p.getString("registrationId", "");
        if (!oldToken.isEmpty() && !oldDeviceId.isEmpty()) {
            new Thread(() -> removeFcmToken(context.getApplicationContext(), oldDeviceId, oldToken, oldRegistrationId)).start();
        }
        clear(context);
        GlanceKit.signOut(context); // Signed out or another number: the widgets' key and reading go too.
        SharedPreferences.Editor edit = p.edit().clear().putString("phone", phone);
        if (!phone.isEmpty()) {
            // A new device record per account session prevents a delayed registration for a previous session
            // from overwriting the current account's server token record.
            edit.putString("registrationId", UUID.randomUUID().toString().replace("-", ""))
                .putString("deviceId", UUID.randomUUID().toString().replace("-", ""));
        }
        edit.apply();
    }

    static void hide(Context context, String orderId) {
        SharedPreferences p = prefs(context);
        String fcmToken = p.getString("fcmToken", ""), deviceId = p.getString("deviceId", "");
        if (!orderId.isEmpty() && !fcmToken.isEmpty() && !deviceId.isEmpty()) {
            new Thread(() -> hideFcmOrder(context.getApplicationContext(), deviceId, fcmToken, orderId)).start();
        }
        prefs(context).edit().putString("hidden", orderId).remove("follow").remove("stage").apply();
        clear(context);
    }

    private static void clear(Context context) {
        NotificationManagerCompat.from(context).cancel(ID);
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs != null) jobs.cancel(JOB_ID);
    }

    private static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null || jobs.getPendingJob(JOB_ID) != null) return;
        jobs.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, OrderLiveJobService.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(15 * 60 * 1000L)
            .build());
    }

    /** Blocking: call off the main thread. */
    static synchronized void refresh(Context context) {
        SharedPreferences p = prefs(context);
        String phone = p.getString("phone", "");
        if (phone.isEmpty()) return;
        String follow = p.getString("follow", "");
        boolean english = !java.util.Locale.getDefault().getLanguage().equals("ar");
        try {
            JSONObject body = new JSONObject().put("phone", phone).put("follow", follow).put("language", english ? "en" : "ar");
            // Taken before asking: signing out while the answer is on its way cancels the widgets' enrolment.
            int widgetTicket = GlanceKit.ticket(context);
            JSONObject answer = post(body);
            if (answer == null || !phone.equals(p.getString("phone", ""))) return;
            JSONObject focus = answer.optJSONObject("focus");
            JSONObject ended = answer.optJSONObject("ended");
            String registerOrder = focus != null ? focus.optString("orderId", "") : ended != null ? ended.optString("orderId", "") : follow;
            if (!registerOrder.isEmpty()) {
                registerFcmToken(context, phone, registerOrder, english, null);
                enrollWidgets(context, widgetTicket, phone, registerOrder, english);
            }
            if (focus != null && OrderLiveLogic.shows(card(focus).stage) && !OrderLiveLogic.hidden(focus.optString("orderId"), p.getString("hidden", ""))) {
                OrderLiveLogic.Card card = card(focus);
                show(context, card, OrderLiveLogic.alerts(card.orderId.equals(follow) ? p.getString("stage", "") : "", card.stage));
                p.edit().putString("follow", card.orderId).putString("stage", card.stage).apply();
                schedule(context);
                return;
            }
            // Nothing on its way: say how the followed order ended (arrived), else take the card away.
            if (ended != null && card(ended).delivered()) {
                show(context, card(ended), OrderLiveLogic.alerts(p.getString("stage", ""), "delivered"));
            } else if (!follow.isEmpty()) {
                // Only a card still being followed is taken away; a delivered one lingers until its own timeout.
                NotificationManagerCompat.from(context).cancel(ID);
            }
            p.edit().remove("follow").remove("stage").apply();
            JobScheduler jobs = context.getSystemService(JobScheduler.class);
            if (jobs != null) jobs.cancel(JOB_ID);
        } catch (Exception error) {
            // Offline or a bad answer: keep what is shown; the next run reads again.
            Log.w(TAG, "refresh failed: " + error);
        }
    }

    /** The widgets' key is given on the card's own proof: the phone and one of its orders. */
    private static void enrollWidgets(Context context, int ticket, String phone, String orderId, boolean english) {
        java.util.Map<String, String> proof = new java.util.HashMap<>();
        proof.put("phone", phone);
        proof.put("orderId", orderId);
        proof.put("language", english ? "en" : "ar");
        GlanceKit.enroll(context, ticket, phone, proof, java.util.Collections.emptyMap());
    }

    private static OrderLiveLogic.Card card(JSONObject json) {
        JSONObject s = json.optJSONObject("state");
        if (s == null) s = new JSONObject();
        return new OrderLiveLogic.Card(json.optString("orderId"), json.optString("ref"), s.optString("headline"),
            s.optString("stage"), s.optString("next"), s.optInt("done"), s.optInt("total"), s.optInt("others"),
            s.optInt("sharesPaid"), s.optInt("sharesTotal"), s.optBoolean("english"));
    }

    private static JSONObject post(JSONObject body) throws Exception {
        return post("state", body);
    }

    private static JSONObject post(String endpoint, JSONObject body) throws Exception {
        URL url = new URL("https://" + MainActivity.APP_LINK_HOST + "/api/order-live-activity/" + endpoint);
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(15000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (connection.getResponseCode() != 200) return null;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) > 0; ) bytes.write(buffer, 0, n);
            }
            return new JSONObject(bytes.toString("UTF-8"));
        } finally {
            connection.disconnect();
        }
    }

    private static boolean notificationsAllowed(Context context) {
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
            && (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
    }

    private static void registerFcmToken(Context context, String phone, String orderId, boolean english, String refreshedToken) {
        if (!notificationsAllowed(context) || phone == null || phone.isEmpty() || orderId == null || orderId.isEmpty()) return;
        if (refreshedToken != null) {
            sendFcmRegistration(context, phone, orderId, english, refreshedToken);
            return;
        }
        try {
            FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> sendFcmRegistration(context, phone, orderId, english, token));
        } catch (RuntimeException error) {
            Log.w(TAG, "FCM token unavailable");
        }
    }

    private static void sendFcmRegistration(Context context, String phone, String orderId, boolean english, String token) {
        if (token == null || token.length() < 80 || token.length() > 4096 || !token.matches("[A-Za-z0-9_:-]+")) return;
        SharedPreferences p = prefs(context);
        if (!phone.equals(p.getString("phone", ""))) return;
        String previous = p.getString("fcmToken", "");
        long registeredAt = p.getLong("fcmRegisteredAt", 0);
        if (token.equals(previous) && System.currentTimeMillis() - registeredAt < 7L * 24 * 60 * 60 * 1000) return;
        String registrationId = p.getString("registrationId", "");
        if (!registrationId.matches("[a-f0-9]{32}")) return;
        String deviceId = p.getString("deviceId", "");
        if (deviceId.isEmpty()) {
            deviceId = UUID.randomUUID().toString().replace("-", "");
            p.edit().putString("deviceId", deviceId).apply();
        }
        final String stableDeviceId = deviceId;
        new Thread(() -> {
            try {
                JSONObject body = new JSONObject().put("phone", phone).put("orderId", orderId).put("fcmToken", token)
                    .put("deviceId", stableDeviceId).put("registrationId", registrationId)
                    .put("language", english ? "en" : "ar").put("os", Build.VERSION.SDK_INT).put("platform", "android");
                JSONObject response = post("start-token", body);
                SharedPreferences current = prefs(context);
                if (response != null && response.optBoolean("ok")
                        && phone.equals(current.getString("phone", ""))
                        && registrationId.equals(current.getString("registrationId", ""))
                        && stableDeviceId.equals(current.getString("deviceId", ""))) {
                    current.edit().putString("fcmToken", token).putLong("fcmRegisteredAt", System.currentTimeMillis()).apply();
                }
            } catch (Exception error) {
                Log.w(TAG, "FCM registration failed: " + error.getMessage());
            }
        }).start();
    }

    private static void removeFcmToken(Context context, String deviceId, String token, String registrationId) {
        try { post("start-token/remove", new JSONObject().put("deviceId", deviceId).put("fcmToken", token).put("registrationId", registrationId)); }
        catch (Exception error) { Log.w(TAG, "FCM removal deferred: " + error.getMessage()); }
    }

    private static void hideFcmOrder(Context context, String deviceId, String token, String orderId) {
        try { post("start-token/hide", new JSONObject().put("deviceId", deviceId).put("fcmToken", token).put("orderId", orderId)); }
        catch (Exception error) { Log.w(TAG, "FCM hide sync deferred: " + error.getMessage()); }
    }

    static void onFcmToken(Context context, String token) {
        SharedPreferences p = prefs(context);
        String phone = p.getString("phone", ""), orderId = p.getString("follow", "");
        boolean english = !java.util.Locale.getDefault().getLanguage().equals("ar");
        if (!phone.isEmpty() && !orderId.isEmpty()) registerFcmToken(context, phone, orderId, english, token);
    }

    /** Applies a server event without waking the WebView or fetching order/customer data. */
    static void applyRemote(Context context, OrderLiveFcmState state) {
        if (state == null) return;
        SharedPreferences p = prefs(context);
        if (p.getString("phone", "").isEmpty() || p.getString("fcmToken", "").isEmpty()
                || !state.deviceKey.equals(p.getString("registrationId", ""))) return;
        String current = p.getString("follow", "");
        if ("end".equals(state.action)) {
            if (!state.key.equals(current)) return;
            if ("delivered".equals(state.stage)) {
                OrderLiveLogic.Card card = new OrderLiveLogic.Card(state.key, "", "", state.stage, "", state.done, state.total,
                    state.others, state.sharesPaid, state.sharesTotal, state.english);
                show(context, card, OrderLiveLogic.alerts(p.getString("stage", ""), state.stage));
            } else {
                NotificationManagerCompat.from(context).cancel(ID);
            }
            p.edit().remove("follow").remove("stage").apply();
            JobScheduler jobs = context.getSystemService(JobScheduler.class);
            if (jobs != null) jobs.cancel(JOB_ID);
            return;
        }
        if ("update".equals(state.action) && !state.key.equals(current)) return;
        if (OrderLiveLogic.hidden(state.key, p.getString("hidden", "")) || !OrderLiveLogic.shows(state.stage)) return;
        OrderLiveLogic.Card card = new OrderLiveLogic.Card(state.key, "", "", state.stage, "", state.done, state.total,
            state.others, state.sharesPaid, state.sharesTotal, state.english);
        String previous = state.key.equals(current) ? p.getString("stage", "") : "";
        show(context, card, OrderLiveLogic.alerts(previous, state.stage));
        p.edit().putString("follow", state.key).putString("stage", state.stage).apply();
        schedule(context);
    }

    private static void show(Context context, OrderLiveLogic.Card card, boolean alert) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        manager.createNotificationChannel(new NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
            .setName(card.english ? "Order progress" : "متابعة الطلب").build());
        manager.createNotificationChannel(new NotificationChannelCompat.Builder(ALERTS, NotificationManagerCompat.IMPORTANCE_DEFAULT)
            .setName(card.english ? "Order left and arrived" : "خروج الطلب ووصوله").build());

        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + MainActivity.APP_LINK_HOST + "/track?order_id=" + Uri.encode(card.orderId)),
            context, MainActivity.class);
        Intent hide = new Intent(context, OrderLiveHideReceiver.class).putExtra(OrderLiveHideReceiver.ORDER_ID, card.orderId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        String line = OrderLiveLogic.line(card);
        Notification notificationForLockScreen = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_order_live)
            .setContentTitle(card.english ? "Order update" : "تحديث الطلب")
            .setContentText(card.english ? "You have an update" : "لديك تحديث")
            .build();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, alert ? ALERTS : CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_order_live)
            .setContentTitle(OrderLiveLogic.title(card))
            .setContentText(line)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, flags))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(notificationForLockScreen)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setOnlyAlertOnce(!alert)
            .setShowWhen(true)
            .setOngoing(!card.delivered())
            .addAction(0, card.english ? "Hide" : "إخفاء", PendingIntent.getBroadcast(context, 1, hide, flags));
        if (card.delivered()) {
            builder.setAutoCancel(true).setTimeoutAfter(15 * 60 * 1000L);
        } else {
            builder.setTimeoutAfter(30 * 60 * 1000L);
            // Android 16 Live Updates where the system grants it; an ordinary ongoing notification elsewhere.
            if (Build.VERSION.SDK_INT >= 36 && NotificationManagerCompat.from(context).canPostPromotedNotifications()) {
                NotificationCompat.ProgressStyle style = new NotificationCompat.ProgressStyle()
                    .addProgressSegment(new NotificationCompat.ProgressStyle.Segment(100))
                    .setProgress(OrderLiveLogic.progress(card));
                builder.setStyle(style).setRequestPromotedOngoing(true)
                    .setShortCriticalText(card.english ? "Order" : "طلبك");
            } else {
                builder.setProgress(100, OrderLiveLogic.progress(card), false);
            }
        }
        try {
            manager.notify(ID, builder.build());
        } catch (SecurityException refused) {
            Log.w(TAG, "notification refused: " + refused);
        }
    }
}
