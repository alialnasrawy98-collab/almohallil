package com.almohallil.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;

/** الرسالة اليومية: نسبة التدريب والمستوى مقارنةً بأفضل نموذج مرتبط. */
public class DailyReport extends BroadcastReceiver {

    static final String CHANNEL = "training", SHOW = "com.almohallil.app.DAILY_REPORT";

    /** يقرأ ما تحفظه الواجهة في data/daily: {on,hour,training,level,rounds,last} */
    static JSONObject state(Context c) {
        try {
            File f = new File(new File(c.getFilesDir(), "data"), "daily");
            return new JSONObject(new String(NativeBridge.readAll(new FileInputStream(f)), StandardCharsets.UTF_8));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static void schedule(Context c) {
        JSONObject s = state(c);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = PendingIntent.getBroadcast(c, 1, new Intent(c, DailyReport.class).setAction(SHOW),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.cancel(pi);
        if (!s.optBoolean("on", false)) return;
        Calendar t = Calendar.getInstance();
        t.set(Calendar.HOUR_OF_DAY, s.optInt("hour", 20));
        t.set(Calendar.MINUTE, 0);
        t.set(Calendar.SECOND, 0);
        if (t.getTimeInMillis() <= System.currentTimeMillis()) t.add(Calendar.DATE, 1);
        // يُضبط يوماً بيوم ليبقى على ساعة الهاتف المحلية
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(), pi);
    }

    static String message(JSONObject s, long now) {
        if (s.optInt("rounds") == 0) return "لم يبدأ التدريب بعد. افتح التطبيق وحلّل فيديو أو صفحة ليبدأ.";
        String m = "نسبة التدريب: " + s.optInt("training") + "%\nالمستوى مقارنةً بأفضل أداة مرتبطة: " + s.optInt("level") + "%\nعدد الجولات: " + s.optInt("rounds");
        if (now - s.optLong("last") > 24L * 3600 * 1000) m += "\nلم يتدرب اليوم، افتح التطبيق ليكمل.";
        return m;
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (SHOW.equals(i.getAction())) {
            JSONObject s = state(c);
            if (s.optBoolean("on", false)) show(c, message(s, System.currentTimeMillis()));
        }
        schedule(c); // اليوم التالي، أو بعد إعادة تشغيل الهاتف أو تحديث التطبيق
    }

    static void show(Context c, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "تقرير التدريب اليومي", NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).putExtra("screen", "training"),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        nm.notify(7, new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_fg)
                .setColor(Color.parseColor("#7C6CFF"))
                .setContentTitle("تدريب المحلل المشابه اليوم")
                .setContentText(text.replace('\n', '·'))
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
    }
}
