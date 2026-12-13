# التراث على Apple Watch (المرحلة 9)

The watch shows one thing: where the person's order stands, in a word or two.
Everything else opens on the iPhone.

## What the wrist shows

| Moment | Screen / face | Words (ar / en) |
|---|---|---|
| No order | quiet glyph, no text on the face | «لا طلب في الطريق» / "No order on the way" |
| Order stages | one word | «بانتظار إكماله» «استلمناه» «يُجهَّز» «في الطريق» / "Not complete yet" "Received" "Preparing" "On the way" |
| Arrived (15 min) | «وصل طلبك» | "Your order arrived" |
| Qatya | time left + «دفع 3 من 5» + «حصتك مدفوعة / لم تُدفع» | "3 of 5 paid", "Your share is paid / not paid" |
| Qatya button | «ادفع حصتي على الآيفون» opens the phone | nothing is paid from the watch |
| Draw | «القرعة» / «ظهرت النتيجة» | "Draw" / "Result is out" |

Never on the watch: amounts, names, addresses, phone numbers, order number,
dish names, cart or invoice. The phone sends stage codes, counts and one
deadline only (`OrderWatchLink.facts`), never the Live Activity's headline.

## Data flow

`OrderCompanion.update` → `OrderWatchLink.update` → `WatchKitPhoneLink`
(application context, 60-char term `o1…`) → `WatchReceiver` on the watch →
app screen, face and Smart Stack card. Signing out or changing the phone
number sends a signed-out snapshot that wipes the wrist.

## Haptics (only these two)

- `.call` once when the order reaches «وصل طلبك» (id `ord.arrived.<key>`).
- `.reminder` 15 minutes before the qatya ends, only if this person's share is
  not paid (id `ord.qatya15.<key>.<end>`).

Quiet hours are the kit default (22:00–07:00).

## Notification buttons

Categories are registered on both the phone and the watch from one table
(`Shared/OrderAlerts.swift`):

- `ORDER_ALERT` «افتح» «طلباتي» (unchanged)
- `ORDER_TRACK` «تتبّع» → tracking screen on the phone
- `ORDER_DONE` «تتبّع» «اطلب مرة أخرى» (registered; no sender yet)
- `ORDER_JOIN` «راجع الطلب» → diwaniya on the phone

The server picks the category with `pushCategory()` in `src/lib/pushPrivacy.ts`.

## Siri

«وين طلبي في التراث» answers with the stage word only.

## Kit

`apple/WatchKit` is a byte-identical copy of schedule-kw's kit. Check with
`node apple/WatchKit/verify.mjs`; never edit it here.
