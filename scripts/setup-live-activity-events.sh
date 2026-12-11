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
SA_NAME=order-live-trigger
SA="$SA_NAME@$PROJECT.iam.gserviceaccount.com"
RUNTIME_SA="$(gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" --format='value(spec.template.spec.serviceAccountName)')"

gcloud services enable eventarc.googleapis.com cloudtasks.googleapis.com pubsub.googleapis.com --project="$PROJECT"

# Its own identity for both wake-up sources; the server accepts no other. It may receive events and call this service.
gcloud iam service-accounts describe "$SA" --project="$PROJECT" >/dev/null 2>&1 || {
  gcloud iam service-accounts create "$SA_NAME" --project="$PROJECT" --display-name="Order Live Activity wake-ups"
  sleep 20 # a new account takes a moment to be known to IAM
}
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role=roles/eventarc.eventReceiver --condition=None >/dev/null
gcloud run services add-iam-policy-binding "$SERVICE" --project="$PROJECT" --region="$REGION" \
  --member="serviceAccount:$SA" --role=roles/run.invoker >/dev/null

gcloud tasks queues describe "$QUEUE" --project="$PROJECT" --location="$REGION" >/dev/null 2>&1 ||
  gcloud tasks queues create "$QUEUE" --project="$PROJECT" --location="$REGION" --max-attempts=3 \
    --max-concurrent-dispatches=1 --max-dispatches-per-second=1

# The server books the heartbeat task: it may add to this queue only, and sign the task as the trigger account.
gcloud tasks queues add-iam-policy-binding "$QUEUE" --project="$PROJECT" --location="$REGION" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/cloudtasks.enqueuer >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$PROJECT" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/iam.serviceAccountUser >/dev/null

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
# The service has two containers. Despite its name, "nginx-container" is the one that runs this server (our image on
# port 8080, with the APNs keys); "app-container" is a legacy source sidecar.
# So the server's container is named. An update makes a new revision, so it is skipped when the values are all there.
CURRENT="$(gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" --format=json)"
# Every host the service answers on: the token's audience must be on one of them.
HOSTS="$(python3 -c '
import json, sys
from urllib.parse import urlparse
d = json.load(sys.stdin)
urls = [d["status"]["url"], sys.argv[1]] + json.loads(d["metadata"].get("annotations", {}).get("run.googleapis.com/urls", "[]"))
print("|".join(sorted({urlparse(u).netloc for u in urls})))
' "$SITE" <<<"$CURRENT")"
WANTED=("LIVE_HEARTBEAT_QUEUE=$HEARTBEAT_QUEUE" "LIVE_HEARTBEAT_URL=$HEARTBEAT_URL" "LIVE_TRIGGER_SA=$SA" "LIVE_EVENTS_HOSTS=$HOSTS")
if ! python3 -c '
import json, sys
env = {e["name"]: e.get("value") for c in json.load(sys.stdin)["spec"]["template"]["spec"]["containers"] if c["name"] == "nginx-container" for e in c.get("env", [])}
sys.exit(0 if all(env.get(k) == v for k, v in (a.split("=", 1) for a in sys.argv[1:])) else 1)
' "${WANTED[@]}" <<<"$CURRENT"; then
  gcloud run services update "$SERVICE" --project="$PROJECT" --region="$REGION" --container=nginx-container \
    --update-env-vars="^;^$(IFS=';'; echo "${WANTED[*]}")"
fi
echo "Done. Undo with: gcloud eventarc triggers delete order-live-orders / order-live-invoices; gcloud tasks queues delete $QUEUE; gcloud iam service-accounts delete $SA"
