package ma.nabih.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import org.json.JSONArray;
import org.json.JSONObject;

/** Waits for news of the computer, without any server between them: "your report is ready". */
public final class Watch extends Service {
  private static final String QUIET = "watch", NEWS = "news", GET = "ma.nabih.app.GET";
  private static final int ID = 1;
  private volatile boolean on;
  private final Object nap = new Object();
  private Thread thread;
  private ConnectivityManager.NetworkCallback net;

  static void start(Context c) {
    if (!Link.of(c).joined()) return;
    try {
      c.startForegroundService(new Intent(c, Watch.class));
    } catch (RuntimeException e) {
      /* Android does not allow it now: it starts when the app is opened */
    }
  }
  static void stop(Context c) { c.stopService(new Intent(c, Watch.class)); }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public void onCreate() {
    NotificationManager m = getSystemService(NotificationManager.class);
    NotificationChannel q = new NotificationChannel(QUIET, "Connection with the computer", NotificationManager.IMPORTANCE_MIN);
    q.setShowBadge(false);
    m.createNotificationChannel(q);
    m.createNotificationChannel(new NotificationChannel(NEWS, "Finished work and questions", NotificationManager.IMPORTANCE_HIGH));
  }

  @Override public int onStartCommand(Intent i, int flags, int id) {
    Notification n = new Notification.Builder(this, QUIET).setSmallIcon(R.drawable.news).setContentTitle("Connected with " + Link.of(this).pc()).setContentText("You are told when Nabih finishes").setOngoing(true).setContentIntent(open(null, 0)).build();
    if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
    else startForeground(ID, n);
    if (!Link.of(this).joined()) {
      stopSelf();
      return START_NOT_STICKY;
    }
    if (i != null && GET.equals(i.getAction())) fetch(i.getStringExtra("path"), i.getIntExtra("note", 0));
    if (thread == null) {
      on = true;
      thread = new Thread(this::listen, "watch");
      thread.start();
      net = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network n) { wake(); }
      };
      getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(net);
    }
    return START_STICKY;
  }
  @Override public void onDestroy() {
    on = false;
    wake();
    if (thread != null) thread.interrupt();
    if (net != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(net);
  }
  private void wake() { synchronized (nap) { nap.notifyAll(); } }

  private void listen() {
    Link l = Link.of(this);
    long rest = 3000;
    while (on && l.joined()) {
      try {
        Link.Answer a = l.ask("GET", "/wait?s=240&after=" + l.after(), null, 260_000);
        if (a.status == 200) {
          rest = 3000;
          JSONArray notes = a.body.optJSONArray("notes");
          for (int i = 0; notes != null && i < notes.length(); i++) {
            JSONObject n = notes.getJSONObject(i);
            show(n);
            l.after(Math.max(l.after(), n.getLong("n")));
          }
          continue;
        }
      } catch (Exception e) {
        /* the computer is off, or another Wi-Fi */
      }
      synchronized (nap) {
        try {
          if (on) nap.wait(rest);
        } catch (InterruptedException e) {
          return;
        }
      }
      rest = Math.min(rest * 2, 300_000);
    }
    stopSelf();
  }

  private PendingIntent open(String chat, int id) {
    return PendingIntent.getActivity(this, id, new Intent(this, MainActivity.class).putExtra("chat", chat).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }
  private Notification.Builder card(String title, String text) {
    return new Notification.Builder(this, NEWS).setSmallIcon(R.drawable.news).setColor(0xffc9480a).setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true)
        // On a locked screen: that there is news, not what.
        .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(new Notification.Builder(this, NEWS).setSmallIcon(R.drawable.news).setContentTitle("Nabih has news").build());
  }
  private void show(JSONObject n) {
    String chat = n.optString("chat", ""), file = n.optString("file", "");
    if (!chat.isEmpty() && chat.equals(MainActivity.seen)) return;
    int id = 2 + (int) (n.optLong("n") % 100_000);
    Notification.Builder b = card(n.optString("title"), n.optString("text")).setContentIntent(open(chat.isEmpty() ? null : chat, id));
    if (!file.isEmpty()) {
      PendingIntent get = PendingIntent.getForegroundService(this, id, new Intent(this, Watch.class).setAction(GET).putExtra("path", file).putExtra("note", id), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
      b.addAction(new Notification.Action.Builder(null, "Get it on my phone", get).build());
      if (chat.isEmpty()) b.setContentIntent(get);
    }
    getSystemService(NotificationManager.class).notify(id, b.build());
  }
  private void fetch(String path, int id) {
    if (path == null) return;
    NotificationManager m = getSystemService(NotificationManager.class);
    String name = Files.nameOf(path);
    m.notify(id, card(name, "Coming…").setOnlyAlertOnce(true).setProgress(0, 0, true).build());
    new Thread(() -> {
      try {
        Uri u = Files.fetch(this, path, (d, o) -> {});
        m.notify(id, card(name, "Saved in Downloads/Nabih. Tap to open.").setOnlyAlertOnce(true).setContentIntent(PendingIntent.getActivity(this, id, Files.view(u, name), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
      } catch (Exception e) {
        m.notify(id, card(name, String.valueOf(e.getMessage())).setOnlyAlertOnce(true).setContentIntent(open(null, id)).build());
      }
    }).start();
  }
}
