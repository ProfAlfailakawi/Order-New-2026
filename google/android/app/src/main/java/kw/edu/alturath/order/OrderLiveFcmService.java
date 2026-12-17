package kw.edu.alturath.order;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import kw.edu.glancekit.GlanceKit;

/** Data-only Live FCM handler; it never starts a WebView or fetches an order. */
public final class OrderLiveFcmService extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage message) {
        // A widget nudge carries no order data: it only says «ask again».
        if (GlanceKit.onMessage(getApplicationContext(), message.getData())) return;
        long nowMs = System.currentTimeMillis();
        OrderLiveFcmState state = OrderLiveFcmState.parse(message.getData(), nowMs, message.getSentTime());
        if (state != null) OrderLiveNotice.applyRemote(getApplicationContext(), state);
    }

    @Override public void onNewToken(String token) {
        OrderLiveNotice.onFcmToken(getApplicationContext(), token);
        GlanceKit.onNewToken(getApplicationContext());
    }
}
