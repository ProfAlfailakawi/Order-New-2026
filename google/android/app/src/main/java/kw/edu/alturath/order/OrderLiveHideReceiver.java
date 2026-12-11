package kw.edu.alturath.order;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** «إخفاء» on the notification: this order's card only. Nothing about the order changes. */
public class OrderLiveHideReceiver extends BroadcastReceiver {

    static final String ORDER_ID = "orderId";

    @Override
    public void onReceive(Context context, Intent intent) {
        String orderId = intent.getStringExtra(ORDER_ID);
        if (orderId != null) OrderLiveNotice.hide(context, orderId);
    }
}
