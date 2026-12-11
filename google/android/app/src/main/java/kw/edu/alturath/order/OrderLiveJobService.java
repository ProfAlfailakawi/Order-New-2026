package kw.edu.alturath.order;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** The periodic re-read of the order while its notification is up. */
public class OrderLiveJobService extends JobService {

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            OrderLiveNotice.refresh(getApplicationContext());
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
