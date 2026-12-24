package kw.edu.alturath.order;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import kw.edu.glancekit.GlanceKit;

public class MainActivity extends BridgeActivity {

    /** Android App Links: the host verified by https://alturathkw.shop/.well-known/assetlinks.json */
    static final String APP_LINK_HOST = "alturathkw.shop";

    private static final int NOTIFICATIONS_REQUEST = 71;
    private boolean resumed;
    private boolean askingNotifications;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NavShortcutsPlugin.class);
        super.onCreate(savedInstanceState);
        // The page appears over the ground of the opening frame (day and night), never over a flash of another colour.
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(getColor(R.color.splash_background));
        if (savedInstanceState == null) openAppLink(getIntent());
    }

    /** The order's ongoing notification (OrderLiveNotice) is refreshed on the way in and on the way out. */
    @Override
    public void onResume() {
        super.onResume();
        resumed = true;
        refreshOrderNotice();
    }

    @Override
    public void onPause() {
        resumed = false;
        refreshOrderNotice();
        super.onPause();
    }

    /** Reads the number the site itself keeps for tracking; the page is not changed and no payment screen is touched. */
    private void refreshOrderNotice() {
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView == null) return;
        String url = webView.getUrl();
        // Only the shop's own page answers for who is signed in (not a bank or payment page).
        if (url == null || !APP_LINK_HOST.equalsIgnoreCase(Uri.parse(url).getHost())) return;
        webView.evaluateJavascript("localStorage.getItem('customer_phone_track')", (value) -> {
            String phone = OrderLiveLogic.phoneFrom(value);
            android.content.Context app = getApplicationContext();
            OrderLiveNotice.setPhone(app, phone);
            if (phone.isEmpty()) {
                GlanceKit.signOut(app); // The widgets are wiped with the card.
                return;
            }
            // The widgets read once on the way in, like the card.
            if (resumed) GlanceKit.requestRefresh(app);
            // Android 13+: asked only once there is a number to follow an order for.
            // Only while on screen, so the prompt can really be shown.
            if (Build.VERSION.SDK_INT >= 33 && resumed && !askingNotifications
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !getPreferences(MODE_PRIVATE).getBoolean("askedNotifications", false)) {
                askingNotifications = true;
                ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATIONS_REQUEST);
            }
            new Thread(() -> OrderLiveNotice.refresh(app)).start();
        });
    }

    /** «Asked» is remembered only once the prompt was answered; an interrupted one returns no results. */
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != NOTIFICATIONS_REQUEST || grantResults.length == 0) return;
        getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotifications", true).apply();
        if (grantResults[0] == PackageManager.PERMISSION_GRANTED) refreshOrderNotice();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openAppLink(intent);
    }

    /**
     * Mirrors the exclusions in apple-app-site-association for Android versions before 15,
     * which ignore the manifest's uri-relative-filter-group: such links go back to the browser.
     */
    static boolean staysInBrowser(Uri uri) {
        for (String name : new String[] {"payment"}) {
            if (uri.getQueryParameter(name) != null) return true;
        }
        return false;
    }

    /** Loads a verified link (https://alturathkw.shop/...) inside the app, like a universal link on iOS. */
    private void openAppLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri uri = intent.getData();
        if (uri == null || !"https".equals(uri.getScheme()) || !APP_LINK_HOST.equalsIgnoreCase(uri.getHost())) return;
        // MainActivity is exported, so another app can send an explicit ACTION_VIEW for any URL on this
        // host (explicit intents skip the intent filter). Only the paths the manifest's App Links filter
        // claims open in the signed-in WebView; anything else goes to the browser.
        if (!AppLinkPaths.allows(uri.getPath(), uri.getPort()) || staysInBrowser(uri)) {
            openInBrowser(uri);
            return;
        }
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView != null) webView.post(() -> webView.loadUrl(uri.toString()));
    }

    private void openInBrowser(Uri uri) {
        Intent browser = new Intent(Intent.ACTION_VIEW, uri);
        browser.addCategory(Intent.CATEGORY_BROWSABLE);
        browser.setSelector(Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_BROWSER));
        try {
            startActivity(browser);
        } catch (ActivityNotFoundException ignored) {
            // No browser installed: the app stays on its current page.
        }
    }
}
