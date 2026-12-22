package app.lineapilot.android;
import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.os.*;

/** Keeps the guide (GPS and voice of NavigationSession) alive with the screen off or with
 *  another app in front. It only lives during a trip, with the notification Android requires;
 *  a tap on it goes back to the guide. */
public final class NavigationService extends Service {
    private static final String CHANNEL="navigation";
    private static final int ID=14;
    /** True while Android lets the guide run in the background. */
    static volatile boolean running;
    private static volatile boolean wanted;
    private PowerManager.WakeLock awake;

    static void start(Context c,String route){
        wanted=true;
        try{c.startForegroundService(new Intent(c,NavigationService.class).putExtra("route",route));}
        catch(RuntimeException e){wanted=false;android.util.Log.w("LineaPilot","Guida in sottofondo non disponibile",e);}
    }
    static void stop(Context c){
        wanted=false;
        // A service just requested must first show its notification: it then stops by itself.
        if(running)c.stopService(new Intent(c,NavigationService.class));
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        try{
            Notification n=notification(intent==null?null:intent.getStringExtra("route"));
            if(Build.VERSION.SDK_INT>=29)startForeground(ID,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);else startForeground(ID,n);
            running=true;
        }catch(RuntimeException e){
            android.util.Log.w("LineaPilot","Guida in sottofondo non disponibile",e);running=false;stopSelf();return START_NOT_STICKY;
        }
        if(!wanted||intent==null){stopSelf();return START_NOT_STICKY;}
        if(awake==null){awake=((PowerManager)getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"LineaPilot:guida");awake.setReferenceCounted(false);}
        awake.acquire(6*60*60*1000L);
        return START_NOT_STICKY;
    }
    private Notification notification(String route){
        NotificationManager m=getSystemService(NotificationManager.class);
        NotificationChannel channel=new NotificationChannel(CHANNEL,"Navigazione in corso",NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Presente solo durante la guida");channel.setShowBadge(false);m.createNotificationChannel(channel);
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b=new Notification.Builder(this,CHANNEL).setSmallIcon(R.drawable.ic_launcher_foreground).setColor(Color.rgb(11,99,246))
            .setContentTitle("Navigazione in corso").setContentText(route==null||route.isEmpty()?"Tocca per tornare alla guida":route)
            .setContentIntent(open).setOngoing(true).setShowWhen(false).setCategory(Notification.CATEGORY_NAVIGATION).setVisibility(Notification.VISIBILITY_PUBLIC);
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }
    /** App swiped away: nothing guides any more. */
    @Override public void onTaskRemoved(Intent root){stopSelf();}
    @Override public void onDestroy(){running=false;if(awake!=null&&awake.isHeld())awake.release();super.onDestroy();}
    @Override public IBinder onBind(Intent intent){return null;}
}
