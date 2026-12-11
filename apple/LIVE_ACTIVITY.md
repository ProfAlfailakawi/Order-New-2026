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
No Live Activity, and no Firebase Cloud Messaging in this app. `OrderLiveNotice` keeps an ongoing notification (Live
Update on Android 16), refreshed when the app is opened or left and about every 15 minutes, with one sound when the order
leaves and when it arrives.

## Simulator screenshots (Debug builds only)
`xcrun simctl launch <udid> com.dralfailakawi.alturath -LiveDemo onTheWay|preparing|qatya [-LiveDemoStale YES] [-LiveDemoEnglish YES]`
