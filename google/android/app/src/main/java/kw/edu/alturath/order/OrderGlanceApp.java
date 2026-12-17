package kw.edu.alturath.order;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Locale;
import kw.edu.glancekit.GlanceApp;
import kw.edu.glancekit.GlanceLimits;
import kw.edu.glancekit.GlanceState;
import kw.edu.glancekit.GlanceWidgetProvider;
import org.json.JSONObject;

/** This app's half of GlanceKit: where the reading comes from and what the two widgets look like. A tap only opens the app. */
public final class OrderGlanceApp implements GlanceApp {
    private static final int[] BAND = {R.id.gw_band0, R.id.gw_band1, R.id.gw_band2, R.id.gw_band3, R.id.gw_band4, R.id.gw_band5, R.id.gw_band6};
    private static final int[] LINE = {R.id.gw_line0, R.id.gw_line1, R.id.gw_line2};
    private static final int[] ICON = {R.id.gw_icon0, R.id.gw_icon1, R.id.gw_icon2};
    private static final int[] ROW = {R.id.gw_row0, R.id.gw_row1, R.id.gw_row2};
    private static final int[] DIM = {R.id.gw_dim0, R.id.gw_dim1, R.id.gw_dim2};
    private static final int[] REF = {R.id.gw_ref0, R.id.gw_ref1, R.id.gw_ref2};
    private static final int WIDE_DP = 220;
    private static final int SHORT_DP = 140;
    private static final int TALL_DP = 180;

    @Override public String baseUrl() { return "https://" + MainActivity.APP_LINK_HOST; }
    @Override public String apiPath() { return "/api/widget"; }
    @Override public GlanceLimits limits() { return new GlanceLimits(45, 180); }
    @Override public boolean isActive(JSONObject reading) { return reading.optInt("active") > 0; }
    @Override public long[] moments(JSONObject reading, long now) { return OrderGlance.moments(OrderGlance.parse(reading), now); }

    @Override
    @SuppressWarnings("unchecked")
    public Class<? extends GlanceWidgetProvider>[] providers() {
        return new Class[] {OrderStatusWidget.class, OrderRecentWidget.class};
    }

    @Override
    public RemoteViews render(Context context, Class<? extends GlanceWidgetProvider> provider, int widthDp, int heightDp, GlanceState state) {
        boolean recent = provider == OrderRecentWidget.class;
        long now = System.currentTimeMillis();
        OrderGlance glance = OrderGlance.parse(state.reading);
        boolean english = glance != null ? glance.english : !"ar".equals(Locale.getDefault().getLanguage());
        if (state.locked || glance == null) return calm(context, recent, english, state, now);
        boolean old = state.kind == GlanceState.Kind.OLD;
        return recent ? recent(context, glance, widthDp, old, state.checkedAt, now)
            : status(context, glance, widthDp >= WIDE_DP, heightDp, old, state.checkedAt, now);
    }

    private static RemoteViews base(Context context, int layout, boolean english, long now) {
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        String sky = OrderGlance.sky(now);
        views.setInt(android.R.id.background, "setBackgroundResource", "morning".equals(sky) ? R.drawable.gw_bg_morning
            : "noon".equals(sky) ? R.drawable.gw_bg_noon : "sunset".equals(sky) ? R.drawable.gw_bg_sunset : R.drawable.gw_bg_night);
        views.setInt(android.R.id.background, "setLayoutDirection", english ? View.LAYOUT_DIRECTION_LTR : View.LAYOUT_DIRECTION_RTL);
        return views;
    }

    /** Signed out, nothing yet, too old, or on a lock screen: words only, nothing about any order. */
    private RemoteViews calm(Context context, boolean recent, boolean english, GlanceState state, long now) {
        RemoteViews views = base(context, R.layout.widget_order_calm, english, now);
        String words;
        if (state.locked) words = english ? "Open the app for your order" : "افتح التطبيق وشوف طلبك";
        // Also what a signed-in person with only past orders sees: the key is given when an order is on its way.
        else if (state.kind == GlanceState.Kind.SIGNED_OUT) words = english ? "Open the app with an order on its way to see it here" : "لما يكون عندك طلب بالطريق، افتح التطبيق ويظهر هني";
        else if (state.kind == GlanceState.Kind.EXPIRED) words = english ? "Open the app for your order’s latest stage" : "افتح التطبيق وشوف وين وصل طلبك";
        else if (recent) words = english ? "Your orders will appear here" : "طلباتك بتظهر هني";
        else words = english ? "Ready for your order" : "جاهزين لطلبك";
        views.setTextViewText(R.id.gw_title, english ? "Alturath" : "التراث");
        views.setTextViewText(R.id.gw_words, words);
        views.setImageViewResource(R.id.gw_pot, R.drawable.gw_pot_resting);
        views.setOnClickPendingIntent(android.R.id.background, open(context, null));
        return views;
    }

    private RemoteViews status(Context context, OrderGlance glance, boolean wide, int heightDp, boolean old, long checkedAt, long now) {
        boolean en = glance.english;
        boolean low = heightDp > 0 && heightDp < SHORT_DP, tall = heightDp >= TALL_DP;
        OrderGlance.Item o = glance.orders.get(0);
        RemoteViews views = base(context, wide ? R.layout.widget_order_status_wide : R.layout.widget_order_status, en, now);
        views.setTextViewText(R.id.gw_title, en ? "My order" : "طلبي");
        views.setImageViewResource(R.id.gw_pot, pot(o));
        int headline = old ? R.id.gw_headline_dim : R.id.gw_headline;
        views.setViewVisibility(R.id.gw_headline, old ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.gw_headline_dim, old ? View.VISIBLE : View.GONE);
        views.setTextViewText(headline, o.headline);
        views.setInt(headline, "setMaxLines", tall ? 2 : 1);
        String support = OrderGlance.support(o, en, now);
        views.setTextViewText(R.id.gw_support, support);
        views.setViewVisibility(R.id.gw_support, support.isEmpty() || (low && old) ? View.GONE : View.VISIBLE);
        // An old reading keeps its words but drops the progress.
        boolean band = !old && o.active && o.total > 0;
        views.setViewVisibility(R.id.gw_band, band ? View.VISIBLE : View.GONE);
        int count = Math.min(Math.max(o.total, 1), BAND.length);
        for (int i = 0; i < BAND.length; i++) {
            views.setViewVisibility(BAND[i], i < count ? View.VISIBLE : View.GONE);
            views.setImageViewResource(BAND[i], i < o.done ? R.drawable.gw_sadu_done : R.drawable.gw_sadu_todo);
        }
        // Android may deliver late, so a running order always says when it was read.
        boolean time = old || (o.active && !low);
        views.setViewVisibility(R.id.gw_time, time ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.gw_time, updated(checkedAt, en));
        if (wide) views.setTextViewText(R.id.gw_more, glance.active > 1 ? (en ? "+" + (glance.active - 1) + " more" : "و" + (glance.active - 1) + " غيره") : "");
        views.setContentDescription(android.R.id.background, spoken(o, en, now) + (time ? ". " + updated(checkedAt, en) : ""));
        views.setOnClickPendingIntent(android.R.id.background, open(context, o.id));
        return views;
    }

    private RemoteViews recent(Context context, OrderGlance glance, int widthDp, boolean old, long checkedAt, long now) {
        boolean en = glance.english, narrow = widthDp > 0 && widthDp < WIDE_DP;
        RemoteViews views = base(context, R.layout.widget_order_recent, en, now);
        views.setTextViewText(R.id.gw_title, en ? "Recent orders" : "طلباتي الأخيرة");
        // A narrow widget has room for the time only when it matters: the reading is old.
        views.setTextViewText(R.id.gw_time, !narrow ? updated(checkedAt, en) : old ? OrderGlance.clock(checkedAt, en) : "");
        for (int i = 0; i < LINE.length; i++) {
            boolean shown = i < glance.orders.size();
            views.setViewVisibility(LINE[i], shown ? View.VISIBLE : View.GONE);
            if (!shown) continue;
            OrderGlance.Item o = glance.orders.get(i);
            views.setImageViewResource(ICON[i], pot(o));
            views.setInt(ICON[i], "setImageAlpha", old ? 150 : 255);
            views.setViewVisibility(ROW[i], old ? View.GONE : View.VISIBLE);
            views.setViewVisibility(DIM[i], old ? View.VISIBLE : View.GONE);
            views.setTextViewText(old ? DIM[i] : ROW[i], o.headline);
            views.setTextViewText(REF[i], narrow ? "" : o.ref);
            views.setContentDescription(LINE[i], spoken(o, en, now));
            views.setOnClickPendingIntent(LINE[i], open(context, o.id));
        }
        views.setOnClickPendingIntent(android.R.id.background, open(context, glance.orders.get(0).id));
        return views;
    }

    private static String updated(long at, boolean english) {
        return (english ? "Updated " : "آخر تحديث ") + OrderGlance.clock(at, english);
    }

    private static String spoken(OrderGlance.Item o, boolean english, long now) {
        StringBuilder out = new StringBuilder(o.headline);
        if (o.active && o.total > 0) out.append(english ? ", step " + o.done + " of " + o.total : "، الخطوة " + o.done + " من " + o.total);
        String support = OrderGlance.support(o, english, now);
        if (!support.isEmpty()) out.append(english ? ", " : "، ").append(support);
        return out.toString();
    }

    private static int pot(OrderGlance.Item o) {
        switch (OrderGlance.mood(o)) {
            case "cooking": return R.drawable.gw_pot_cooking;
            case "road": return R.drawable.gw_pot_road;
            case "served": return R.drawable.gw_pot_served;
            case "stopped": return R.drawable.gw_pot_stopped;
            case "waiting": return R.drawable.gw_pot_waiting;
            default: return R.drawable.gw_pot_resting;
        }
    }

    /** The order's tracking page (an App Links path MainActivity accepts), or just the app. Nothing is changed by a tap. */
    private static PendingIntent open(Context context, String orderId) {
        Intent intent = orderId == null || orderId.isEmpty()
            ? new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN)
            : new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + MainActivity.APP_LINK_HOST + "/track?order_id=" + Uri.encode(orderId)), context, MainActivity.class);
        return PendingIntent.getActivity(context, 40, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
