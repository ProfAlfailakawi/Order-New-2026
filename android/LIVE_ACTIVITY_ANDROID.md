# Android live order notice

The notice follows one of the customer's active orders. Data-only FCM can start, update, and end it while the app is closed; the existing periodic JobScheduler remains a free recovery read. Server delivery is off until `ORDER_ANDROID_LIVE_FCM=1` is explicitly configured. Android 16 may promote the ongoing notice when the system permits it; earlier versions show a normal notification. Doze may delay the recovery read.

The lock screen public version contains only “Order update / You have an update” or “تحديث الطلب / لديك تحديث”. The private version uses fixed stage words, a fixed tracking instruction, and optional numeric payment participation counts. FCM contains only an allowlisted action, the customer's opaque order key, bounded numeric counts, a fixed stage/zone enum, locale, and a real order time when relevant. Its FCM transport TTL and sender timestamp reject delayed messages; no synthetic event time is sent. It contains no server headline, next-step text, reference, amount, person, address, or payment data. The notification opens the existing tracking page after unlock. Hide records that order key on the server using token proof; sign-out revokes the device-session registration and removes the token, including protection against a delayed registration request.

Rollback: unset `ORDER_ANDROID_LIVE_FCM` to stop remote delivery immediately or ship the prior Android build. The client keeps its existing local refresh behavior if FCM is disabled.

Android SDK/device, real FCM delivery, Doze and Android 16 promotion still require CI and device validation. CI must build the debug APK, run Java unit tests, lint, and assemble a release bundle. No real FCM test message is sent.

An active order notice expires after 30 minutes without a fresh reading, so Doze or an outage does not leave an old state indefinitely. The app uses versionCode 7 / versionName 1.0.5 for this client change.

Platform references checked 2026-12-13: [Android Live Updates](https://developer.android.com/develop/ui/views/notifications/live-update), [NotificationCompat.ProgressStyle](https://developer.android.com/reference/androidx/core/app/NotificationCompat.ProgressStyle), and [FCM Android message priority](https://firebase.google.com/docs/cloud-messaging/android/message-priority).
