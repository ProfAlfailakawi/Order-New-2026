package kw.edu.alturath.order;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class OrderLiveLogicTest {

    private static OrderLiveLogic.Card card(String stage, String next, int done, int total, int paid, int shares, boolean english) {
        return new OrderLiveLogic.Card("o1", "ORD-1", "x", stage, next, done, total, 0, paid, shares, english);
    }

    @Test
    public void theLineShowsSharesThenTheNextStep() {
        assertEquals("دفع 3 من 5", OrderLiveLogic.line(card("qatya", "تم الدفع", 1, 4, 3, 5, false)));
        assertEquals("Track your order", OrderLiveLogic.line(card("onTheWay", "Delivered", 3, 5, 0, 0, true)));
        assertEquals("Track your order", OrderLiveLogic.line(card("delivered", "", 5, 5, 0, 0, true)));
    }

    @Test
    public void serverWordsNeverBecomeNotificationWords() {
        OrderLiveLogic.Card unsafe = new OrderLiveLogic.Card("id", "REF", "private name", "onTheWay", "private address", 1, 2, 0, 0, 0, true);
        assertEquals("On the way", OrderLiveLogic.title(unsafe));
        assertEquals("Track your order", OrderLiveLogic.line(unsafe));
    }

    @Test
    public void progressStaysInRange() {
        assertEquals(60, OrderLiveLogic.progress(card("onTheWay", "", 3, 5, 0, 0, false)));
        assertEquals(0, OrderLiveLogic.progress(card("payment", "", 3, 0, 0, 0, false)));
        assertEquals(100, OrderLiveLogic.progress(card("delivered", "", 9, 5, 0, 0, false)));
    }

    @Test
    public void soundOnlyWhenItLeavesOrArrives() {
        assertTrue(OrderLiveLogic.alerts("preparing", "onTheWay"));
        assertTrue(OrderLiveLogic.alerts("onTheWay", "delivered"));
        assertFalse(OrderLiveLogic.alerts("onTheWay", "onTheWay"));
        assertFalse(OrderLiveLogic.alerts("", "onTheWay"));
        assertFalse(OrderLiveLogic.alerts("paid", "preparing"));
    }

    @Test
    public void anUnpaidOrderIsNotShown() {
        assertFalse(OrderLiveLogic.shows("payment"));
        assertTrue(OrderLiveLogic.shows("preparing"));
    }

    @Test
    public void hideAndPhone() {
        assertTrue(OrderLiveLogic.hidden("o1", "o1"));
        assertFalse(OrderLiveLogic.hidden("o2", "o1"));
        assertEquals("51234567", OrderLiveLogic.phoneFrom("\"+965 5123 4567\""));
        assertEquals("", OrderLiveLogic.phoneFrom("null"));
        assertEquals("", OrderLiveLogic.phoneFrom("\"123\""));
    }
}
