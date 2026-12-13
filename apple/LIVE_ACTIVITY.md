# Live Activity: the order on its way

Shared mechanics: `apple/LiveActivityKit/README.md`. This file says what Order's card does.

## What it shows
Order number (privacy-sensitive), status words (Arabic or English), step n of m with a track, the next step, «paid 3 of 5»
for a split payment, other orders on their way, «Track», «Hide», and «Call» only if the store settings hold a number.
The Apple Watch Smart Stack and CarPlay get their own small view; a stale card says so in the card and in the Island.

Never shown: amounts, customer names or phones, addresses, dishes. Not shown because the system does not record it:
estimated arrival time; the restaurant's phone (none is configured today).

## When it starts
- In the app: when one of the person's own orders is on its way.
- From the server (iOS 17.2+): when a payment is confirmed in the stored orders or invoices (paid within 3 hours), once
  per device and order. The server watches stored data only; nothing in payment, cart or checkout code calls it.

## Updates, alerts, end
Push on every change; priority 10 when the stage moves, 5 otherwise; repeated before its 45-minute stale date. One alert
when the order leaves for delivery and one when it arrives. Delivered stays 15 minutes; cancelled or failed goes at once.
Hide, swipe, sign-out or switching Live Activities off unregisters the token natively, retried at the next launch.

## Server
Routes under `/api/order-live-activity/`: `register`, `unregister`, `start-token`, `start-token/remove`, `events`,
`heartbeat`, `state`. Collections: `orderLiveActivities`, `orderLiveStartTokens`, `orderLiveStarts` (one small
document per device and order). Cloud Run gives CPU only during requests, so run
`scripts/setup-live-activity-events.sh` once after deploying; without it updates wait for other traffic.
`events` and `heartbeat` accept only the OIDC token of the `order-live-trigger` account the script creates (env
`LIVE_TRIGGER_SA`, `LIVE_EVENTS_HOSTS`); runs are at least 5 seconds apart.

## Android
`OrderLiveNotice` keeps one ongoing notification (Live Update on Android 16 where promoted updates are allowed), refreshed
by the existing periodic read and by data-only FCM start/update/end events while the app is closed. Sign-out revokes the
device-session registration server-side so a late request cannot restore it. The FCM sender is
fail-closed until `ORDER_ANDROID_LIVE_FCM=1` is set after deploying the server change. Its payload carries an opaque
order key, a fixed stage/zone enum, bounded numeric counts, language, and expiry; it never carries a name, address,
reference, amount, server sentence, or payment details. The public lock-screen version is generic. Real FCM, Doze,
Android 16 rendering, and physical devices still require device validation; tests send no real messages.

## Simulator screenshots (Debug builds only)
`xcrun simctl launch <udid> com.dralfailakawi.alturath -LiveDemo onTheWay|preparing|qatya [-LiveDemoStale YES] [-LiveDemoEnglish YES]`

## Phase 7: the moments, the calm engine, the gallery

One card per person. The calm engine (`LiveActivityKit`: `LivePriorityEngine`, `LiveHideMemory`, `LiveMetrics`) picks it from the person's active orders in this order: the share collection that ends soonest, then the draw's result, then the draw while it waits, then the earliest delivery appointment, then the road (on the way, preparing, paid, awaiting payment). The others are the number «و2 غيرها» / «+2 more». The code is `Screens/Logic/OrderLiveMoments.swift`; the faces are `Shared/OrderLiveFaces.swift`.

| Moment | Source | What shows |
| --- | --- | --- |
| Share collection (قطّية) | `createdAt` + 90 min (the shorter of the server's two timeouts, see `QATYA_WINDOW_MS`) | the time left (system timer), a draining gauge, «دفع 2 من 5», and for this phone's own share «حصتك لم تُدفع / مدفوعة». After the time: «انتهى وقت القطّية», never 0:00 |
| The draw | `splitType: roulette` | «القرعة · انضموا 4», then «ظهرت النتيجة» (no name of who lost) |
| Delivery appointment | the admin's `deliveryDate` + `deliveryTime` (Kuwait time) on a paid / preparing order | the time of day, «يصلك اليوم / غداً»; two hours after it passes it is quiet; not shown when it is after tomorrow or the order is on the road |
| The road | the order's status | as before |

Read-only follow only: no pay button or link, no amount, no name, no address, no loyalty, no change to the cart.

Server: `orderLiveState(order, others, english, { viewer, now })` adds the new optional fields (`endsAt`, `zone`, `lottery`, `joined`, `myShare`, `appointmentAt`, `appointmentDay`); `slimOrder` gives the app a `live` object. Priority 5 for every silent update, priority 10 and one alert only for the decisive moments (the road, the arrival, entering the last 15 minutes of a share collection, once). `stale-date` of a countdown card is its time + 10 s. The wake chain reuses the heartbeat queue and URL (`order-live-heartbeat`): after a run, at most one future task is booked, for `endsAt − 15 min` or `endsAt + 5 s`; nothing is booked when no card has a time, so there is no new always-on cost. A remote start is skipped while the person's phone already shows a card for another order.

Calm rules in the app: «إخفاء» remembers the moment of that order (`order.live.calm.hide`), not the order, so the delivery that follows a share collection shows again; a device that hid an order before this version keeps it hidden (`order.live.hiddenRef` is still read). Counters (`order.live.calm.metrics`) hold static kinds only (`order.qatya`, `order.lottery`, `order.track`), never an id. Nothing asks for a permission at launch; iOS asks «Allow Live Activities?» by itself at the first card, as before.

### What is on the Lock Screen and the island (every string)

Arabic / English. Words that come from the order's own status are the ones the person's «طلباتي» already shows.
- Titles: «القطّية · باقي» / «Shares · left»; «القرعة · انضموا» / «The draw · joined»; «يصلك اليوم» / «Arrives today»; «يصلك غداً» / «Arrives tomorrow»; «طلبك» / «Your order».
- Heroes: a countdown (`40:00`), a count of people joined (`4`), a time of day (`7:30 م` / `7:30 PM`), «ظهرت النتيجة» / «The result is in», «انتهى وقت القطّية» / «Share time is up», the status word of the order.
- Footnotes: «دفع 2 من 5» / «2 of 5 paid», «حصتك لم تُدفع» / «Your share: not paid yet», «حصتك مدفوعة» / «Your share: paid», «ننتظر القرعة» / «Waiting for the draw», «افتح لتراها» / «Open to see it», the step name, the stale line «قد لا تكون محدّثة. افتح للتحديث.».
- Chip: «و2 غيرها» / «+2 more».
- Buttons: «تتبّع» / «Track», «اتصل» / «Call» (only when the store's number is set), «إخفاء» / «Hide».
- Alerts (priority 10): «طلبك خرج للتوصيل», «وصل طلبك», «باقي ربع ساعة على القطّية» / «Shares close in 15 minutes» with the body «افتح لتتابع.» / «Open to follow.»

### The gallery

`apple/NativeTests/Tests/NativeCoreTests/OrderLiveGalleryTests.swift` holds Order's catalog (14 states) and writes PNGs only when `LIVE_GALLERY_DIR` is set (never committed):

```
cd apple/NativeTests && LIVE_GALLERY_DIR=<scratch folder> ~/.appstoreconnect/rel/heavy.sh swift test --filter OrderLiveGalleryTests
```

The timers are frozen at a fixed moment so the pictures repeat. Without the variable the smoke test still renders every state on every surface in both languages.

### Review follow-ups
- A share collection whose time passed is ended by the server at the `endsAt + 5 s` wake (dismissal 10 minutes later, no alert); the copy while it shows is «انتهى وقت القطّية · نراجع حالة الطلب». In the app a card more than ten minutes past its time is the plain order card again.
- The 15-minute alert is not sent to a person whose own share is paid.
- The one-card gate for remote starts reads only active cards (two equality filters, no composite index); a start that waited behind another card goes out without the «وصلنا الدفع» alert (tracked in memory per instance).
- The delivery card says «موعد التوصيل» / «Delivery time» once the appointment passed or is more than a day away; the island shows it in 24-hour.

## Phase 10: «تم التوصيل» celebration, Ramadan touch, tinted/clear (charter 4.4, 4.6)

- **What celebrates:** only the delivered card («تم التوصيل» / "Delivered"), prompt 4.4. Never the share collection, the draw, a payment stage, the road, a cancel or a failure, and never a stale card. The card is the existing delivered final state; there is no delivery tracking and nothing new is claimed (the alerts «طلبك خرج للتوصيل» / «وصل طلبك» are unchanged words).
- **How it knows the delivery is fresh:** the server's `end` push for a delivered order adds `finalAt` (the push's own time, seconds since 1970) to the content state (`liveActivityAps`, `OrderLiveState.finalAt`). A card without it (an older server, or the app's own local end of the card) never celebrates. The kit plays it only when `finalAt` is at most 90 seconds old, once per order and presentation (Lock Screen and expanded island each once), off under Reduce Motion and on the dimmed Always-On display. The compact and minimal islands never celebrate.
- **Look:** one 1.2 s bounce of the check glyph with a soft halo, no confetti, no sound, no speech. Payment amounts and names never appear.
- **Switches:** `OrderLiveBeauty.celebrationEnabled` and `seasonsEnabled` (both on) in `Shared/OrderLive.swift` are compile-time kill flags: setting one to `false` removes the feature. A per-person toggle is not built: the widget extension cannot read the app's settings (no App Groups) and Order mounts no Live Activity control page; the person's own control is the system's Reduce Motion.
- **Seasons:** Ramadan only, computed on the device by the kit's embedded Umm al-Qura table (a small moon on the road, delivery and result cards; none on the countdown/clock face, the compact and minimal islands). No exam or competition dates exist in Order, so none are injected.
- **Tinted/clear:** `LiveRenderStyleReader` wraps the Lock Screen card, the expanded island and the compact/minimal islands (best effort: a no-op if iOS never gives a Live Activity a tinted mode).
- **Finished card:** «تتبّع» is no longer shown on a delivered, cancelled or failed card (nothing left to track); «إخفاء» stays.
- Gallery adds `track-delivered-celebration` (the peak frame) and `track-on-the-way-ramadan`.
