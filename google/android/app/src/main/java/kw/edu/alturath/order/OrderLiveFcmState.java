package kw.edu.alturath.order;

import java.util.Map;

/** Strict, text-free data contract for server-started order notifications. */
final class OrderLiveFcmState {
    final String action, key, stage, zone, deviceKey;
    final int done, total, others, sharesPaid, sharesTotal;
    final boolean english;

    private OrderLiveFcmState(String action, String key, String stage, String zone, String deviceKey, int done, int total, int others,
            int sharesPaid, int sharesTotal, boolean english) {
        this.action = action; this.key = key; this.stage = stage; this.zone = zone; this.deviceKey = deviceKey; this.done = done; this.total = total;
        this.others = others; this.sharesPaid = sharesPaid; this.sharesTotal = sharesTotal; this.english = english;
    }

    static OrderLiveFcmState parse(Map<String, String> data, long nowMs, long sentAtMs) {
        if (data == null || !"1".equals(data.get("liveVersion")) || !"order".equals(data.get("liveKind"))) return null;
        String action = data.get("liveAction"), key = data.get("liveKey"), stage = data.get("liveStage");
        String deviceKey = data.get("liveDeviceKey");
        if (!("start".equals(action) || "update".equals(action) || "end".equals(action))
                || key == null || !key.matches("[A-Za-z0-9_-]{1,160}")
                || deviceKey == null || !deviceKey.matches("[a-f0-9]{32}")
                || !("payment".equals(stage) || "paid".equals(stage) || "qatya".equals(stage) || "preparing".equals(stage)
                || "onTheWay".equals(stage) || "delivered".equals(stage) || "cancelled".equals(stage) || "failed".equals(stage))) return null;
        if (sentAtMs <= 0 || sentAtMs > nowMs || nowMs - sentAtMs > 30 * 60 * 1000L) return null;
        if (!"0".equals(data.get("liveEnglish")) && !"1".equals(data.get("liveEnglish"))) return null;
        Integer done = count(data.get("liveDone")), total = count(data.get("liveTotal")), others = count(data.get("liveOthers"));
        Integer paid = count(data.get("liveSharesPaid")), shares = count(data.get("liveSharesTotal"));
        if (done == null || total == null || others == null || paid == null || shares == null) return null;
        String zone = data.get("liveZone");
        if (zone != null && !("near".equals(zone) || "over".equals(zone))) return null;
        return new OrderLiveFcmState(action, key, stage, zone, deviceKey, done, total, others, paid, shares,
                "1".equals(data.get("liveEnglish")));
    }

    private static Integer count(String raw) {
        if (raw == null || !raw.matches("\\d{1,4}")) return null;
        try { int value = Integer.parseInt(raw); return value <= 1000 ? value : null; }
        catch (NumberFormatException error) { return null; }
    }
}
