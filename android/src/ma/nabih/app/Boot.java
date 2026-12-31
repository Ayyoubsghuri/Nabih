package ma.nabih.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The phone was started again: it listens to the computer again. */
public final class Boot extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) {
    String a = i.getAction();
    if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Watch.start(c);
  }
}
