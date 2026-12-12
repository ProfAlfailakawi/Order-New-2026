# Android live order notice

The current notice follows an order when the app is opened or its existing periodic JobScheduler runs. It does not start from FCM while the app is closed. Android 16 may promote the ongoing notice when the system permits it; earlier versions show a normal notification. Doze may delay refresh.

The lock screen public version contains only “Order update / You have an update” or “تحديث الطلب / لديك تحديث”. The private version uses fixed stage words, a fixed tracking instruction, and optional payment participation counts. It does not show the server headline, next-step text, reference, amount, person, or address. The notification opens the existing tracking page after unlock.

Rollback: disable the server's live-state response for this client or ship the prior Android build. No FCM sender or server deployment is introduced here.

Android SDK/device, FCM delivery, Doze and Android 16 promotion still require CI and device validation.

An active order notice expires after 30 minutes without a fresh reading, so Doze or an outage does not leave an old state indefinitely.
