package kw.edu.alturath.order;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import org.json.JSONObject;
import org.junit.Test;

/** The same sample reading the server's test checks: src/tests/fixtures/order-glance-reading.json. */
public class OrderGlanceTest {
    private static final long NOW = 1_800_000_000_000L;

    private static OrderGlance fixture() throws Exception {
        byte[] bytes = Files.readAllBytes(Paths.get("../../../src/tests/fixtures/order-glance-reading.json"));
        return OrderGlance.parse(new JSONObject(new String(bytes, StandardCharsets.UTF_8)));
    }

    @Test
    public void readsTheServersShape() throws Exception {
        OrderGlance glance = fixture();
        assertEquals(1, glance.active);
        assertEquals(2, glance.orders.size());
        OrderGlance.Item focus = glance.orders.get(0);
        assertEquals("cooking", OrderGlance.mood(focus));
        assertEquals("served", OrderGlance.mood(glance.orders.get(1)));
        assertTrue(OrderGlance.support(focus, false, NOW).startsWith("التالي: "));
        assertEquals("جاهزين لطلبك الجاي", OrderGlance.support(glance.orders.get(1), false, NOW));
        for (long at : OrderGlance.moments(glance, NOW)) assertTrue(at > NOW);
    }

    @Test
    public void nothingToShowIsNull() throws Exception {
        assertNull(OrderGlance.parse(null));
        assertNull(OrderGlance.parse(new JSONObject("{\"orders\":[]}")));
    }

    @Test
    public void kuwaitTimeAndLight() {
        assertEquals("3:00 ص", OrderGlance.clock(0, false));
        assertEquals("night", OrderGlance.sky(0));
        assertEquals("noon", OrderGlance.sky(9 * 3600_000L));
    }
}
