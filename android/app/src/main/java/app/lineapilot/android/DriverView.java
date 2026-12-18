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
    final TextView distance,instruction,stopName,stopDistance,status;final ImageView symbol;
    private final TextView roadStatus,speedSign;
    private final ImageButton north;
    private LinearLayout controls;
    private TextView routeInfo;
    /** "408 MIRANO · Corsia 5": route indicator and bay next to "PROSSIMA FERMATA". */
    void setRouteInfo(String text){if(routeInfo==null)return;boolean show=text!=null&&!text.isEmpty();routeInfo.setText(show?text:"");routeInfo.setVisibility(show?View.VISIBLE:View.GONE);}
    /** Bottom-left, mirroring the speed sign: on-board ticket calculator (null without data). */
    private final ImageButton ticket;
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
        top=card(c,Color.rgb(20,57,40));top.setOrientation(LinearLayout.HORIZONTAL);top.setGravity(Gravity.CENTER_VERTICAL);
        symbol=new ImageView(c);symbol.setImageDrawable(new NavigationIcon("forward",Color.WHITE));symbol.setScaleType(ImageView.ScaleType.FIT_CENTER);top.addView(symbol,new LinearLayout.LayoutParams(dp(36),dp(48)));
        topText=new BoundedScroll(c);LinearLayout texts=column(c);distance=label(c,"Attesa GPS",36,Color.WHITE,true);distance.setMaxLines(1);distance.setEllipsize(android.text.TextUtils.TruncateAt.END);instruction=label(c,"Segui il percorso ufficiale",25,Color.WHITE,true);instruction.setMaxLines(3);instruction.setEllipsize(android.text.TextUtils.TruncateAt.END);texts.addView(distance);texts.addView(instruction);topText.addView(texts);
        LinearLayout.LayoutParams tf=new LinearLayout.LayoutParams(0,-2,1);tf.setMargins(dp(10),0,dp(8),0);top.addView(topText,tf);
        ImageButton repeat=iconButton(c,"repeat",Color.WHITE,"Ripeti indicazione","nav-repeat",()->s.repeat());top.addView(repeat,new LinearLayout.LayoutParams(dp(48),dp(48)));
        LayoutParams tp=new LayoutParams(-1,-2,Gravity.TOP);tp.setMargins(dp(12),dp(8),dp(12),0);addView(top,tp);
        bottom=card(c,Color.rgb(250,250,252));bottom.setOrientation(LinearLayout.VERTICAL);bottomText=new BoundedScroll(c);
        LinearLayout info=column(c);header=new LinearLayout(c);header.setOrientation(LinearLayout.HORIZONTAL);header.setGravity(Gravity.CENTER_VERTICAL);header.addView(label(c,"PROSSIMA FERMATA",12,Color.GRAY,true));routeInfo=label(c,"",13,Color.rgb(0,122,255),true);routeInfo.setGravity(Gravity.END);routeInfo.setSingleLine(true);routeInfo.setEllipsize(android.text.TextUtils.TruncateAt.END);routeInfo.setVisibility(View.GONE);LinearLayout.LayoutParams rip=new LinearLayout.LayoutParams(0,-2,1);rip.setMargins(dp(8),0,0,0);header.addView(routeInfo,rip);info.addView(header);stopName=label(c,s.route.stops.length>0?s.route.stops[0]:"Solo percorso GPX",24,Color.BLACK,true);stopName.setMaxLines(2);stopName.setEllipsize(android.text.TextUtils.TruncateAt.END);info.addView(stopName);
        stopDistance=label(c,"",19,Color.rgb(0,122,255),true);info.addView(stopDistance);
        roadStatus=label(c,"",13,Color.DKGRAY,true);
        roadStatus.setMaxLines(2);
        roadStatus.setVisibility(GONE);
        info.addView(roadStatus);
        status=label(c,"GPX ufficiale · GPS in primo piano",13,Color.DKGRAY,false);status.setMaxLines(2);info.addView(status);info.addView(label(c,"GPX Academy · manovre © OpenStreetMap contributors",10,Color.GRAY,false));
        bottomText.addView(info);bottom.addView(bottomText,new LinearLayout.LayoutParams(-1,-2));
        controls=new LinearLayout(c);controls.setGravity(Gravity.CENTER_VERTICAL);controls.setPadding(0,dp(8),0,0);
        Button end=button(c,"Termina","Termina navigazione","nav-end",c::endNavigation);end.setTextColor(Color.rgb(235,60,60));controls.addView(end,new LinearLayout.LayoutParams(-2,dp(48)));
        // "Fermate": all the stops of the trip grouped by town; a tap shows the stop on the map.
        if(s.route.stops.length>1){
            stopsButton=button(c,"☰ Fermate","Elenco fermate","nav-stops",this::openStops);
            stopsButton.setTextColor(Color.rgb(0,122,255));stopsButton.setAllCaps(false);stopsButton.setTypeface(Typeface.DEFAULT_BOLD);stopsButton.setTextSize(17);stopsButton.setBackground(null);stopsButton.setSingleLine(true);stopsButton.setPadding(dp(10),0,dp(10),0);
            LinearLayout.LayoutParams sl=new LinearLayout.LayoutParams(-2,dp(48));sl.setMargins(dp(4),0,0,0);controls.addView(stopsButton,sl);
        }
        spacer=new View(c);controls.addView(spacer,new LinearLayout.LayoutParams(0,1,1));
        ImageButton sound=iconButton(c,s.voice?"sound":"muted",Color.rgb(0,122,255),"Attiva o disattiva annunci","nav-sound",null);sound.setOnClickListener(v->{s.voice=!s.voice;if(!s.voice)c.stopNativeSpeech();sound.setImageDrawable(new NavigationIcon(s.voice?"sound":"muted",Color.rgb(0,122,255)));});controls.addView(sound,new LinearLayout.LayoutParams(dp(48),dp(48)));
        ImageButton center=iconButton(c,"location",Color.rgb(0,122,255),"Centra GPS","nav-center",()->{following=true;nativeMap.showStop(null);if(lastFix!=null)location(lastFix,session.matched,session.along);else nativeMap.fitRoute();});controls.addView(center,new LinearLayout.LayoutParams(dp(48),dp(48)));bottom.addView(controls);
        LayoutParams bp=new LayoutParams(-1,-2,Gravity.BOTTOM);bp.setMargins(dp(12),0,dp(12),dp(8));addView(bottom,bp);
        north=iconButton(c,"north",Color.DKGRAY,"Orienta a nord","nav-north",()->{if(nativeMap.map!=null)nativeMap.map.animateCamera(CameraUpdateFactory.bearingTo(0));following=false;});
        north.setBackground(background(Color.WHITE));
        addView(north,new LayoutParams(dp(48),dp(48)));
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
        speedSign.setVisibility(INVISIBLE);
        speedSign.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        addView(speedSign,new LayoutParams(dp(46),dp(46)));
        if(s.route.tickets!=null){
            ticket=iconButton(c,"calculator",Color.rgb(11,110,79),"Calcola biglietto a bordo","nav-ticket",null);
            // 48 dp touch target (Android minimum) around a 46 dp disc, the size of the speed sign.
            ticket.setPadding(dp(11),dp(11),dp(11),dp(11));
            GradientDrawable round=new GradientDrawable();round.setShape(GradientDrawable.OVAL);round.setColor(Color.WHITE);
            android.graphics.drawable.InsetDrawable disc=new android.graphics.drawable.InsetDrawable(round,dp(1));
            ticket.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x330b6e4f),disc,null));
            ticket.setElevation(dp(4));
            ticket.setOnClickListener(v->openTickets(c));
            addView(ticket,new LayoutParams(dp(48),dp(48)));
        }else ticket=null;
    }

    /** A dialog over the driving screen: the session, GPS and voice keep running. */
    /** Lines with a detour: "⇄ Percorso normale" / "⇄ Deviazione" next to Termina. */
    void setAlternative(org.json.JSONObject a){
        if(a==null||a.optString("button","").isEmpty())return;
        MainActivity c=(MainActivity)getContext();
        Button swap=button(c,"⇄ "+a.optString("button"),"Passa a: "+a.optString("button"),"nav-switch",c::requestRouteSwitch);
        // Plain blue text, like the distance to the terminus.
        swap.setTextColor(Color.rgb(0,122,255));swap.setAllCaps(false);swap.setTypeface(Typeface.DEFAULT_BOLD);swap.setTextSize(17);swap.setBackground(null);swap.setSingleLine(true);
        swap.setPadding(dp(10),0,dp(10),0);
        // It takes the free width of the bar and shortens its text when there is not enough,
        // so the voice and position buttons keep their size on narrow phones.
        swap.setEllipsize(android.text.TextUtils.TruncateAt.END);swap.setMinWidth(dp(48));swap.setMinimumWidth(dp(48));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,dp(48),1);lp.setMargins(dp(6),0,0,0);
        controls.addView(swap,1,lp);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(0,1,0));
        // Detour switch and stops list side by side: the list keeps only its symbol.
        // No room for both in the bottom bar of a narrow phone: the list goes beside
        // "PROSSIMA FERMATA" as a symbol (same as iOS).
        if(stopsButton!=null&&stopsButton.getParent()==controls){controls.removeView(stopsButton);stopsButton.setText("☰");stopsButton.setPadding(0,0,0,0);header.addView(stopsButton,new LinearLayout.LayoutParams(dp(48),dp(48)));}
        alternative=a;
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
                if(k==nextStop){row.setBackgroundColor(Color.rgb(238,244,255));next[0]=row;}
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
        TextView foot=label(c,"Tocca una fermata per vederla sulla mappa",12,Color.GRAY,false);foot.setPadding(dp(18),dp(10),dp(18),dp(4));list.addView(foot);
        dialog[0]=new android.app.AlertDialog.Builder(c).setTitle("Fermate").setView(scroll).setNegativeButton("Chiudi",null).create();
        dialog[0].show();
        if(next[0]!=null)scroll.post(()->scroll.scrollTo(0,Math.max(0,((View)next[0].getParent()).getTop()+next[0].getTop()-scroll.getHeight()/2)));
    }
    /** The stop from the list on the map; the location button goes back to following the bus. */
    private void focusStop(int index){
        NativeRoute r=session.route;if(index<0||index>=r.stopCoordinates.length)return;
        following=false;nativeMap.showStop(r.stopCoordinates[index]);
        status.setText("Fermata sulla mappa · tocca la posizione per tornare al bus");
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
        LinearLayout.LayoutParams cl=new LinearLayout.LayoutParams(0,dp(48),1);cl.setMargins(dp(4),0,0,0);row.addView(change,cl);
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
        if(question!=null){LayoutParams qp=(LayoutParams)question.getLayoutParams();qp.width=landscape?column:LayoutParams.MATCH_PARENT;}
        for(LinearLayout panel:new LinearLayout[]{top,bottom}){
            LayoutParams params=(LayoutParams)panel.getLayoutParams();
            params.width=column;
            params.gravity=(panel==top?Gravity.TOP:Gravity.BOTTOM)|Gravity.LEFT;
        }
        int budget=Math.max(dp(144),height-dp(landscape?24:76));
        int topHeight=Math.max(dp(72),Math.round(budget*.42f));
        topText.setLimit(topHeight-dp(24));
        bottomText.setLimit(Math.max(0,budget-topHeight-dp(80)));
        super.onMeasure(widthSpec,heightSpec);
    }

    @Override protected void onLayout(boolean changed,int l,int t,int r,int b){
        super.onLayout(changed,l,t,r,b);
        if(question!=null){int qt=top.getBottom()+dp(8);question.layout(top.getLeft(),qt,top.getRight(),qt+question.getMeasuredHeight());}
        int controlsBottom=landscape?getHeight()-dp(12):bottom.getTop()-dp(8);
        int right=getWidth()-dp(12), buttonSize=dp(48), signSize=dp(46);
        north.layout(right-buttonSize,controlsBottom-buttonSize,right,controlsBottom);
        int signRight=right-buttonSize-dp(8);
        speedSign.layout(signRight-signSize,controlsBottom-signSize-dp(1),signRight,controlsBottom-dp(1));
        int ticketLeft=landscape?top.getRight()+dp(12):dp(12);
        if(ticket!=null)ticket.layout(ticketLeft,controlsBottom-buttonSize,ticketLeft+buttonSize,controlsBottom);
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
        nativeMap.setInsets(leftInset,topInset,rightInset,bottomInset,ticket!=null?Math.max(leftInset,ticketLeft+buttonSize+dp(6)):leftInset);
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
        speedSign.setVisibility(limit > 0 ? VISIBLE : INVISIBLE);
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
        if(!reliable){distance.setText("Annunci sospesi");instruction.setText(deviation>85?"Fuori dal percorso ufficiale":"Verifica posizione GPS");symbol.setImageDrawable(new NavigationIcon("warning",Color.WHITE));return;}
        NativeRoute.Turn next=session.route.nextTurn(along);if(next!=null){distance.setText(metres(Math.max(0,next.at-along)));instruction.setText(next.text);symbol.setImageDrawable(new NavigationIcon("roundabout".equals(next.kind)?"roundabout":"sinistra".equals(next.side)?"left":"right",Color.WHITE));}
        else{boolean covered=session.route.covered(along,along);distance.setText(covered?metres(session.tracker.total()-along):"Tratto non coperto");instruction.setText(covered?"Segui il GPX ufficiale":"Manovre non disponibili qui: segui il GPX ufficiale");symbol.setImageDrawable(new NavigationIcon("forward",Color.WHITE));}
        nextStop=stop;lastAlong=along;
        if(stop<session.route.stops.length){stopName.setText(session.route.stops[stop]);stopDistance.setText(metres(Math.max(0,session.route.offsets[stop]-along))+" · fermata "+(stop+1)+" di "+session.route.stops.length);}
        else{stopName.setText(session.route.stops.length==0?"Solo percorso GPX":"Capolinea raggiunto");stopDistance.setText(metres(Math.max(0,session.tracker.total()-along))+" al termine");}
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
    void location(Location p,boolean reliable,double along){lastFix=p;
        // Direction of travel: route bearing while matched, otherwise the GPS course.
        if(reliable){double[] a=session.tracker.coordinate(along),b=session.tracker.coordinate(along+40);double r=Math.PI/180,d=(b[1]-a[1])*r;if(GPXTracker.metres(a,b)>10)heading=Math.atan2(Math.sin(d)*Math.cos(b[0]*r),Math.cos(a[0]*r)*Math.sin(b[0]*r)-Math.sin(a[0]*r)*Math.cos(b[0]*r)*Math.cos(d))/r;}
        else if(p.hasBearing()&&p.getSpeed()>3)heading=p.getBearing();
        nativeMap.location(p.getLatitude(),p.getLongitude(),heading);
        if(!following||nativeMap.map==null)return;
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
    private TextView label(Context c,String text,int sp,int color,boolean bold){TextView v=new TextView(c);v.setText(text);v.setTextSize(sp);v.setTextColor(color);if(bold)v.setTypeface(Typeface.DEFAULT,Typeface.BOLD);v.setPadding(0,dp(3),0,dp(3));return v;}
    private ImageButton iconButton(Context c,String kind,int color,String description,String tag,Runnable action){ImageButton v=new ImageButton(c);v.setImageDrawable(new NavigationIcon(kind,color));v.setScaleType(ImageView.ScaleType.FIT_CENTER);v.setPadding(dp(12),dp(12),dp(12),dp(12));v.setContentDescription(description);v.setTag(tag);v.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x33007aff),null,background(Color.WHITE)));if(action!=null)v.setOnClickListener(x->action.run());return v;}
    private Button button(Context c,String text,String description,String tag,Runnable action){Button v=new Button(c);v.setText(text);v.setTextSize(16);v.setTextColor(Color.rgb(0,122,255));v.setMinWidth(dp(48));v.setMinimumWidth(dp(48));v.setMinimumHeight(dp(48));v.setPadding(dp(4),0,dp(4),0);v.setAllCaps(false);v.setBackgroundColor(Color.TRANSPARENT);v.setContentDescription(description);v.setTag(tag);if(action!=null)v.setOnClickListener(x->action.run());return v;}
    private int dp(float n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private static final class BoundedScroll extends ScrollView {int limit=400;void setLimit(int value){if(limit!=value){limit=value;forceLayout();}} BoundedScroll(Context c){super(c);setFillViewport(false);} @Override protected void onMeasure(int w,int h){super.onMeasure(w,MeasureSpec.makeMeasureSpec(limit,MeasureSpec.AT_MOST));}}
}
