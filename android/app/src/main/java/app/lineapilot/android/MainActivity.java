package app.lineapilot.android;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.media.*;
import android.view.*;
import android.widget.*;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.JavascriptInterface;
import android.webkit.GeolocationPermissions;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;
import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.Locale;
import java.util.Set;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private WebView web;
    private FrameLayout root,preview;
    NativeMap previewMap;
    NavigationSession session;
    private PreviewLocation previewLocation;
    boolean layoutTest;
    private BachecaReader bacheca;
    private final PlaceSearch places=new PlaceSearch();
    private AudioManager audio;
    private AudioFocusRequest focus;
    private boolean navigationFocus;
    private String voiceIdentifier="";
    private double voiceRate=1;
    private long speechSerial;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private GeolocationPermissions.Callback pendingLocation;
    private String pendingOrigin;
    private WebViewAssetLoader assetLoader;
    private CodeUpdate updates;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        layoutTest=BuildConfig.DEBUG&&getIntent().getBooleanExtra("layoutTest",false);
        root=new FrameLayout(this);root.setBackgroundColor(Color.rgb(245,245,247));setContentView(root);
        root.setOnApplyWindowInsetsListener((v,insets)->{
            if(Build.VERSION.SDK_INT>=30){android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());v.setPadding(i.left,i.top,i.right,i.bottom);}
            else v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            if(Build.VERSION.SDK_INT>=30&&v.getWindowInsetsController()!=null)v.getWindowInsetsController().setSystemBarsAppearance(WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            else if(Build.VERSION.SDK_INT<30)v.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            v.post(this::layoutPreparation);return insets;
        });
        if(Build.VERSION.SDK_INT>=30&&getWindow().getInsetsController()!=null)getWindow().getInsetsController().setSystemBarsAppearance(WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        root.requestApplyInsets();
        assetLoader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        updates=new CodeUpdate(getAssets()::open,new java.io.File(getFilesDir(),"codice"),CodeUpdate::download);updates.begin();
        createWeb();
        // Touches reach the map only while it is shown; otherwise they go to the page below.
        preview=new FrameLayout(this){@Override public boolean dispatchTouchEvent(android.view.MotionEvent e){return previewVisible&&super.dispatchTouchEvent(e);}};previewMap=new NativeMap(this,savedInstanceState,layoutTest);preview.addView(previewMap,new FrameLayout.LayoutParams(-1,-1));
        TextView caption=new TextView(this);caption.setText("Anteprima · GPX ufficiale");caption.setTextSize(12);caption.setTextColor(Color.DKGRAY);caption.setPadding(dp(8),dp(6),dp(8),dp(6));caption.setBackgroundColor(0xeeffffff);FrameLayout.LayoutParams cp=new FrameLayout.LayoutParams(-2,-2,Gravity.TOP|Gravity.START);cp.setMargins(dp(12),dp(8),dp(64),0);preview.addView(caption,cp);
        previewLocation=new PreviewLocation(this,previewMap);
        ImageButton fit=new ImageButton(this);fit.setImageDrawable(new NavigationIcon("location",Color.rgb(0,122,255)));fit.setScaleType(ImageView.ScaleType.FIT_CENTER);fit.setContentDescription("Centra posizione attuale");fit.setTag("preview-center");fit.setPadding(dp(12),dp(12),dp(12),dp(12));fit.setMinimumWidth(dp(48));GradientDrawable bg=new GradientDrawable();bg.setColor(Color.WHITE);bg.setCornerRadius(dp(12));fit.setBackground(bg);fit.setOnClickListener(v->centerPreview());FrameLayout.LayoutParams fp=new FrameLayout.LayoutParams(dp(48),dp(48),Gravity.TOP|Gravity.END);fp.setMargins(0,dp(8),dp(12),0);preview.addView(fit,fp);
        root.addView(preview,new FrameLayout.LayoutParams(-1,dp(240),Gravity.TOP));preview.setAlpha(0f);root.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->layoutPreparation());
        audio=(AudioManager)getSystemService(AUDIO_SERVICE);
        focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()).setOnAudioFocusChangeListener(change->{if(change==AudioManager.AUDIOFOCUS_LOSS||change==AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)stopNativeSpeech();}).build();
        tts = new TextToSpeech(this, status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (ttsReady) {
                int language=tts.setLanguage(Locale.ITALIAN);
                ttsReady=language!=TextToSpeech.LANG_MISSING_DATA&&language!=TextToSpeech.LANG_NOT_SUPPORTED;
                tts.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { speechEvent(id,true,true); }
                    @Override public void onDone(String id) { speechEvent(id,false,true); }
                    @Override public void onError(String id) { speechEvent(id,false,false); }
                    @Override public void onStop(String id,boolean interrupted){speechEvent(id,false,false);}
                });
                web.post(() -> web.evaluateJavascript("window.loadItalianVoices && window.loadItalianVoices()", null));
            }
        });
        loadPage();
    }
    private void loadPage(){web.loadUrl(ORIGIN+"/assets/index.html");watchStart();}

    // ---- Updates of the page without a new installation (CodeUpdate)
    private final android.os.Handler codeHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private int startSeconds;private boolean onScreen;private long lastCodeCheck;
    private final Runnable startWatch=new Runnable(){public void run(){
        if(web==null||!updates.waiting())return;
        if(onScreen&&++startSeconds>=25){updates.failed();loadPage();return;}
        codeHandler.postDelayed(this,1000);
    }};
    /** A new version that does not say it has started within 25 s on screen is taken away. */
    private void watchStart(){codeHandler.removeCallbacks(startWatch);startSeconds=0;if(updates.waiting())codeHandler.postDelayed(startWatch,1000);}
    /** At the opening and at every return to the app, at most every 10 minutes, never during a trip. */
    private void checkCode(boolean force){
        long now=android.os.SystemClock.elapsedRealtime();
        if(session!=null||layoutTest||!force&&lastCodeCheck!=0&&now-lastCodeCheck<600000)return;
        lastCodeCheck=now;
        new Thread(()->{boolean ready=updates.check(()->session!=null);runOnUiThread(()->{if(web!=null)tellCode(false,force||ready);});},"codice").start();
    }
    /** The page knows which version is in use and decides when to take the one that is ready. */
    private void tellCode(boolean updated,boolean checked){
        JSONObject d=new JSONObject();try{d.put("version",updates.current).put("next",updates.next).put("installed",updates.installed()).put("enabled",updates.enabled()).put("updated",updated).put("checked",checked);}catch(org.json.JSONException ignored){}
        send("code",d);
    }
    private void changeCode(Runnable change){if(session!=null||bacheca!=null&&bacheca.showing())return;if(bacheca!=null)bacheca.close();change.run();loadPage();}

    /** The page with every screen but the native ones; rebuilt when Android closes it. */
    private void createWeb(){
        web = new WebView(this);root.addView(web,0,new FrameLayout.LayoutParams(-1,-1));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(this), "LineaPilotAndroid");
        web.setWebViewClient(new WebViewClient() {
            // Closed by the phone to free memory: without this the whole app would be closed too.
            @Override public boolean onRenderProcessGone(WebView view,android.webkit.RenderProcessGoneDetail detail){
                if(view!=web)return true;
                android.util.Log.w("LineaPilot","Pagina chiusa da Android: la ricarico");
                webReady=false;root.removeView(view);view.destroy();
                createWeb();web.setVisibility(session!=null?View.INVISIBLE:View.VISIBLE);layoutPreparation();
                loadPage();
                return true;
            }
            @Override public void onPageFinished(WebView view,String url){send("previewReady",new JSONObject());}
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url=request.getUrl();String path=url.getPath();
                if(path!=null&&path.startsWith("/assets/")&&"appassets.androidplatform.net".equals(url.getHost())){
                    String name=path.substring(8);java.io.File updated=updates.file(name);
                    if(updated!=null)try{return new WebResourceResponse(CodeUpdate.mime(name),name.endsWith(".png")?null:"utf-8",new java.io.FileInputStream(updated));}catch(java.io.IOException ignored){}
                }
                return assetLoader.shouldInterceptRequest(url);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("appassets.androidplatform.net".equals(url.getHost())) return false;
                if ("http".equals(url.getScheme()) || "https".equals(url.getScheme())) {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                    return true;
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if(!ORIGIN.equals(origin)){callback.invoke(origin,false,false);return;}
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                    checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingOrigin = origin;
                    pendingLocation = callback;
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION}, 42);
                }
            }
        });
    }
    // ---- Page reloaded during a trip: the guide goes on here, the page finds the trip again.
    private boolean webReady=true;private JSONObject resumeRun;
    private final List<String> pendingEvents=new ArrayList<>();
    private void onWebReady(){
        if(session==null||resumeRun==null){onWebResumed();return;}
        try{send("resume",new JSONObject().put("run",resumeRun));}catch(org.json.JSONException e){onWebResumed();}
    }
    private void onWebResumed(){
        webReady=true;List<String> events=new ArrayList<>(pendingEvents);pendingEvents.clear();
        for(String event:events)send(event,new JSONObject());
    }

    private void notifySpeech(String token, boolean ok) {
        web.post(() -> web.evaluateJavascript("window.lineaPilotAndroidSpeechDone && window.lineaPilotAndroidSpeechDone(" +
            JSONObject.quote(token) + "," + ok + ")", null));
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if(requestCode==44){if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED||checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED)previewLocation.request();else Toast.makeText(this,"Abilita Posizione nelle Impostazioni",Toast.LENGTH_LONG).show();}
        if(requestCode==43&&session!=null){boolean granted=false;for(int result:results)if(result==PackageManager.PERMISSION_GRANTED)granted=true;if(granted)session.resume();else session.screen.message("GPS non autorizzato");}
        if (requestCode == 42 && pendingLocation != null) {
            boolean granted = false;
            for (int result : results) if (result == PackageManager.PERMISSION_GRANTED) granted = true;
            pendingLocation.invoke(pendingOrigin, granted, false);
            pendingLocation = null;
        }
    }

    @Override protected void onResume() {
        super.onResume();onScreen=true;if(updates!=null)checkCode(false);
        if(previewMap!=null&&session==null)previewMap.start();
        if(session!=null){session.screen.nativeMap.start();if(session.paused)session.resume();else session.shown();}
        // Only when returning to foreground, with JS-side throttling.
        if (web != null) web.post(() -> web.evaluateJavascript(
            "window.lineaPilotCheckUpdatesOnResume && window.lineaPilotCheckUpdatesOnResume()", null));
    }

    /** Dictation of the destination with the phone's own recognizer. */
    void dictate(){
        Intent i=new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE,"it-IT").putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT,"Dove va il passeggero?");
        try{startActivityForResult(i,45);}catch(android.content.ActivityNotFoundException|SecurityException e){Toast.makeText(this,"Dettatura non disponibile: usa il microfono della tastiera",Toast.LENGTH_LONG).show();}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request!=45||result!=RESULT_OK||data==null||session==null)return;
        ArrayList<String> said=data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
        if(said!=null&&!said.isEmpty())session.screen.whereSpoken(said.get(0));
    }
    @Override public void onBackPressed() {
        if(session!=null){session.screen.confirmEnd();return;}
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override protected void onPause(){onScreen=false;if(previewLocation!=null)previewLocation.cancel();if(session!=null){if(session.demo||!NavigationService.running)session.pause();session.screen.nativeMap.pause();}if(previewMap!=null)previewMap.pause();super.onPause();}
    @Override public void onLowMemory(){super.onLowMemory();if(previewMap!=null)previewMap.lowMemory();if(session!=null)session.screen.nativeMap.lowMemory();}
    /** Called once the GPS is allowed and on: notification and permission to go on in the background. */
    void keepGuideAlive(){
        if(session==null||session.demo||layoutTest)return;
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED&&!getPreferences(MODE_PRIVATE).getBoolean("notificationsAsked",false)){
            // Asked once; without it the guide goes on anyway, only the notification is hidden.
            getPreferences(MODE_PRIVATE).edit().putBoolean("notificationsAsked",true).apply();
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},45);
        }
        if(!NavigationService.running)NavigationService.start(this,session.route.name);
    }
    @Override protected void onDestroy() {
        codeHandler.removeCallbacks(startWatch);
        NavigationService.stop(this);
        if(session!=null){session.stop();session.screen.nativeMap.destroy();session=null;}
        if(previewMap!=null)previewMap.destroy();
        if (tts != null) { tts.stop(); tts.shutdown(); }
        places.close();if(bacheca!=null)bacheca.close();
        if (web != null) { web.destroy(); }
        super.onDestroy();
    }

    private void centerPreview(){
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED&&checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION},44);return;}
        previewLocation.request();
    }
    private boolean previewVisible;
    /** "Linee" shows the map, the other sections hide it: a short fade, the page does not move. */
    void setPreviewVisible(boolean visible){
        if(preview==null||visible==previewVisible)return;previewVisible=visible;
        if(session!=null)return;
        preview.animate().cancel();
        if(visible)previewMap.fitRoute();
        preview.animate().alpha(visible?1f:0f).setDuration(160).start();
    }
    private int dp(float value){return Math.round(value*getResources().getDisplayMetrics().density);}
    private void layoutPreparation(){
        if(root==null||preview==null)return;int h=root.getHeight()-root.getPaddingTop()-root.getPaddingBottom();if(h<=0)return;
        // The map of the route lies over the top of the page in the "Linee" section (the page
        // leaves that 42% free, ui.css); the page keeps the whole height, so nothing jumps.
        int ph=Math.round(h*.42f),wh=h;
        FrameLayout.LayoutParams wp=(FrameLayout.LayoutParams)web.getLayoutParams();if(wp.height!=wh){wp.height=wh;wp.gravity=Gravity.TOP;web.setLayoutParams(wp);}
        FrameLayout.LayoutParams pp=(FrameLayout.LayoutParams)preview.getLayoutParams();if(pp.height!=ph){pp.height=ph;preview.setLayoutParams(pp);}
    }
    void send(String event,JSONObject data){
        // Terminus or change of trip while the page is being reloaded: told as soon as it is back.
        if(!webReady&&("arrived".equals(event)||"split".equals(event))){if(!pendingEvents.contains(event))pendingEvents.add(event);return;}
        if(web!=null)web.post(()->web.evaluateJavascript("window.lineaPilotNativeReceive && window.lineaPilotNativeReceive("+JSONObject.quote(event)+","+data.toString()+")",null));}
    private void error(String text){JSONObject data=new JSONObject();try{data.put("message",text);}catch(Exception ignored){}send("error",data);}
    void startNavigation(JSONObject body){
        try{
            NativeRoute route=new NativeRoute(body.getJSONObject("route"));route.tickets=TicketData.resolve(this,body.getJSONObject("route").optJSONObject("tickets"),route.ticketRoute);if(bacheca!=null)bacheca.close();endNavigation(false);
            ((android.view.inputmethod.InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(web.getWindowToken(),0);web.clearFocus();
            previewLocation.cancel();configureVoice(body);previewMap.pause();preview.setVisibility(View.INVISIBLE);web.setVisibility(View.INVISIBLE);
            resumeRun=body.optJSONObject("resume");session=new NavigationSession(this,route,body.optBoolean("voice",true),body.optBoolean("turnVoice",true),body.optBoolean("demo",false));session.demoSpeed=Math.max(1,Math.min(10,body.optDouble("demoSpeed",1)));session.demoProgress=Math.max(0,body.optDouble("demoStartM",0));session.detectTerminus=body.optBoolean("shiftTerminus",false);session.splitAtM=body.isNull("shiftSplitM")?Double.NaN:body.optDouble("shiftSplitM",Double.NaN);session.splitIsTerminus=body.optBoolean("shiftSplitPause",false);session.screen.setRouteInfo(body.isNull("routeInfo")?null:body.optString("routeInfo",null));JSONObject alt=body.optJSONObject("alternative");if(alt!=null){session.altPromptAt=alt.isNull("promptAt")?Double.NaN:alt.optDouble("promptAt",Double.NaN);session.altVoice=alt.isNull("voice")?null:alt.optString("voice",null);session.altPrompts=alt.optJSONArray("prompts");session.screen.setAlternative(alt);}
            JSONArray pins=body.optJSONArray("pins");for(int i=0;pins!=null&&i<pins.length();i++)session.pins.on.add(pins.optInt(i,-1));session.pins.on.remove(-1);session.screen.showPins();
            root.addView(session.screen,new FrameLayout.LayoutParams(-1,-1));getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);session.screen.nativeMap.start();session.resume();
        }catch(Exception e){error("Percorso nativo non valido: "+e.getMessage());}
    }
    /** Drive screen asks for the other GPX (detour ↔ normal): the web layer starts it again. */
    /** A plan event's message for the web layer, with the last position. */
    void postEvent(JSONObject message){
        String type=message.optString("type","");if(type.isEmpty())return;
        try{JSONObject d=new JSONObject(message.toString());android.location.Location f=session!=null?session.screen.currentFix():null;
            if(f!=null){d.put("lat",f.getLatitude());d.put("lng",f.getLongitude());}send(type,d);}catch(org.json.JSONException ignored){}
    }
    void requestRouteSwitch(){requestRouteSwitch(null);}
    /** part: which detour of the trip the answer is about (two detours on one trip), or null. */
    void requestRouteSwitch(Object part){JSONObject d=new JSONObject();try{if(session!=null)d.put("pins",new JSONArray(session.pins.on));if(part!=null)d.put("part",part);android.location.Location f=session!=null?session.screen.currentFix():null;if(f!=null){d.put("lat",f.getLatitude());d.put("lng",f.getLongitude());}}catch(org.json.JSONException ignored){}send("switchRoute",d);}
    void endNavigation(){endNavigation(true);}
    private void endNavigation(boolean notify){
        if(session!=null){session.screen.dismissTickets();session.screen.dismissWhere();session.screen.dismissEnd();session.stop();root.removeView(session.screen);session.screen.nativeMap.destroy();session=null;}
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);if(web!=null)web.setVisibility(View.VISIBLE);if(preview!=null){preview.setVisibility(View.VISIBLE);preview.setAlpha(previewVisible?1f:0f);}if(previewMap!=null)previewMap.start();
        if(notify){NavigationService.stop(this);resumeRun=null;send("ended",new JSONObject());}
    }
    private void configureVoice(JSONObject body){voiceIdentifier=body.optString("voiceId",voiceIdentifier);double rate=body.optDouble("rate",voiceRate);if(Double.isFinite(rate))voiceRate=Math.max(.75,Math.min(1.25,rate));}
    private void selectVoice(String wanted){
        if(tts==null)return;Set<android.speech.tts.Voice> voices=tts.getVoices();android.speech.tts.Voice selected=null;
        if(voices!=null)for(android.speech.tts.Voice v:voices){
            if(!"it".equals(v.getLocale().getLanguage())||(v.getFeatures()!=null&&v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)))continue;
            if(v.getName().equals(wanted)){selected=v;break;}
            if(selected==null||(!v.isNetworkConnectionRequired()&&selected.isNetworkConnectionRequired())||(v.isNetworkConnectionRequired()==selected.isNetworkConnectionRequired()&&v.getQuality()>selected.getQuality()))selected=v;
        }
        if(selected!=null)tts.setVoice(selected);else tts.setLanguage(Locale.ITALIAN);
    }
    boolean navigationSpeaking(){return tts!=null&&tts.isSpeaking();}
    double speechRate(){return voiceRate;}
    // Low-level TTS for native navigation. The queue (VoiceCueQueue) lives in
    // NavigationSession: this is only called when nothing else is being read,
    // so QUEUE_FLUSH never cuts a cue off any more.
    String startNavigationUtterance(String text){
        if(!ttsReady||tts==null||text==null||text.isEmpty()||text.length()>2000)return null;
        if(!navigationFocus){if(audio.requestAudioFocus(focus)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)return null;navigationFocus=true;}
        selectVoice(voiceIdentifier);tts.setSpeechRate((float)voiceRate);
        String id="nav-"+(++speechSerial);
        if(tts.speak(text,TextToSpeech.QUEUE_FLUSH,new Bundle(),id)==TextToSpeech.ERROR){releaseNavigationAudio();return null;}
        return id;
    }
    void cancelNavigationUtterance(){if(tts!=null)tts.stop();}
    void releaseNavigationAudio(){if(navigationFocus&&audio!=null&&focus!=null){audio.abandonAudioFocusRequest(focus);navigationFocus=false;}}
    /** Manual request (test voice): replaces whatever is queued. */
    boolean speakNavigation(String text){
        if(session!=null){session.speakNow(text);return true;}
        cancelNavigationUtterance();
        return startNavigationUtterance(text)!=null;
    }
    void stopNativeSpeech(){
        if(session!=null)session.flushVoice();
        else{cancelNavigationUtterance();releaseNavigationAudio();}
    }
    private void speechEvent(String id,boolean started,boolean ok){web.post(()->{
        if(id!=null&&id.startsWith("nav-")){
            if(session!=null){if(started)session.onSpeechStarted(id);else session.onSpeechEnded(id,ok);}
            else if(!started&&id.equals("nav-"+speechSerial))releaseNavigationAudio();
        }else if(!started)notifySpeech(id,ok);
    });}
    private void handleMessage(JSONObject body){
        switch(body.optString("type")){
            case "previewRoute":try{JSONObject r=body.optJSONObject("route");double[][] points=r==null?new double[0][2]:NativeRoute.coordinates(r.getJSONArray("points"));if(points.length>0)new GPXTracker(points);double[][] stops=r==null?new double[0][2]:NativeRoute.coordinates(r.optJSONArray("stopCoordinates"));JSONArray ss=r==null?null:r.optJSONArray("stops");String[] names=new String[ss==null?0:ss.length()];for(int i=0;i<names.length;i++)names[i]=ss.getString(i);double[][] focus=r==null?new double[0][2]:NativeRoute.coordinates(r.optJSONArray("focus"));previewMap.show(points,stops,names,focus);previewMap.arrows(RouteArrows.visible(RouteArrows.parse(r==null?null:r.optJSONArray("arrows")),Double.NaN));send("previewReady",new JSONObject());}catch(Exception ignored){}break;
            case "previewLayout":setPreviewVisible(body.optBoolean("visible",false));break;
            case "start":startNavigation(body);break;
            case "doveVa":if(session!=null&&body.optJSONObject("view")!=null)session.screen.whereAnswer(body.optInt("seq"),body.optJSONObject("view"));break;
            case "stop":endNavigation(false);NavigationService.stop(this);resumeRun=null;break;
            // Shift of the day from the company page; never during a trip.
            case "placeSearch":places.search(this,body,data->send("placeSearch",data));break;
            case "bacheca":
                if(bacheca==null)bacheca=new BachecaReader(this,root,data->send("bacheca",data));
                String act=body.optString("act");
                if("logout".equals(act)){bacheca.logout();break;}
                if(session!=null){JSONObject busy=new JSONObject();try{busy.put("error",true);}catch(org.json.JSONException ignored){}send("bacheca",busy);break;}
                if("login".equals(act))bacheca.login(body.optString("url"),body.optString("script"));
                else if("check".equals(act))bacheca.check(body.optString("url"),body.optString("script"));
                break;
            case "webReady":onWebReady();break;
            case "screen":ScreenSpec.current=new ScreenSpec(body.optJSONObject("screen"));break;
            case "driveBanner":if(session!=null)session.screen.banner(body);break;
            case "code":
                switch(body.optString("act")){
                    case "started":tellCode(updates.started(),false);checkCode(false);break;
                    case "check":checkCode(true);break;
                    case "apply":if(updates.next!=0)changeCode(updates::begin);break;
                    case "reset":changeCode(updates::reset);break;
                }
                break;
            case "webResumed":onWebResumed();break;
            // The shift sheet (terminus, next trip) keeps the screen on until the driver chooses.
            case "keepAwake":if(body.optBoolean("on")||session!=null)getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);break;
            case "settings":configureVoice(body);if(session!=null){session.voice=body.optBoolean("voice",session.voice);session.turnVoice=body.optBoolean("turnVoice",session.turnVoice);if(!session.voice)stopNativeSpeech();}break;
            case "testVoice":speakNavigation("Tra duecento metri, alla rotonda, prendi la seconda uscita, poi prossima fermata: Padova Autostazione. Svolta a destra, poi svolta a sinistra.");break;
            case "openUpdate":new Bridge(this).openExternal(body.optString("url"));break;
            case "checkUpdates":new Thread(()->{try{HttpURLConnection connection=(HttpURLConnection)new URL("https://api.github.com/repos/aumentandolenoie/busnav/releases?per_page=40").openConnection();connection.setConnectTimeout(15000);connection.setReadTimeout(15000);connection.setRequestProperty("Accept","application/vnd.github+json");try(java.io.InputStream in=connection.getInputStream()){java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream();byte[] buffer=new byte[8192];int count;while((count=in.read(buffer))!=-1)bytes.write(buffer,0,count);JSONArray releases=new JSONArray(new String(bytes.toByteArray(),StandardCharsets.UTF_8));JSONObject out=new JSONObject();out.put("releases",releases);send("releases",out);}finally{connection.disconnect();}}catch(Exception e){JSONObject out=new JSONObject();try{out.put("message",e.getMessage());}catch(Exception ignored){}send("updateError",out);}}).start();break;
        }
    }

    private class Bridge {
        private final Context context;
        Bridge(Context context) { this.context = context; }

        @JavascriptInterface public void postMessage(String value){
            if(value==null||value.length()>2000000)return;try{JSONObject body=new JSONObject(value);runOnUiThread(()->handleMessage(body));}catch(Exception ignored){}
        }
        @JavascriptInterface public String listVoices() {
            JSONArray voices = new JSONArray();
            if (!ttsReady || tts == null) return voices.toString();
            Set<android.speech.tts.Voice> list = tts.getVoices();
            if (list == null) return voices.toString();
            for (android.speech.tts.Voice voice : list) {
                if (!voice.getLocale().getLanguage().equals("it")) continue;
                if(voice.getFeatures()!=null&&voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))continue;
                JSONObject obj = new JSONObject();
                try {
                    obj.put("id",voice.getName());
                    obj.put("name",voice.getName());
                    obj.put("lang",voice.getLocale().toLanguageTag());
                    obj.put("quality",voice.getQuality());
                    obj.put("enhanced",voice.getQuality() >= android.speech.tts.Voice.QUALITY_HIGH);
                    obj.put("network",voice.isNetworkConnectionRequired());
                    voices.put(obj);
                } catch (Exception ignored) {}
            }
            return voices.toString();
        }

        @JavascriptInterface public void speak(String message, String voiceId, double rate, String token) {
            if (!ttsReady || tts == null || message.length() > 500 || !token.matches("[0-9]{1,12}")) {
                notifySpeech(token, false);
                return;
            }
            String wanted = voiceId;
            web.post(() -> {
                selectVoice(wanted);
                tts.setSpeechRate((float)Math.max(0.75,Math.min(1.25,rate)));
                Bundle params = new Bundle();
                if (tts.speak(message,TextToSpeech.QUEUE_FLUSH,params,token) == TextToSpeech.ERROR)
                    notifySpeech(token, false);
            });
        }

        @JavascriptInterface public void stopSpeech() {
            web.post(() -> stopNativeSpeech());
        }

        @JavascriptInterface public void openExternal(String value) {
            Uri uri = Uri.parse(value);
            if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost()) ||
                !uri.getPath().startsWith("/aumentandolenoie/busnav/releases/download/")) return;
            web.post(() -> startActivity(new Intent(Intent.ACTION_VIEW, uri)));
        }
    }
}



