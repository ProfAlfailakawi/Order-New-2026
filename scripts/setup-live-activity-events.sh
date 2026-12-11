#!/usr/bin/env bash
# One-time setup of the Live Activity's event sources: `bash scripts/setup-live-activity-events.sh`, after the merged
# server is deployed. Safe to run again: it creates only what is missing. Cost: Cloud Tasks' first million operations a month are free, Eventarc charges nothing for Firestore
# events and their Pub/Sub transport stays far inside its 10 GiB free tier. No Scheduler job, no always-on CPU.
#   - Eventarc: every write to the stored orders / invoices posts to /api/order-live-activity/events, so a status
#     change (and a confirmed payment) reaches the Lock Screen within seconds, outside the payment code.
#   - Cloud Tasks: while a card is up, the server books one wake-up 10-15 minutes ahead to keep it from going stale.
set -euo pipefail
PROJECT=gen-lang-client-0200723670
REGION=europe-west3
SERVICE=order
DATABASE=ai-studio-7058254a-1b06-4783-89b7-2b95cb116681
QUEUE=order-live-heartbeat
SITE=https://alturathkw.shop
SA="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"

gcloud tasks queues describe "$QUEUE" --project="$PROJECT" --location="$REGION" >/dev/null 2>&1 ||
  gcloud tasks queues create "$QUEUE" --project="$PROJECT" --location="$REGION" --max-attempts=3 \
    --max-concurrent-dispatches=1 --max-dispatches-per-second=1

for KEY in orders invoices; do
  TRIGGER="order-live-$KEY"
  gcloud eventarc triggers describe "$TRIGGER" --project="$PROJECT" --location="$REGION" >/dev/null 2>&1 ||
    gcloud eventarc triggers create "$TRIGGER" --project="$PROJECT" --location="$REGION" \
      --destination-run-service="$SERVICE" --destination-run-region="$REGION" \
      --destination-run-path=/api/order-live-activity/events \
      --event-filters="type=google.cloud.firestore.document.v1.written" --event-filters="database=$DATABASE" \
      --event-filters="document=appData/shared_company_data/shards/$KEY" \
      --event-data-content-type="application/protobuf" --service-account="$SA"
done

HEARTBEAT_QUEUE="projects/$PROJECT/locations/$REGION/queues/$QUEUE"
HEARTBEAT_URL="$SITE/api/order-live-activity/heartbeat"
# The service has two containers, so the one that runs the server is named. An update makes a new revision, so it is
# skipped when both values are already there.
CURRENT="$(gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" --format=json)"
if ! { grep -qF "\"$HEARTBEAT_QUEUE\"" <<<"$CURRENT" && grep -qF "\"$HEARTBEAT_URL\"" <<<"$CURRENT"; }; then
  gcloud run services update "$SERVICE" --project="$PROJECT" --region="$REGION" --container=app-container \
    --update-env-vars="LIVE_HEARTBEAT_QUEUE=$HEARTBEAT_QUEUE,LIVE_HEARTBEAT_URL=$HEARTBEAT_URL"
fi
echo "Done. Undo with: gcloud eventarc triggers delete order-live-orders / order-live-invoices; gcloud tasks queues delete $QUEUE"
