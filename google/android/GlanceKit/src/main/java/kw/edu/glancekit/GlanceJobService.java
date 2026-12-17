package kw.edu.glancekit;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.util.Log;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.concurrent.TimeUnit;

/** Reads the widgets' snapshot, or tells the server about withdrawn keys. It never opens the WebView. */
public final class GlanceJobService extends JobService {
    private static volatile boolean again;

    static void askAgain() {
        again = true;
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            boolean retry = false;
            try {
                GlanceSession session = GlanceKit.session(this);
                if (params.getJobId() == GlanceKit.JOB_REVOKE) {
                    retry = !session.flushWithdrawn();
                } else {
                    int rounds = 0;
                    do {
                        again = false;
                        session.flushWithdrawn();
                        GlanceAnswer answer = session.refresh(token(), System.currentTimeMillis());
                        retry = answer != null && answer.kind == GlanceAnswer.Kind.FAILED;
                    } while (again && ++rounds < 3);
                    GlanceKit.redraw(this);
                    GlanceKit.bookActive(this);
                }
            } catch (Exception error) {
                Log.w("GlanceKit", "job failed: " + error);
            }
            // The periodic job comes round by itself.
            jobFinished(params, retry && params.getJobId() != GlanceKit.JOB_PERIODIC);
        }).start();
        return true;
    }

    /** Null without google-services.json or Google Play services: the widgets then rely on their own schedule. */
    private static String token() {
        try {
            return Tasks.await(FirebaseMessaging.getInstance().getToken(), 10, TimeUnit.SECONDS);
        } catch (Exception unavailable) {
            return null;
        }
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
