package kw.edu.alturath.order;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.Test;

public class PaymentPagesTest {

    private static String config() throws Exception {
        for (String c : new String[] {"../../capacitor.config.json", "../capacitor.config.json"}) {
            File f = new File(c);
            if (f.isFile()) return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
        }
        throw new AssertionError("capacitor.config.json not found");
    }

    private static String[] list(String key) throws Exception {
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*\\[([^\\]]*)\\]").matcher(config());
        assertTrue(key, m.find());
        return m.group(1).replaceAll("[\"\\s]", "").split(",");
    }

    private static boolean pay(String scheme, String host) throws Exception {
        return PaymentPagesPlugin.isPaymentPage(scheme, host, list("hosts"));
    }

    @Test
    public void paymentPagesStayInTheApp() throws Exception {
        for (String h : new String[] {"uapi.upayments.com", "sandbox.upayments.com", "Pay.UPayments.com", "www.knet.com.kw", "www.kpay.com.kw", "portal.myfatoorah.com"})
            assertTrue(h, pay("https", h));
    }

    @Test
    public void lookalikesAndPlainHttpDoNot() throws Exception {
        for (String h : new String[] {"evilupayments.com", "upayments.com.evil.com", ".upayments.com", "upayments.com", "alturathkw.shop", "example.com", null})
            assertFalse(String.valueOf(h), pay("https", h));
        assertFalse(pay("http", "uapi.upayments.com"));
        assertFalse(pay(null, "uapi.upayments.com"));
    }

    /** The bridge list holds only the shop's own hosts: no wildcard and no payment page. */
    @Test
    public void paymentPagesNeverGetTheBridge() throws Exception {
        String[] bridged = list("allowNavigation");
        assertEquals(2, bridged.length);
        for (String h : bridged) {
            assertFalse(h, h.contains("*"));
            assertFalse(h, pay("https", h));
        }
    }
}
