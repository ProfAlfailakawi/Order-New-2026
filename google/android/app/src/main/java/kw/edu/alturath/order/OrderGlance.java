package kw.edu.alturath.order;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The widgets' reading and its words, as src/lib/orderWidget.ts sends it and apple/ios/App/Shared/OrderGlance.swift shows it.
 * No amount, dish, name, phone or address. No Android types, so the unit tests run it.
 */
final class OrderGlance {
    private static final long KUWAIT_MS = 3 * 3600_000L;
    private static final long DAY_MS = 86_400_000L;
    private static final long QATYA_NEAR_MS = 15 * 60_000L;
    private static final long APPOINTMENT_GRACE_MS = 2 * 3600_000L;

    static final class Item {
        String id, ref, headline, kind, stage, next;
        boolean active;
        int done, total, sharesPaid = -1, sharesTotal = -1;
        /** Seconds since 1970; 0 when absent. */
        long endsAt, appointmentAt;
    }

    final boolean english;
    final int active;
    final List<Item> orders = new ArrayList<>();

    private OrderGlance(boolean english, int active) {
        this.english = english;
        this.active = active;
    }

    /** Null when there is nothing to show. */
    static OrderGlance parse(JSONObject json) {
        JSONArray list = json == null ? null : json.optJSONArray("orders");
        if (list == null || list.length() == 0) return null;
        OrderGlance glance = new OrderGlance(json.optBoolean("english"), json.optInt("active"));
        for (int i = 0; i < list.length() && i < 3; i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            Item item = new Item();
            item.id = o.optString("id");
            item.ref = o.optString("ref");
            item.headline = o.optString("headline");
            item.kind = o.optString("kind");
            item.stage = o.optString("stage");
            item.next = o.optString("next");
            item.active = o.optBoolean("active");
            item.done = o.optInt("done");
            item.total = o.optInt("total");
            item.sharesPaid = o.optInt("sharesPaid", -1);
            item.sharesTotal = o.optInt("sharesTotal", -1);
            item.endsAt = o.optLong("endsAt");
            item.appointmentAt = o.optLong("appointmentAt");
            glance.orders.add(item);
        }
        return glance.orders.isEmpty() ? null : glance;
    }

    /** The pot that tells the stage: waiting, cooking, road, served, stopped or resting. */
    static String mood(Item item) {
        if (item == null) return "resting";
        switch (item.stage.isEmpty() ? item.kind : item.stage) {
            case "preparing":
            case "paid": return "cooking";
            case "onTheWay": return "road";
            case "delivered": return "served";
            case "cancelled":
            case "failed": return "stopped";
            default: return "waiting";
        }
    }

    /** The line under the stage: the shares, the appointment, or the next step. */
    static String support(Item o, boolean english, long nowMs) {
        if (!o.active) return english ? "Ready for your next order" : "جاهزين لطلبك الجاي";
        if ("qatya".equals(o.kind) && o.sharesPaid >= 0 && o.sharesTotal > 0) {
            return english ? o.sharesPaid + " of " + o.sharesTotal + " paid" : "دفع " + o.sharesPaid + " من " + o.sharesTotal;
        }
        if (!"onTheWay".equals(o.stage) && o.appointmentAt > 0 && nowMs - o.appointmentAt * 1000 <= APPOINTMENT_GRACE_MS) {
            long days = day(o.appointmentAt * 1000) - day(nowMs);
            if (days <= 1) {
                String clock = clock(o.appointmentAt * 1000, english);
                if (days <= 0) return english ? "Today at " + clock : "اليوم الساعة " + clock;
                return english ? "Tomorrow at " + clock : "باچر الساعة " + clock;
            }
        }
        if (o.next.isEmpty()) return "";
        return english ? "Next: " + o.next : "التالي: " + o.next;
    }

    private static long day(long ms) {
        return Math.floorDiv(ms + KUWAIT_MS, DAY_MS);
    }

    /** Kuwait time by arithmetic, like the card. */
    static String clock(long ms, boolean english) {
        long minutes = Math.floorMod(ms + KUWAIT_MS, DAY_MS) / 60_000;
        long hour = minutes / 60, twelve = hour % 12 == 0 ? 12 : hour % 12;
        String minute = (minutes % 60 < 10 ? "0" : "") + minutes % 60;
        return twelve + ":" + minute + " " + (english ? (hour < 12 ? "AM" : "PM") : (hour < 12 ? "ص" : "م"));
    }

    /** The light of the hour in Kuwait on the palm green: morning, noon, sunset, night. */
    static String sky(long nowMs) {
        long hour = Math.floorMod(nowMs + KUWAIT_MS, DAY_MS) / 3600_000;
        if (hour >= 5 && hour < 10) return "morning";
        if (hour >= 10 && hour < 16) return "noon";
        if (hour >= 16 && hour < 19) return "sunset";
        return "night";
    }

    /** The instants after {@code now} at which the words or the light change by the clock alone. */
    static long[] moments(OrderGlance glance, long now) {
        List<Long> all = new ArrayList<>();
        long midnight = day(now) * DAY_MS - KUWAIT_MS;
        for (int hour : new int[] {5, 10, 16, 19, 29}) all.add(midnight + hour * 3600_000L);
        Item focus = glance == null ? null : glance.orders.get(0);
        if (focus != null && focus.active) {
            if (focus.endsAt > 0) {
                all.add(focus.endsAt * 1000 - QATYA_NEAR_MS);
                all.add(focus.endsAt * 1000);
            }
            if (focus.appointmentAt > 0) {
                all.add(midnight + DAY_MS);
                all.add(focus.appointmentAt * 1000 + APPOINTMENT_GRACE_MS + 1000);
            }
        }
        return all.stream().filter(at -> at > now).mapToLong(Long::longValue).toArray();
    }
}
