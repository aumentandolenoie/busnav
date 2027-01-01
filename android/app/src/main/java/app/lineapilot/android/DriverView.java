package app.lineapilot.android;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.location.Location;
import android.view.*;
import android.widget.*;
import org.maplibre.android.camera.*;
import org.maplibre.android.geometry.LatLng;
import java.util.Locale;

final class DriverView extends FrameLayout {
    final NativeMap nativeMap;final NavigationSession session;
    /** Texts, colours, sizes and buttons decided by the shared part of the app. */
    private final ScreenSpec spec=ScreenSpec.current;
    final TextView distance,instruction,stopName,stopDistance,status;final ImageView symbol;
    private final TextView roadStatus,speedSign;
    private final ImageButton north;
    private LinearLayout controls;
    private TextView routeInfo;
    /** "408 MIRANO · Corsia 5": route indicator and bay next to "PROSSIMA FERMATA". */
    void setRouteInfo(String text){if(routeInfo==null)return;boolean show=text!=null&&!text.isEmpty()&&spec.shows("routeInfo");routeInfo.setText(show?text:"");routeInfo.setVisibility(show?View.VISIBLE:View.GONE);}
    private TicketDialog tickets;
    /** Limit currently on screen (0 = none): kept with a looser GPS check, see NativeRoute. */
    private int shownSpeedLimit;
    private boolean landscape;
    private final double[] followPadding=new double[4];
    private final BoundedScroll topText,bottomText;private final LinearLayout top,bottom;
    private boolean following=true;private double heading;private Location lastFix;
    /** Vertical position of the vehicle inside the free map area (0 = top, 1 = bottom), same as iOS. */
    static final float POSITION_ANCHOR=.75f;
    DriverView(MainActivity c,NavigationSession s,boolean test){
        super(c);session=s;setTag("driver-screen");setBackgroundColor(Color.WHITE);
        nativeMap=new NativeMap(c,null,test);addView(nativeMap,new LayoutParams(-1,-1));nativeMap.show(s.route.points,s.route.stopCoordinates,s.route.stops);nativeMap.arrows(RouteArrows.visible(s.route.arrows,0));
        nativeMap.onUserGesture=()->following=false;
        // Instruction: dark band, big distance; under it the orange "prossima cosa da fare".
        top=card(c,spec.color("top",false,SLATE));top.setOrientation(LinearLayout.VERTICAL);
        LinearLayout topRow=new LinearLayout(c);topRow.setOrientation(LinearLayout.HORIZONTAL);topRow.setGravity(Gravity.CENTER_VERTICAL);
        symbol=new ImageView(c);symbol.setImageDrawable(new NavigationIcon("forward",Color.WHITE));symbol.setScaleType(ImageView.ScaleType.FIT_CENTER);topRow.addView(symbol,new LinearLayout.LayoutParams(dp(44),dp(52)));
        topText=new BoundedScroll(c);LinearLayout texts=column(c);distance=label(c,spec.text("drive.wait","Attesa GPS"),spec.size("distance",40),Color.WHITE,true);distance.setMaxLines(1);distance.setEllipsize(android.text.TextUtils.TruncateAt.END);instruction=label(c,spec.text("drive.follow","Segui il percorso ufficiale"),spec.size("instruction",21),Color.WHITE,true);instruction.setMaxLines(3);instruction.setEllipsize(android.text.TextUtils.TruncateAt.END);texts.addView(distance);texts.addView(instruction);topText.addView(texts);
        LinearLayout.LayoutParams tf=new LinearLayout.LayoutParams(0,-2,1);tf.setMargins(dp(12),0,0,0);topRow.addView(topText,tf);
        top.addView(topRow,new LinearLayout.LayoutParams(-1,-2));
        nextEvent=label(c,"",spec.size("event",16),Color.rgb(26,18,5),true);nextEvent.setMaxLines(2);nextEvent.setEllipsize(android.text.TextUtils.TruncateAt.END);
        GradientDrawable chip=new GradientDrawable();chip.setColor(spec.color("event",false,ORANGE));chip.setCornerRadius(dp(12));nextEvent.setBackground(chip);nextEvent.setPadding(dp(12),dp(8),dp(12),dp(8));
        nextEvent.setTag("nav-next-event");nextEvent.setVisibility(GONE);
        LinearLayout.LayoutParams np=new LinearLayout.LayoutParams(-1,-2);np.setMargins(0,dp(10),0,0);top.addView(nextEvent,np);
        LayoutParams tp=new LayoutParams(-1,-2,Gravity.TOP);tp.setMargins(dp(12),dp(8),dp(12),0);addView(top,tp);
        // Stop panel: next stop with distance and time, three big buttons, voice and "Termina corsa".
        bottom=card(c,Color.WHITE);bottom.setOrientation(LinearLayout.VERTICAL);bottomText=new BoundedScroll(c);
        LinearLayout info=column(c);header=new LinearLayout(c);header.setOrientation(LinearLayout.HORIZONTAL);header.setGravity(Gravity.CENTER_VERTICAL);
        stopLabel=label(c,spec.text("drive.nextStop","PROSSIMA FERMATA"),12,Color.rgb(71,85,105),true);header.addView(stopLabel);
        routeInfo=label(c,"",13,Color.rgb(0,122,255),true);routeInfo.setGravity(Gravity.END);routeInfo.setSingleLine(true);routeInfo.setEllipsize(android.text.TextUtils.TruncateAt.END);routeInfo.setVisibility(View.GONE);LinearLayout.LayoutParams rip=new LinearLayout.LayoutParams(0,-2,1);rip.setMargins(dp(8),0,0,0);header.addView(routeInfo,rip);info.addView(header);
        LinearLayout stopRow=new LinearLayout(c);stopRow.setOrientation(LinearLayout.HORIZONTAL);stopRow.setGravity(Gravity.BOTTOM);
        stopName=label(c,s.route.stops.length>0?s.route.stops[0]:spec.text("drive.onlyGpx","Solo percorso GPX"),spec.size("stopName",24),Color.rgb(15,23,42),true);stopName.setMaxLines(2);stopName.setEllipsize(android.text.TextUtils.TruncateAt.END);
        stopRow.addView(stopName,new LinearLayout.LayoutParams(0,-2,1));
        LinearLayout side=column(c);side.setGravity(Gravity.END);
        stopDistance=label(c,"",spec.size("stopDistance",20),Color.rgb(15,23,42),true);stopDistance.setGravity(Gravity.END);stopDistance.setMaxLines(1);side.addView(stopDistance);
        stopTime=label(c,"",spec.size("stopTime",14),Color.rgb(21,128,61),true);stopTime.setGravity(Gravity.END);stopTime.setMaxLines(2);stopTime.setVisibility(GONE);stopTime.setTag("nav-stop-time");side.addView(stopTime);
        LinearLayout.LayoutParams sp=new LinearLayout.LayoutParams(-2,-2);sp.setMargins(dp(10),0,0,0);stopRow.addView(side,sp);
        info.addView(stopRow);
        roadStatus=label(c,"",13,Color.DKGRAY,true);
        roadStatus.setMaxLines(2);
        roadStatus.setVisibility(GONE);
        info.addView(roadStatus);
        status=label(c,spec.text("drive.ready","GPX ufficiale · GPS in primo piano"),spec.size("status",13),Color.rgb(71,85,105),false);status.setVisibility(spec.shows("status")?VISIBLE:GONE);status.setMaxLines(2);info.addView(status);
        pinChip=label(c,"",14.5f,0xff6b3a05,true);pinChip.setTag("nav-pin-chip");pinChip.setPadding(dp(12),dp(8),dp(12),dp(8));pinChip.setMaxLines(2);pinChip.setVisibility(GONE);pinChip.setCompoundDrawablePadding(dp(8));
        LinearLayout.LayoutParams pcp=new LinearLayout.LayoutParams(-1,-2);pcp.setMargins(0,dp(8),0,0);info.addView(pinChip,pcp);
        bottomText.addView(info);bottom.addView(bottomText,new LinearLayout.LayoutParams(-1,-2));
        actions=new LinearLayout(c);actions.setOrientation(LinearLayout.HORIZONTAL);
        stopsButton=bigButton(c,"Fermate","list","Elenco fermate","nav-stops",false,this::openStops);stopsButton.setEnabled(s.route.stops.length>1);
        Button repeat=bigButton(c,"Ripeti","repeat","Ripeti indicazione","nav-repeat",true,()->s.repeat());
        ticket=bigButton(c,"Biglietti","ticket","Calcola biglietto a bordo","nav-ticket",false,()->openTickets(c));ticket.setEnabled(s.route.tickets!=null);
        where=bigButton(c,"Dove va?","pin","Dove va il passeggero?","nav-where",false,this::openWhere);
        // Which buttons, in which order and with which words: decided by the shared part (ScreenSpec).
        bigButtons.clear();
        if(spec.buttons==null){addBig(stopsButton,"list",false);addBig(repeat,"repeat",true);addBig(ticket,"ticket",false);addBig(where,"pin",false);}
        else for(ScreenSpec.Button b:spec.buttons){
            Button v="stops".equals(b.id)?stopsButton:"repeat".equals(b.id)?repeat:"tickets".equals(b.id)?ticket:"where".equals(b.id)?where
                :bigButton(c,b.text,b.icon,b.label,"nav-action-"+b.id,b.main,()->otherAction(b.id));
            v.setText(b.text);v.setContentDescription(b.label);addBig(v,b.icon,b.main);
        }
        for(Big big:bigButtons){Button b=big.view;b.setTextSize(13.5f);b.setPadding(dp(2),dp(6),dp(2),dp(6));LinearLayout.LayoutParams ap=new LinearLayout.LayoutParams(0,-2,1);b.setMinHeight(dp(62));b.setMinimumHeight(dp(62));ap.setMargins(big==bigButtons.get(0)?0:dp(4),0,big==bigButtons.get(bigButtons.size()-1)?0:dp(4),0);actions.addView(b,ap);}
        LinearLayout.LayoutParams acp=new LinearLayout.LayoutParams(-1,-2);acp.setMargins(0,dp(10),0,0);bottom.addView(actions,acp);
        controls=new LinearLayout(c);controls.setGravity(Gravity.CENTER_VERTICAL);controls.setPadding(0,dp(8),0,0);
        ImageButton sound=iconButton(c,s.voice?"sound":"muted",Color.rgb(11,99,246),"Attiva o disattiva annunci","nav-sound",null);sound.setBackground(null);sound.setOnClickListener(v->{s.voice=!s.voice;if(!s.voice)c.stopNativeSpeech();sound.setImageDrawable(new NavigationIcon(s.voice?"sound":"muted",night?Color.rgb(96,165,250):Color.rgb(11,99,246)));});controls.addView(sound,new LinearLayout.LayoutParams(dp(48),dp(48)));
        soundButton=sound;
        attribution=label(c,"GPX Academy · manovre © OpenStreetMap contributors",10,Color.GRAY,false);attribution.setMaxLines(2);attribution.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams atp=new LinearLayout.LayoutParams(0,-2,1);atp.setMargins(dp(6),0,dp(6),0);controls.addView(attribution,atp);
        spacer=attribution;
        // "Termina corsa" asks first: a tap by mistake must not end the navigation.
        end=button(c,"✕  "+spec.text("drive.end","Termina corsa"),spec.text("drive.end","Termina corsa"),"nav-end",this::confirmEnd);end.setTypeface(Typeface.DEFAULT_BOLD);end.setTextSize(15);end.setSingleLine(true);end.setPadding(dp(14),0,dp(14),0);
        controls.addView(end,new LinearLayout.LayoutParams(-2,dp(48)));
        bottom.addView(controls);
        LayoutParams bp=new LayoutParams(-1,-2,Gravity.BOTTOM);bp.setMargins(dp(12),0,dp(12),dp(8));addView(bottom,bp);
        // On the map, right: centre on GPS and north; left: speed limit and current speed.
        north=iconButton(c,"north",Color.DKGRAY,"Orienta a nord","nav-north",()->{if(nativeMap.map!=null)nativeMap.map.animateCamera(CameraUpdateFactory.bearingTo(0));following=false;});
        north.setBackground(round(Color.WHITE));north.setElevation(dp(4));
        addView(north,new LayoutParams(dp(48),dp(48)));
        center=iconButton(c,"location",Color.rgb(11,99,246),"Centra GPS","nav-center",()->{following=true;nativeMap.showStop(null);if(lastFix!=null)location(lastFix,session.matched,session.along);else nativeMap.fitRoute();});
        center.setBackground(round(Color.WHITE));center.setElevation(dp(4));
        addView(center,new LayoutParams(dp(48),dp(48)));
        speedSign=new TextView(c);
        speedSign.setTag("nav-speed-limit");
        speedSign.setGravity(Gravity.CENTER);
        speedSign.setTextColor(Color.BLACK);
        speedSign.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        speedSign.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP,19);
        GradientDrawable sign=new GradientDrawable();
        sign.setShape(GradientDrawable.OVAL);
        sign.setColor(Color.WHITE);
        sign.setStroke(dp(4),Color.rgb(212,26,33));
        speedSign.setBackground(sign);
        speedSign.setVisibility(GONE);
        speedSign.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        speedBox=new LinearLayout(c);speedBox.setOrientation(LinearLayout.HORIZONTAL);speedBox.setGravity(Gravity.CENTER_VERTICAL);speedBox.setTag("nav-speed-box");
        GradientDrawable pill=new GradientDrawable();pill.setColor(Color.WHITE);pill.setCornerRadius(dp(27));speedBox.setBackground(pill);speedBox.setElevation(dp(4));
        // Speed alone: a circle (54 dp) with the number in the middle; beside the sign: a pill.
        speedBox.setPadding(dp(4),dp(4),dp(4),dp(4));speedBox.setMinimumWidth(dp(54));speedBox.setMinimumHeight(dp(54));speedBox.setGravity(Gravity.CENTER);
        speedBox.addView(speedSign,new LinearLayout.LayoutParams(dp(46),dp(46)));
        LinearLayout speedText=column(c);speedNow=label(c,"",22,Color.rgb(15,23,42),true);speedNow.setPadding(0,0,0,0);speedUnit=label(c,"km/h",11,Color.rgb(71,85,105),true);speedUnit.setPadding(0,0,0,0);
        speedText.setGravity(Gravity.CENTER_HORIZONTAL);speedText.addView(speedNow);speedText.addView(speedUnit);speedText.setVisibility(GONE);speedTextBox=speedText;
        LinearLayout.LayoutParams stp=new LinearLayout.LayoutParams(-2,-2);stp.setMargins(dp(8),0,dp(9),0);speedBox.addView(speedText,stp);
        speedBox.setVisibility(GONE);
        addView(speedBox,new LayoutParams(-2,-2));
        // Night: a dark veil over the map (inside the map, under every control) and dark panels.
        nightVeil=new View(c);nightVeil.setBackgroundColor(0x66000000);nightVeil.setVisibility(GONE);nightVeil.setClickable(false);
        nativeMap.addView(nightVeil,new LayoutParams(-1,-1));
        applyNight();
    }
    private static final int SLATE=Color.rgb(15,23,42),ORANGE=Color.rgb(255,140,0);
    private TextView nextEvent,stopTime,speedNow,speedUnit,stopLabel,attribution;private LinearLayout actions,speedBox,speedTextBox;
    private Button ticket,end,where;private ImageButton center,soundButton;private View nightVeil;
    private boolean night;private Boolean shownNight;
    /** Deviation from the timetable at the last stop passed (real GPS only), seconds; null = unknown. */
    private Integer stopDelay;private int lastStop=-1;private boolean departureMeasured;
    private GradientDrawable round(int color){GradientDrawable d=new GradientDrawable();d.setShape(GradientDrawable.OVAL);d.setColor(color);return d;}
    private Button bigButton(Context c,String text,String icon,String description,String tag,boolean main,Runnable action){
        Button v=new Button(c);v.setText(text);v.setAllCaps(false);v.setTypeface(Typeface.DEFAULT_BOLD);v.setTextSize(15);v.setSingleLine(true);
        v.setContentDescription(description);v.setTag(tag);v.setOnClickListener(x->action.run());
        v.setCompoundDrawablePadding(dp(2));v.setPadding(dp(4),dp(6),dp(4),dp(6));v.setMinHeight(dp(48));v.setMinimumHeight(dp(48));v.setMinWidth(dp(48));v.setMinimumWidth(dp(48));
        v.setStateListAnimator(null);
        bigIcon(v,icon,main);
        return v;
    }
    private static final class Big{final Button view;final String icon;final boolean main;Big(Button v,String i,boolean m){view=v;icon=i;main=m;}}
    private final java.util.List<Big> bigButtons=new java.util.ArrayList<>();
    private void addBig(Button v,String icon,boolean main){bigButtons.add(new Big(v,icon,main));}
    /** A big button this build does not know: the page answers (LineaDrive in avvio.js). */
    private void otherAction(String id){
        try{((MainActivity)getContext()).send("driveAction",new org.json.JSONObject().put("id",id).put("along",session.along).put("stop",session.stopIndex).put("delay",stopDelay==null?0:stopDelay));}catch(org.json.JSONException ignored){}
    }
    /** A question or a notice of the shared part, drawn like the detour question ("change" empty: notice only). */
    void banner(org.json.JSONObject b){
        if(b.optString("title","").isEmpty()){closeQuestion();return;}
        try{askAlternative(new org.json.JSONObject().put("title",b.optString("title")).put("question",b.optString("question","")).put("stay",b.optString("stay",spec.text("close","Chiudi")))
            .put("change",b.optString("change","")).put("post",b.optJSONObject("post")==null?new org.json.JSONObject():b.optJSONObject("post")));}catch(org.json.JSONException ignored){}
    }
    private void bigIcon(Button v,String icon,boolean main){
        int fg=main?Color.WHITE:(night?Color.rgb(238,242,248):SLATE),bg=main?spec.color("main",night,night?Color.rgb(37,99,235):Color.rgb(11,99,246)):(night?Color.rgb(35,43,58):Color.rgb(238,242,247));
        NavigationIcon d=new NavigationIcon(icon,fg);d.setBounds(0,0,dp(22),dp(22));v.setCompoundDrawables(null,d,null,null);
        v.setTextColor(fg);GradientDrawable b=new GradientDrawable();b.setColor(bg);b.setCornerRadius(dp(16));v.setBackground(b);
        v.setAlpha(v.isEnabled()?1f:.45f);
    }
    /** "Tra 1,2 km: Fine deviazione" (same list as iOS and web), empty = nothing near. */
    void nextEvent(String text){boolean show=text!=null&&!text.isEmpty()&&spec.shows("event");nextEvent.setText(show?text:"");if((nextEvent.getVisibility()==VISIBLE)!=show)nextEvent.setVisibility(show?VISIBLE:GONE);}
    /** From sunset to sunrise at the place driven: dark panels and a veil over the map. */
    private void applyNight(){
        double[] p=lastFix!=null?new double[]{lastFix.getLatitude(),lastFix.getLongitude()}:session.route.points.length>0?session.route.points[0]:new double[]{45.4064,11.8768};
        night=SunClock.isNight(p[0],p[1],System.currentTimeMillis());
        if(shownNight!=null&&shownNight==night)return;
        shownNight=night;
        int panel=night?Color.rgb(22,27,38):Color.WHITE,text=night?Color.rgb(238,242,248):Color.rgb(15,23,42),muted=night?Color.rgb(166,176,192):Color.rgb(71,85,105);
        top.setBackground(background(spec.color("top",night,night?Color.BLACK:SLATE)));
        GradientDrawable chip=new GradientDrawable();chip.setColor(spec.color("event",night,night?Color.rgb(199,109,0):ORANGE));chip.setCornerRadius(dp(12));nextEvent.setBackground(chip);
        bottom.setBackground(background(panel));
        stopName.setTextColor(text);stopDistance.setTextColor(text);stopLabel.setTextColor(muted);status.setTextColor(muted);attribution.setTextColor(muted);
        GradientDrawable pill=new GradientDrawable();pill.setColor(panel);pill.setCornerRadius(dp(27));speedBox.setBackground(pill);speedNow.setTextColor(text);speedUnit.setTextColor(muted);
        north.setBackground(round(panel));center.setBackground(round(panel));center.setImageDrawable(new NavigationIcon("location",night?Color.rgb(96,165,250):Color.rgb(11,99,246)));
        soundButton.setImageDrawable(new NavigationIcon(session.voice?"sound":"muted",night?Color.rgb(96,165,250):Color.rgb(11,99,246)));
        GradientDrawable e=new GradientDrawable();e.setColor(night?Color.rgb(42,21,23):Color.WHITE);e.setCornerRadius(dp(14));e.setStroke(dp(2),night?Color.rgb(127,29,29):Color.rgb(241,180,180));
        end.setBackground(e);end.setTextColor(night?Color.rgb(252,165,165):Color.rgb(185,28,28));
        for(Big b:bigButtons)bigIcon(b.view,b.icon,b.main);stylePins();
        nightVeil.setVisibility(night?VISIBLE:GONE);
        if(swap!=null)styleSwap();
    }
    /** A dialog over the driving screen: the session, GPS and voice keep running. */
    /** Lines with a detour: "⇄ Percorso normale" / "⇄ Deviazione" next to Termina. */
    void setAlternative(org.json.JSONObject a){
        if(a==null||a.optString("button","").isEmpty())return;
        MainActivity c=(MainActivity)getContext();
        // A pill on the map under the instruction (top-right), same as iOS and web.
        if(swap==null){
            swap=button(c,"⇄  "+a.optString("button"),"Passa a: "+a.optString("button"),"nav-switch",c::requestRouteSwitch);
            swap.setAllCaps(false);swap.setTypeface(Typeface.DEFAULT_BOLD);swap.setTextSize(15);swap.setSingleLine(true);
            swap.setEllipsize(android.text.TextUtils.TruncateAt.END);swap.setPadding(dp(16),0,dp(16),0);swap.setElevation(dp(4));swap.setStateListAnimator(null);
            addView(swap,new LayoutParams(-2,dp(48)));
        }else{swap.setText("⇄  "+a.optString("button"));swap.setContentDescription("Passa a: "+a.optString("button"));}
        styleSwap();
        alternative=a;
    }
    private Button swap;
    private void styleSwap(){
        GradientDrawable d=new GradientDrawable();d.setColor(night?Color.rgb(22,27,38):Color.WHITE);d.setCornerRadius(dp(24));d.setStroke(dp(2),night?Color.rgb(199,109,0):ORANGE);
        swap.setBackground(d);swap.setTextColor(night?Color.rgb(255,179,92):Color.rgb(163,79,0));
    }
    private org.json.JSONObject alternative;
    private Button stopsButton;private LinearLayout header;private View spacer;private int nextStop;private double lastAlong;
    private void openStops(){
        MainActivity c=(MainActivity)getContext();NativeRoute r=session.route;int n=r.stops.length;
        ScrollView scroll=new ScrollView(c);LinearLayout list=column(c);list.setPadding(0,dp(4),0,dp(8));scroll.addView(list);
        android.app.AlertDialog[] dialog=new android.app.AlertDialog[1];View[] next=new View[1];
        // Every comune of the route, frazioni in brackets, wrapped over as many lines as needed.
        if(r.stopsSummary!=null&&!r.stopsSummary.isEmpty()){
            TextView route=label(c,r.stopsSummary,14,Color.rgb(100,116,139),true);route.setGravity(Gravity.CENTER_HORIZONTAL);
            route.setSingleLine(false);route.setMaxLines(Integer.MAX_VALUE);route.setEllipsize(null);route.setPadding(dp(18),dp(6),dp(18),dp(10));route.setTag("stops-summary");
            list.addView(route,new LinearLayout.LayoutParams(-1,-2));
        }
        int i=0;
        while(i<n){
            String town=r.stopTowns!=null?r.stopTowns[i]:"";int j=i;while(j<n&&(r.stopTowns!=null?r.stopTowns[j]:"").equals(town))j++;
            final int from=i,to=j;int count=to-from;boolean passed=to<=nextStop;
            LinearLayout head=new LinearLayout(c);head.setOrientation(LinearLayout.HORIZONTAL);head.setGravity(Gravity.CENTER_VERTICAL);head.setBackgroundColor(Color.rgb(246,248,251));head.setPadding(dp(18),dp(8),dp(18),dp(6));
            head.addView(label(c,(town.isEmpty()?"Fermate":town)+" · "+count+(count==1?" fermata":" fermate"),15,Color.BLACK,true),new LinearLayout.LayoutParams(0,-2,1));
            list.addView(head);
            LinearLayout rows=column(c);list.addView(rows);
            for(int k=from;k<to;k++){
                final int index=k;boolean done=k<nextStop;
                LinearLayout row=new LinearLayout(c);row.setOrientation(LinearLayout.HORIZONTAL);row.setGravity(Gravity.CENTER_VERTICAL);row.setMinimumHeight(dp(52));row.setPadding(dp(18),dp(6),dp(18),dp(6));
                TextView name=label(c,r.stops[k],16,done?Color.rgb(148,163,184):Color.BLACK,k==nextStop);name.setMaxLines(2);
                String left=done?"passata":(k==nextStop?"prossima · ":"")+metres(Math.max(0,r.offsets[k]-lastAlong));
                TextView dist=label(c,left,15,done?Color.rgb(148,163,184):Color.rgb(0,122,255),!done);
                row.addView(name,new LinearLayout.LayoutParams(0,-2,1));row.addView(dist);
                if(!done){ // bell: the voice reminds the driver to tell the passengers who asked
                    ImageButton[] bell={null};Runnable[] draw={null};LinearLayout line=row;int plain=k==nextStop?Color.rgb(238,244,255):Color.TRANSPARENT;
                    draw[0]=()->{boolean on=session.pins.on.contains(index);if(bell[0]!=null)line.removeView(bell[0]);bell[0]=WhereDialog.bell(c,on,false,r.stops[index]);bell[0].setTag("bell-"+index);
                        bell[0].setOnClickListener(v->{session.pins.toggle(index);showPins();draw[0].run();});
                        LinearLayout.LayoutParams bp2=new LinearLayout.LayoutParams(dp(50),dp(48));bp2.setMargins(dp(8),0,0,0);line.addView(bell[0],bp2);line.setBackgroundColor(on?Color.rgb(255,247,224):plain);};
                    draw[0].run();row.setPadding(dp(18),dp(2),dp(10),dp(2));
                }
                if(k==nextStop)next[0]=row;
                row.setTag("stop-"+k);row.setClickable(true);
                row.setOnClickListener(v->{if(dialog[0]!=null)dialog[0].dismiss();focusStop(index);});
                rows.addView(row);
            }
            if(passed){
                rows.setVisibility(GONE);
                TextView more=label(c,count+(count==1?" fermata passata · Mostra":" fermate passate · Mostra"),14,Color.rgb(0,122,255),true);
                more.setPadding(dp(18),dp(12),dp(18),dp(12));more.setMinHeight(dp(48));more.setClickable(true);
                more.setOnClickListener(v->{rows.setVisibility(VISIBLE);more.setVisibility(GONE);});
                list.addView(more,list.indexOfChild(rows));
            }
            i=to;
        }
        TextView foot=label(c,spec.text("stops.foot","Tocca la campanella per farti avvisare a quella fermata"),12,Color.GRAY,false);foot.setPadding(dp(18),dp(10),dp(18),dp(4));list.addView(foot);
        dialog[0]=new android.app.AlertDialog.Builder(c).setTitle(spec.text("stops.title","Fermate")).setView(scroll).setNegativeButton(spec.text("close","Chiudi"),null).create();
        dialog[0].show();
        if(next[0]!=null)scroll.post(()->scroll.scrollTo(0,Math.max(0,((View)next[0].getParent()).getTop()+next[0].getTop()-scroll.getHeight()/2)));
    }
    // ---- Passengers: bells on the stops and "Dove va?" ----
    private TextView pinChip,pinNotice;private LinearLayout pinAlert;private WhereDialog whereDialog;private View pickBar;
    private void stylePins(){
        int fg=night?0xffffd479:0xff6b3a05;GradientDrawable b=new GradientDrawable();b.setColor(night?0xff3a2c0c:0xfffff3cd);b.setCornerRadius(dp(12));
        pinChip.setBackground(b);pinChip.setTextColor(fg);NavigationIcon d=new NavigationIcon("bell-on",fg);d.setBounds(0,0,dp(19),dp(19));pinChip.setCompoundDrawables(d,null,null,null);
    }
    /** Yellow notice near the stop; before that, a line in the stop panel. */
    void showPins(){
        StopPins pins=session.pins;NativeRoute r=session.route;
        Integer first=pins.on.ceiling(session.stopIndex);boolean chip=first!=null&&first!=pins.alert&&first<r.stops.length;
        if(chip)pinChip.setText("Avviso a "+r.stops[first]+" · fra "+metres(Math.max(0,r.offsets[first]-session.along)));
        pinChip.setVisibility(chip?VISIBLE:GONE);
        if(pins.alert<0){if(pinAlert!=null){removeView(pinAlert);pinAlert=null;}return;}
        if(pinAlert==null){
            MainActivity c=(MainActivity)getContext();pinAlert=new LinearLayout(c);pinAlert.setGravity(Gravity.CENTER_VERTICAL);pinAlert.setPadding(dp(14),dp(10),dp(12),dp(10));pinAlert.setTag("nav-pin-alert");
            GradientDrawable b=new GradientDrawable();b.setColor(0xffffc72e);b.setCornerRadius(dp(22));pinAlert.setBackground(b);pinAlert.setElevation(dp(8));
            ImageView icon=new ImageView(c);icon.setImageDrawable(new NavigationIcon("bell-on",0xff231500));pinAlert.addView(icon,new LinearLayout.LayoutParams(dp(32),dp(32)));
            LinearLayout texts=column(c);TextView head=label(c,spec.text("pins.title","Avvisa i passeggeri"),19,0xff231500,true);head.setPadding(0,0,0,0);texts.addView(head);
            pinNotice=label(c,"",15,0xff231500,true);pinNotice.setPadding(0,dp(2),0,0);pinNotice.setMaxLines(2);texts.addView(pinNotice);
            LinearLayout.LayoutParams tp=new LinearLayout.LayoutParams(0,-2,1);tp.setMargins(dp(10),0,dp(10),0);pinAlert.addView(texts,tp);
            Button done=new Button(c);done.setText(spec.text("pins.done","Fatto"));done.setAllCaps(false);done.setTextSize(16);done.setTypeface(Typeface.DEFAULT_BOLD);done.setTextColor(Color.WHITE);done.setStateListAnimator(null);done.setTag("nav-pin-done");
            GradientDrawable db=new GradientDrawable();db.setColor(0xff231500);db.setCornerRadius(dp(14));done.setBackground(db);done.setMinWidth(dp(76));done.setMinimumWidth(dp(76));
            done.setOnClickListener(v->{if(pins.alert>=0)pins.toggle(pins.alert);showPins();});pinAlert.addView(done,new LinearLayout.LayoutParams(-2,dp(52)));
            pinAlert.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_ASSERTIVE);
            LayoutParams lp=new LayoutParams(-1,-2,Gravity.TOP|Gravity.LEFT);lp.setMargins(dp(12),0,dp(12),0);addView(pinAlert,lp);
        }
        pinNotice.setText(pins.notice(r.stops));
    }
    private void openWhere(){
        MainActivity c=(MainActivity)getContext();
        if(whereDialog!=null)whereDialog.dismiss();
        whereDialog=new WhereDialog(c,new WhereDialog.Host(){
            public void ask(int seq,String act,String query){
                try{c.send("doveVa",new org.json.JSONObject().put("seq",seq).put("act",act).put("q",query).put("along",session.along).put("stop",session.stopIndex)
                    .put("delay",stopDelay==null?0:stopDelay).put("pins",new org.json.JSONArray(session.pins.on)));}catch(org.json.JSONException ignored){}
            }
            public boolean pinned(int stop){return session.pins.on.contains(stop);}
            public void togglePin(int stop){if(stop<0||stop>=session.route.stops.length)return;session.pins.toggle(stop);showPins();}
            public void showOnMap(double lat,double lng){following=false;nativeMap.showStop(new double[]{lat,lng});status.setText(spec.text("drive.stopOnMap","Fermata sulla mappa · tocca la freccia per tornare alla tua posizione"));}
            public void pickOnMap(){pickOnTheMap(c);}
            public void dictate(){c.dictate();}
        },night);
        whereDialog.open();
    }
    private void pickOnTheMap(MainActivity c){
        whereDialog.hide();following=false;top.setVisibility(INVISIBLE);bottom.setVisibility(INVISIBLE);
        LinearLayout bar=new LinearLayout(c);bar.setGravity(Gravity.CENTER_VERTICAL);bar.setPadding(dp(18),dp(8),dp(10),dp(8));bar.setTag("nav-pick");bar.setElevation(dp(8));
        GradientDrawable b=new GradientDrawable();b.setColor(Color.rgb(11,99,246));b.setCornerRadius(dp(18));bar.setBackground(b);
        bar.addView(label(c,spec.text("pick.title","Tocca il punto sulla mappa"),17,Color.WHITE,true),new LinearLayout.LayoutParams(0,-2,1));
        Button no=button(c,spec.text("pick.cancel","Annulla"),spec.text("pick.cancel","Annulla"),"nav-pick-cancel",()->endPick(null));GradientDrawable w=new GradientDrawable();w.setColor(Color.WHITE);w.setCornerRadius(dp(12));no.setBackground(w);no.setPadding(dp(14),0,dp(14),0);bar.addView(no,new LinearLayout.LayoutParams(-2,dp(48)));
        LayoutParams lp=new LayoutParams(-1,-2,Gravity.TOP);lp.setMargins(dp(12),dp(8),dp(12),0);addView(bar,lp);pickBar=bar;
        nativeMap.onPick=this::endPick;
    }
    private void endPick(double[] point){
        nativeMap.onPick=null;if(pickBar!=null){removeView(pickBar);pickBar=null;}
        top.setVisibility(VISIBLE);bottom.setVisibility(VISIBLE);following=true;
        if(whereDialog!=null)whereDialog.picked(point);
    }
    void whereAnswer(int seq,org.json.JSONObject view){if(whereDialog!=null)whereDialog.show(seq,view);}
    void whereSpoken(String text){if(whereDialog!=null)whereDialog.spoken(text);}
    void dismissWhere(){if(whereDialog!=null)whereDialog.dismiss();whereDialog=null;}
    /** The stop from the list on the map; the location button goes back to following the bus. */
    private void focusStop(int index){
        NativeRoute r=session.route;if(index<0||index>=r.stopCoordinates.length)return;
        following=false;nativeMap.showStop(r.stopCoordinates[index]);
        status.setText(spec.text("drive.stopOnMap","Fermata sulla mappa · tocca la freccia per tornare alla tua posizione"));
    }
    /** Near the point where detour and normal GPX part: which one to follow (no answer: stays). */
    void askAlternative(){askAlternative(null);}
    /** One of the questions of a trip with two detours (q), or the only one (null). */
    /** Detour question: a compact banner under the instruction card, not a dialog over the map.
     *  With no answer it goes away by itself after 20 s and nothing changes (same as iOS and web). */
    static final int QUESTION_MS=20000;
    private LinearLayout question;
    void askAlternative(org.json.JSONObject q){
        org.json.JSONObject a=q!=null?q:alternative;if(a==null||!isAttachedToWindow())return;
        final Object part=q!=null&&q.has("part")&&!q.isNull("part")?q.opt("part"):null;
        // A plan event (web layer, same list as iOS): "post" is its message for the web layer,
        // "ask": false means spoken only.
        final org.json.JSONObject post=q!=null?q.optJSONObject("post"):null;
        final MainActivity c=(MainActivity)getContext();
        if(q!=null&&!q.optBoolean("ask",true)){if(post!=null)c.postEvent(post);return;}
        closeQuestion();
        final LinearLayout box=new LinearLayout(c);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(dp(12),dp(10),dp(12),dp(8));
        android.graphics.drawable.GradientDrawable bg=new android.graphics.drawable.GradientDrawable();bg.setColor(Color.WHITE);bg.setCornerRadius(dp(18));bg.setStroke(dp(2),Color.rgb(255,140,0));
        box.setBackground(bg);box.setElevation(dp(8));box.setTag("detour-question");
        TextView head=label(c,a.optString("title","Deviazione"),15,Color.rgb(163,79,0),true);box.addView(head);
        TextView text=label(c,a.optString("question",""),16,Color.rgb(15,23,42),true);text.setMaxLines(2);text.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams tl=new LinearLayout.LayoutParams(-1,-2);tl.setMargins(0,dp(2),0,dp(8));box.addView(text,tl);
        LinearLayout row=new LinearLayout(c);row.setOrientation(LinearLayout.HORIZONTAL);
        Button stay=new Button(c);stay.setText(a.optString("stay","Resta"));stay.setAllCaps(false);stay.setTypeface(Typeface.DEFAULT_BOLD);stay.setTextSize(15);stay.setSingleLine(true);
        android.graphics.drawable.GradientDrawable sb=new android.graphics.drawable.GradientDrawable();sb.setColor(Color.rgb(238,242,247));sb.setCornerRadius(dp(12));stay.setBackground(sb);stay.setTextColor(Color.rgb(15,23,42));
        Button change=new Button(c);change.setText(a.optString("change","Cambia"));change.setAllCaps(false);change.setTypeface(Typeface.DEFAULT_BOLD);change.setTextSize(15);change.setSingleLine(true);
        android.graphics.drawable.GradientDrawable cb=new android.graphics.drawable.GradientDrawable();cb.setColor(Color.rgb(194,65,12));cb.setCornerRadius(dp(12));change.setBackground(cb);change.setTextColor(Color.WHITE);
        LinearLayout.LayoutParams bl=new LinearLayout.LayoutParams(0,dp(48),1);bl.setMargins(0,0,dp(4),0);row.addView(stay,bl);
        LinearLayout.LayoutParams cl=new LinearLayout.LayoutParams(0,dp(48),1);cl.setMargins(dp(4),0,0,0);if(!"".equals(a.opt("change")))row.addView(change,cl);
        box.addView(row);
        final View bar=new View(c);bar.setBackgroundColor(Color.rgb(255,140,0));
        LinearLayout.LayoutParams pl=new LinearLayout.LayoutParams(-1,dp(3));pl.setMargins(0,dp(8),0,0);box.addView(bar,pl);
        stay.setOnClickListener(v->closeQuestion());
        change.setOnClickListener(v->{closeQuestion();if(post!=null)c.postEvent(post);else c.requestRouteSwitch(part);});
        LayoutParams lp=new LayoutParams(-1,-2,Gravity.TOP|Gravity.LEFT);lp.setMargins(dp(12),0,dp(12),0);
        question=box;addView(box,lp);
        bar.setPivotX(0);bar.animate().scaleX(0).setDuration(QUESTION_MS).setInterpolator(new android.view.animation.LinearInterpolator()).start();
        try{performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);}catch(RuntimeException ignored){}
        postDelayed(()->{if(question==box)closeQuestion();},QUESTION_MS);
    }
    private android.app.AlertDialog ending;
    /** "Termina corsa" and the Back key: the same question. */
    void confirmEnd(){
        if(ending!=null&&ending.isShowing())return;
        MainActivity c=(MainActivity)getContext();
        ending=new android.app.AlertDialog.Builder(c).setTitle(spec.text("end.title","Terminare la corsa?")).setMessage(spec.text("end.text","La navigazione si chiude e torni alle linee."))
            .setNegativeButton(spec.text("end.no","Continua la guida"),null).setPositiveButton(spec.text("drive.end","Termina corsa"),(d,w)->c.endNavigation()).show();
    }
    boolean askingEnd(){return ending!=null&&ending.isShowing();}
    void dismissEnd(){if(ending!=null)ending.dismiss();ending=null;}
    void closeQuestion(){if(question!=null){removeView(question);question=null;}}
    Location currentFix(){return lastFix;}
    private void openTickets(MainActivity c){
        if(tickets!=null&&tickets.isShowing())return;
        tickets=new TicketDialog(c,session.route.tickets);
        if(lastFix!=null)tickets.suggestBoarding(lastFix.getLatitude(),lastFix.getLongitude());
        tickets.show();
    }
    void dismissTickets(){if(tickets!=null)tickets.dismiss();tickets=null;}
    boolean ticketsShowing(){return tickets!=null&&tickets.isShowing();}

    @Override protected void onMeasure(int widthSpec,int heightSpec){
        int width=MeasureSpec.getSize(widthSpec),height=MeasureSpec.getSize(heightSpec);
        landscape=width>height;
        int column=landscape?Math.min(dp(280),Math.max(dp(210),Math.round(width*.38f))):LayoutParams.MATCH_PARENT;
        if(pinAlert!=null){LayoutParams pp=(LayoutParams)pinAlert.getLayoutParams();pp.width=landscape?column:LayoutParams.MATCH_PARENT;}
        if(question!=null){LayoutParams qp=(LayoutParams)question.getLayoutParams();qp.width=landscape?column:LayoutParams.MATCH_PARENT;}
        if(swap!=null){swap.setMaxWidth(Math.round((landscape?width-column-dp(36):width*.62f)));}
        // Narrow panel column in landscape: no attribution line, "Termina corsa" takes the rest
        // of the row (and shortens its text) instead of being cut at the panel edge.
        attribution.setVisibility(landscape?GONE:VISIBLE);
        LinearLayout.LayoutParams ep=(LinearLayout.LayoutParams)end.getLayoutParams();
        int ew=landscape?0:LinearLayout.LayoutParams.WRAP_CONTENT;float wt=landscape?1:0;
        if(ep.width!=ew||ep.weight!=wt){ep.width=ew;ep.weight=wt;ep.setMargins(landscape?dp(6):0,0,0,0);end.setLayoutParams(ep);}
        end.setEllipsize(android.text.TextUtils.TruncateAt.END);
        for(LinearLayout panel:new LinearLayout[]{top,bottom}){
            LayoutParams params=(LayoutParams)panel.getLayoutParams();
            params.width=column;
            params.gravity=(panel==top?Gravity.TOP:Gravity.BOTTOM)|Gravity.LEFT;
        }
        int budget=Math.max(dp(144),height-dp(landscape?24:76));
        int topHeight=Math.max(dp(72),Math.round(budget*.42f));
        topText.setLimit(Math.max(dp(48),topHeight-dp(24)-(nextEvent.getVisibility()==VISIBLE?dp(60):0)));
        // the stop panel keeps room for the three big buttons and the bottom row
        bottomText.setLimit(Math.max(0,budget-topHeight-dp(150)));
        super.onMeasure(widthSpec,heightSpec);
    }

    @Override protected void onLayout(boolean changed,int l,int t,int r,int b){
        super.onLayout(changed,l,t,r,b);
        if(question!=null){int qt=top.getBottom()+dp(8);question.layout(top.getLeft(),qt,top.getRight(),qt+question.getMeasuredHeight());}
        if(pinAlert!=null){int pt=(question!=null?question.getBottom():top.getBottom())+dp(8);pinAlert.layout(top.getLeft(),pt,top.getRight(),pt+pinAlert.getMeasuredHeight());}
        int controlsBottom=landscape?getHeight()-dp(12):bottom.getTop()-dp(8);
        int right=getWidth()-dp(12), buttonSize=dp(48);
        // Right: north, and "centre on GPS" beside it; left (beside the panel column in
        // landscape): speed limit and current speed, centred on the same row.
        north.layout(right-buttonSize,controlsBottom-buttonSize,right,controlsBottom);
        int centerRight=right-buttonSize-dp(10);
        center.layout(centerRight-buttonSize,controlsBottom-buttonSize,centerRight,controlsBottom);
        int ticketLeft=landscape?top.getRight()+dp(12):dp(12);
        int boxH=speedBox.getMeasuredHeight(),boxW=speedBox.getMeasuredWidth(),rowMid=controlsBottom-buttonSize/2;
        speedBox.layout(ticketLeft,rowMid-boxH/2,ticketLeft+boxW,rowMid-boxH/2+boxH);
        if(swap!=null){int st=landscape?dp(8):top.getBottom()+dp(10),sw=swap.getMeasuredWidth();swap.layout(right-sw,st,right,st+swap.getMeasuredHeight());}
        int leftInset=landscape?top.getRight()+dp(8):dp(8);
        int topInset=landscape?dp(8):top.getBottom()+dp(8);
        int bottomInset=landscape?dp(8):getHeight()-bottom.getTop()+dp(8);
        int visibleHeight=Math.max(0,getHeight()-topInset-bottomInset);
        // The camera target sits in the middle of the padded area: a top padding of
        // half the free height puts the vehicle at 75 % of it, showing more road ahead.
        int paddedTop=topInset+Math.round(visibleHeight*(2*POSITION_ANCHOR-1)),rightInset=dp(8);
        boolean viewportChanged=followPadding[0]!=leftInset||followPadding[1]!=paddedTop
                ||followPadding[2]!=rightInset||followPadding[3]!=bottomInset;
        followPadding[0]=leftInset;followPadding[1]=paddedTop;
        followPadding[2]=rightInset;followPadding[3]=bottomInset;
        nativeMap.setInsets(leftInset,topInset,rightInset,bottomInset,speedBox.getVisibility()==VISIBLE?Math.max(leftInset,ticketLeft+speedBox.getMeasuredWidth()+dp(6)):leftInset);
        if(viewportChanged&&following&&lastFix!=null)location(lastFix,session.matched,session.along);
    }

    void message(String text){status.setText(text);}
    void progress(double along,int stop,boolean reliable,double deviation){
        // Driven part faint, part to drive on top: a line passing twice on the same road stays readable.
        if(reliable&&Math.abs(along-splitAlong)>=15){
            double[] d=session.tracker.distances;double at=Math.max(0,Math.min(session.tracker.total(),along));
            int i=1;while(i<d.length-1&&d[i]<at)i++;
            nativeMap.split(at>0?i:0,session.tracker.coordinate(at));splitAlong=at;
            // Arrows of the fork just ahead only, never on the driven part.
            nativeMap.arrows(RouteArrows.visible(session.route.arrows,at));
        }
        int limit = reliable && lastFix != null && lastFix.hasAccuracy()
                ? session.route.speedLimit(along,lastFix.getAccuracy(),deviation,shownSpeedLimit) : 0;
        shownSpeedLimit = limit;
        speedSign.setVisibility(limit > 0 && spec.shows("limit") ? VISIBLE : GONE);
        updateSpeedBox();
        speedSign.setText(limit > 0 ? Integer.toString(limit) : "");
        speedSign.setContentDescription(limit > 0 ? "Limite di velocità " + limit + " chilometri orari" : null);
        String roadDetails = "";
        if (reliable && deviation < 45) {
            int index = session.route.nextCamera(along, 350, java.util.Collections.emptySet());
            if (index >= 0) {
                NativeRoute.Camera camera = session.route.cameras.get(index);
                roadDetails = camera.title + " · " + metres(camera.at - along);
            }
        }
        roadStatus.setText(roadDetails);
        roadStatus.setVisibility(roadDetails.isEmpty() ? GONE : VISIBLE);
        if(!reliable){distance.setText(spec.text("drive.suspended","Annunci sospesi"));instruction.setText(deviation>85?spec.text("drive.offRoute","Fuori dal percorso ufficiale"):spec.text("drive.checkGps","Verifica posizione GPS"));symbol.setImageDrawable(new NavigationIcon("warning",Color.WHITE));return;}
        NativeRoute.Turn next=session.route.nextTurn(along);if(next!=null){distance.setText(metres(Math.max(0,next.at-along)));instruction.setText(next.text);symbol.setImageDrawable(new NavigationIcon("roundabout".equals(next.kind)?"roundabout":"sinistra".equals(next.side)?"left":"right",Color.WHITE));}
        else{boolean covered=session.route.covered(along,along);distance.setText(covered?metres(session.tracker.total()-along):spec.text("drive.uncovered","Tratto non coperto"));instruction.setText(covered?spec.text("drive.followGpx","Segui il GPX ufficiale"):spec.text("drive.noGuidance","Manovre non disponibili qui: segui il GPX ufficiale"));symbol.setImageDrawable(new NavigationIcon("forward",Color.WHITE));}
        nextStop=stop;lastAlong=along;
        // Deviation from the timetable: measured when a stop is passed, real GPS only.
        Integer[] times=session.route.stopTimes;
        if(session.demo)stopDelay=null;
        else if(stop>lastStop&&lastStop>=0&&times!=null&&stop-1<times.length&&times[stop-1]!=null)stopDelay=StopClock.difference(StopClock.secondsOfDay(),times[stop-1]);
        // Departure from the first stop (capolinea): the first measure of the deviation.
        if(!departureMeasured&&!session.demo&&stopDelay==null&&session.route.offsets.length>0&&session.route.offsets[0]<=50&&along>session.route.offsets[0]+35&&times!=null&&times.length>0&&times[0]!=null)
            stopDelay=StopClock.difference(StopClock.secondsOfDay(),times[0]);
        if(session.route.offsets.length>0&&along>session.route.offsets[0]+35)departureMeasured=true;
        lastStop=stop;
        if(stop<session.route.stops.length){stopName.setText(session.route.stops[stop]);stopDistance.setText(metres(Math.max(0,session.route.offsets[stop]-along)));
            if(times!=null&&stop<times.length&&times[stop]!=null){String[] t=StopClock.text(times[stop],stopDelay);stopTime.setText(t[0]);stopTime.setVisibility(spec.shows("stopTime")?VISIBLE:GONE);
                // On time green, late red, early orange.
                stopTime.setTextColor("late".equals(t[1])?spec.color("late",night,night?Color.rgb(248,113,113):Color.rgb(200,30,30)):"early".equals(t[1])?spec.color("early",night,night?Color.rgb(251,171,60):Color.rgb(191,80,0)):"ok".equals(t[1])?spec.color("onTime",night,night?Color.rgb(74,222,128):Color.rgb(21,128,61)):(night?Color.rgb(166,176,192):Color.rgb(71,85,105)));}
            else stopTime.setVisibility(GONE);}
        else{stopName.setText(session.route.stops.length==0?spec.text("drive.onlyGpx","Solo percorso GPX"):spec.text("drive.terminus","Capolinea raggiunto"));stopDistance.setText(metres(Math.max(0,session.tracker.total()-along))+" "+spec.text("drive.toEnd","al termine"));stopTime.setVisibility(GONE);}
    }
    private double splitAlong=-1;
    private double cameraPitch=55;
    static double maneuverPitch(java.util.List<NativeRoute.Turn> turns,double along){
        double pitch=55;
        for(NativeRoute.Turn t:turns){
            double after="roundabout".equals(t.kind)?70:35,ahead=t.at-along;
            if(ahead>220||ahead<-after)continue;
            pitch=Math.min(pitch,ahead<=60?0:(ahead-60)/160*55);
        }
        return pitch;
    }
    private void updateSpeedBox(){
        boolean any=speedSign.getVisibility()==VISIBLE||speedTextBox.getVisibility()==VISIBLE;
        if((speedBox.getVisibility()==VISIBLE)!=any){speedBox.setVisibility(any?VISIBLE:GONE);requestLayout();}
    }
    /** Position from the network while the GPS is starting: only a dot on the map. */
    void roughLocation(Location p){
        if(lastFix!=null)return;
        nativeMap.location(p.getLatitude(),p.getLongitude());message("Posizione approssimativa · in attesa del GPS");
        if(following&&nativeMap.map!=null&&!nativeMap.background)nativeMap.map.moveCamera(CameraUpdateFactory.newLatLngZoom(new LatLng(p.getLatitude(),p.getLongitude()),14));
    }
    void location(Location p,boolean reliable,double along){lastFix=p;
        if(p.hasSpeed()){speedNow.setText(Integer.toString(Math.round(p.getSpeed()*3.6f)));speedNow.setContentDescription("Velocità "+Math.round(p.getSpeed()*3.6f)+" chilometri orari");speedTextBox.setVisibility(spec.shows("speed")?VISIBLE:GONE);}
        else speedTextBox.setVisibility(GONE);
        updateSpeedBox();applyNight();
        // Direction of travel: route bearing while matched, otherwise the GPS course.
        if(reliable){double[] a=session.tracker.coordinate(along),b=session.tracker.coordinate(along+40);double r=Math.PI/180,d=(b[1]-a[1])*r;if(GPXTracker.metres(a,b)>10)heading=Math.atan2(Math.sin(d)*Math.cos(b[0]*r),Math.cos(a[0]*r)*Math.sin(b[0]*r)-Math.sin(a[0]*r)*Math.cos(b[0]*r)*Math.cos(d))/r;}
        else if(p.hasBearing()&&p.getSpeed()>3)heading=p.getBearing();
        nativeMap.location(p.getLatitude(),p.getLongitude(),heading);
        if(!following||nativeMap.map==null||nativeMap.background)return;
        // Near a turn or a roundabout the map goes flat (55° to 0°, 2D) and zooms out a little
        // (17 to 16.4) to keep the road ahead in view, as on iOS; the bearing still follows the road.
        double target=reliable?maneuverPitch(session.route.turns,along):cameraPitch;
        cameraPitch+=Math.max(-9,Math.min(5,target-cameraPitch));
        nativeMap.map.moveCamera(CameraUpdateFactory.newCameraPosition(new CameraPosition.Builder().target(new LatLng(p.getLatitude(),p.getLongitude())).zoom(17-(55-cameraPitch)*0.011).tilt(cameraPitch).bearing(heading).padding(followPadding.clone()).build()));
    }
    private String metres(double value){return DistanceText.display(value);}
    private LinearLayout column(Context c){LinearLayout v=new LinearLayout(c);v.setOrientation(LinearLayout.VERTICAL);return v;}
    private LinearLayout card(Context c,int color){LinearLayout v=new LinearLayout(c);v.setPadding(dp(12),dp(12),dp(12),dp(12));v.setBackground(background(color));v.setElevation(dp(5));return v;}
    private GradientDrawable background(int color){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(24));return d;}
    private TextView label(Context c,String text,float sp,int color,boolean bold){TextView v=new TextView(c);v.setText(text);v.setTextSize(sp);v.setTextColor(color);if(bold)v.setTypeface(Typeface.DEFAULT,Typeface.BOLD);v.setPadding(0,dp(3),0,dp(3));return v;}
    private ImageButton iconButton(Context c,String kind,int color,String description,String tag,Runnable action){ImageButton v=new ImageButton(c);v.setImageDrawable(new NavigationIcon(kind,color));v.setScaleType(ImageView.ScaleType.FIT_CENTER);v.setPadding(dp(12),dp(12),dp(12),dp(12));v.setContentDescription(description);v.setTag(tag);v.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x33007aff),null,background(Color.WHITE)));if(action!=null)v.setOnClickListener(x->action.run());return v;}
    private Button button(Context c,String text,String description,String tag,Runnable action){Button v=new Button(c);v.setText(text);v.setTextSize(16);v.setTextColor(Color.rgb(0,122,255));v.setMinWidth(dp(48));v.setMinimumWidth(dp(48));v.setMinimumHeight(dp(48));v.setPadding(dp(4),0,dp(4),0);v.setAllCaps(false);v.setBackgroundColor(Color.TRANSPARENT);v.setContentDescription(description);v.setTag(tag);if(action!=null)v.setOnClickListener(x->action.run());return v;}
    private int dp(float n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private static final class BoundedScroll extends ScrollView {int limit=400;void setLimit(int value){if(limit!=value){limit=value;forceLayout();}} BoundedScroll(Context c){super(c);setFillViewport(false);} @Override protected void onMeasure(int w,int h){super.onMeasure(w,MeasureSpec.makeMeasureSpec(limit,MeasureSpec.AT_MOST));}}
}
