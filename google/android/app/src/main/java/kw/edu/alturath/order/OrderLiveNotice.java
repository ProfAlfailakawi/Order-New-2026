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
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * The ongoing notification for the order on its way. Android has no Live Activity and this app has no Firebase Cloud
 * Messaging, so the reading is fetched when the app is opened or left and then about every 15 minutes by JobScheduler
 * (free; the system may delay it in Doze). It carries no amount, name, address or dish.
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
        clear(context);
        p.edit().clear().putString("phone", phone).apply();
    }

    static void hide(Context context, String orderId) {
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
            JSONObject answer = post(body);
            if (answer == null || !phone.equals(p.getString("phone", ""))) return;
            JSONObject focus = answer.optJSONObject("focus");
            JSONObject ended = answer.optJSONObject("ended");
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

    private static OrderLiveLogic.Card card(JSONObject json) {
        JSONObject s = json.optJSONObject("state");
        if (s == null) s = new JSONObject();
        return new OrderLiveLogic.Card(json.optString("orderId"), json.optString("ref"), s.optString("headline"),
            s.optString("stage"), s.optString("next"), s.optInt("done"), s.optInt("total"), s.optInt("others"),
            s.optInt("sharesPaid"), s.optInt("sharesTotal"), s.optBoolean("english"));
    }

    private static JSONObject post(JSONObject body) throws Exception {
        URL url = new URL("https://" + MainActivity.APP_LINK_HOST + "/api/order-live-activity/state");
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
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
            .setContentTitle(card.english ? "Order update" : "تحديث الطلب")
            .setContentText(card.english ? "You have an update" : "لديك تحديث")
            .build();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, alert ? ALERTS : CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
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
            // Android 16 Live Updates where the system grants it; an ordinary ongoing notification elsewhere.
            builder.setProgress(100, OrderLiveLogic.progress(card), false)
                .setRequestPromotedOngoing(true)
                .setTimeoutAfter(30 * 60 * 1000L);
        }
        try {
            manager.notify(ID, builder.build());
        } catch (SecurityException refused) {
            Log.w(TAG, "notification refused: " + refused);
        }
    }
}
