package kw.edu.alturath.order;

import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Keeps the payment pages inside the app without giving them the native bridge.
 * Every server.allowNavigation host gets the bridge, so the payment hosts are listed here instead
 * (plugins.PaymentPages.hosts): their pages load in the same web view, exactly as before, but cannot
 * call the app's native functions.
 */
@CapacitorPlugin(name = "PaymentPages")
public class PaymentPagesPlugin extends Plugin {

    /** false = load it in the web view; null = not a payment page, the usual rules decide. */
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        return isPaymentPage(url.getScheme(), url.getHost(), getConfig().getArray("hosts", new String[0])) ? false : null;
    }

    static boolean isPaymentPage(String scheme, String host, String[] hosts) {
        if (host == null || !"https".equalsIgnoreCase(scheme)) return false;
        String name = host.toLowerCase(java.util.Locale.ROOT);
        for (String rule : hosts) {
            // "*.example.com" covers its subdomains only, like allowNavigation.
            if (rule.startsWith("*.") ? name.endsWith(rule.substring(1)) && name.length() > rule.length() - 1 : name.equals(rule)) return true;
        }
        return false;
    }
}
