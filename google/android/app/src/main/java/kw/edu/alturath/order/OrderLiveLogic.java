package kw.edu.alturath.order;

/**
 * Pure decisions for the order's ongoing notification (Android's counterpart of the iPhone Live Activity).
 * No Android types, so the unit tests run it. The words come from the server, the same the iPhone card shows.
 */
final class OrderLiveLogic {

    private OrderLiveLogic() {}

    /** The reading of one order, as POST /api/order-live-activity/state answers it. */
    static final class Card {
        final String orderId, ref, headline, stage, next;
        final int done, total, others, sharesPaid, sharesTotal;
        final boolean english;

        Card(String orderId, String ref, String headline, String stage, String next, int done, int total, int others,
             int sharesPaid, int sharesTotal, boolean english) {
            this.orderId = orderId;
            this.ref = ref;
            this.headline = headline;
            this.stage = stage;
            this.next = next;
            this.done = done;
            this.total = total;
            this.others = others;
            this.sharesPaid = sharesPaid;
            this.sharesTotal = sharesTotal;
            this.english = english;
        }

        boolean delivered() { return "delivered".equals(stage); }
    }

    /** «دفع 3 من 5» for a split payment, else the next step; empty when neither is known. No names, no amounts. */
    static String line(Card card) {
        if (card.sharesTotal > 0) {
            return card.english ? card.sharesPaid + " of " + card.sharesTotal + " paid" : "دفع " + card.sharesPaid + " من " + card.sharesTotal;
        }
        return card.english ? "Track your order" : "تابع طلبك";
    }

    /** Fixed words only: server supplied headlines and references never enter notification text. */
    static String title(Card card) {
        if (card.delivered()) return card.english ? "Delivered" : "تم التوصيل";
        if ("onTheWay".equals(card.stage)) return card.english ? "On the way" : "في الطريق";
        return card.english ? "Order update" : "تحديث الطلب";
    }

    /** 0..100 for the progress bar. */
    static int progress(Card card) {
        if (card.total <= 0) return 0;
        return Math.max(0, Math.min(100, Math.round(100f * card.done / card.total)));
    }

    /** One sound, only when the order has just left for the road or just arrived. */
    static boolean alerts(String previousStage, String stage) {
        if (previousStage == null || previousStage.isEmpty() || previousStage.equals(stage)) return false;
        return "onTheWay".equals(stage) || "delivered".equals(stage);
    }

    /** An order still waiting for payment never pins a notification. */
    static boolean shows(String stage) {
        return !"payment".equals(stage);
    }

    /** «إخفاء» covers one order only. */
    static boolean hidden(String orderId, String hiddenId) {
        return orderId != null && !orderId.isEmpty() && orderId.equals(hiddenId);
    }

    /** The localStorage value as evaluateJavascript hands it back ("\"51234567\"" or "null"): eight digits or nothing. */
    static String phoneFrom(String javascriptValue) {
        if (javascriptValue == null) return "";
        String digits = javascriptValue.replaceAll("[^0-9]", "");
        return digits.length() < 8 ? "" : digits.substring(digits.length() - 8);
    }
}
