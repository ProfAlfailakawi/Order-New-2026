package kw.edu.alturath.order;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

public class OrderLiveFcmStateTest {
    private Map<String, String> valid() {
        Map<String, String> data = new HashMap<>();
        data.put("liveVersion", "1"); data.put("liveAction", "start"); data.put("liveKind", "order");
        data.put("liveKey", "own_order_123"); data.put("liveStage", "qatya"); data.put("liveZone", "near");
        data.put("liveDeviceKey", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
        data.put("liveDone", "3"); data.put("liveTotal", "8"); data.put("liveOthers", "2");
        data.put("liveSharesPaid", "5"); data.put("liveSharesTotal", "7"); data.put("liveEnglish", "0");
        return data;
    }

    @Test public void acceptsBoundedNumericStateOnly() {
        OrderLiveFcmState state = OrderLiveFcmState.parse(valid(), 1800000000000L, 1799999900000L);
        assertEquals("own_order_123", state.key);
        assertEquals("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", state.deviceKey);
        assertEquals("qatya", state.stage);
        assertEquals(5, state.sharesPaid);
        assertEquals(false, state.english);
    }

    @Test public void rejectsMissingVersionFreeTextAndMalformedCounts() {
        assertNull(OrderLiveFcmState.parse(null, 1, 1));
        Map<String, String> data = valid(); data.put("liveVersion", "2");
        assertNull(OrderLiveFcmState.parse(data, 1, 1));
        data = valid(); data.put("liveKey", "customer name");
        assertNull(OrderLiveFcmState.parse(data, 1, 1));
        data = valid(); data.remove("liveDeviceKey");
        assertNull(OrderLiveFcmState.parse(data, 1, 1));
        data = valid(); data.put("liveDeviceKey", "not-a-session");
        assertNull(OrderLiveFcmState.parse(data, 1, 1));
        data = valid(); data.put("liveDone", "a private headline");
        assertNull(OrderLiveFcmState.parse(data, 1, 1));
    }

    @Test public void rejectsExpiredOrTooFarAheadEventsAndUnknownStages() {
        Map<String, String> data = valid();
        assertNull(OrderLiveFcmState.parse(data, 1800000000000L, 1799990000000L));
        assertNull(OrderLiveFcmState.parse(data, 1800000000000L, 1800000000001L));
        data = valid(); data.put("liveStage", "address");
        assertNull(OrderLiveFcmState.parse(data, 1800000000000L, 1799999900000L));
    }

    @Test public void acceptsEndForTheBoundSession() {
        Map<String, String> data = valid(); data.put("liveAction", "end"); data.put("liveStage", "delivered");
        assertEquals("end", OrderLiveFcmState.parse(data, 1800000000000L, 1799999900000L).action);
    }
}
