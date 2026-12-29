package app.lineapilot.android;
import android.graphics.*;
import android.graphics.drawable.Drawable;

// Vector navigation glyphs keep the same visual language as the iOS controls.
final class NavigationIcon extends Drawable {
    private final String kind;private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);private final int color;
    NavigationIcon(String kind,int color){this.kind=kind;this.color=color;}
    private void line(Canvas c,float... xy){Path p=new Path();p.moveTo(xy[0],xy[1]);for(int i=2;i<xy.length;i+=2)p.lineTo(xy[i],xy[i+1]);c.drawPath(p,paint);}
    @Override public void draw(Canvas canvas){canvas.save();canvas.translate(getBounds().left,getBounds().top);canvas.scale(getBounds().width()/24f,getBounds().height()/24f);paint.setColor(color);paint.setStrokeWidth(2.2f);paint.setStrokeCap(Paint.Cap.ROUND);paint.setStrokeJoin(Paint.Join.ROUND);paint.setStyle(Paint.Style.STROKE);
        switch(kind){
            case "sound":case "muted":{Path speaker=new Path();speaker.moveTo(3,9);speaker.lineTo(7,9);speaker.lineTo(12,5);speaker.lineTo(12,19);speaker.lineTo(7,15);speaker.lineTo(3,15);speaker.close();paint.setStyle(Paint.Style.FILL);canvas.drawPath(speaker,paint);paint.setStyle(Paint.Style.STROKE);if(kind.equals("sound")){canvas.drawArc(new RectF(6,2,22,22),-55,110,false,paint);canvas.drawArc(new RectF(8,6,18,18),-50,100,false,paint);}else{line(canvas,17,9,22,15);line(canvas,22,9,17,15);}break;}
            case "location":{Path p=new Path();p.moveTo(21,3);p.lineTo(14,21);p.lineTo(10,14);p.lineTo(3,10);p.close();paint.setStyle(Paint.Style.FILL);canvas.drawPath(p,paint);break;}
            case "fit":line(canvas,4,10,4,4,10,4);line(canvas,4,4,10,10);line(canvas,20,14,20,20,14,20);line(canvas,20,20,14,14);break;
            case "north":paint.setColor(Color.GRAY);canvas.drawCircle(12,12,10,paint);paint.setColor(Color.RED);paint.setStyle(Paint.Style.FILL);Path n=new Path();n.moveTo(12,3);n.lineTo(16,15);n.lineTo(12,12);n.lineTo(8,15);n.close();canvas.drawPath(n,paint);break;
            case "roundabout":canvas.drawArc(new RectF(5,5,19,19),-80,300,false,paint);line(canvas,4,5,10,4,9,10);break;
            case "left":canvas.scale(-1,1,12,12);
            case "right":{Path p=new Path();p.moveTo(5,21);p.lineTo(5,10);p.quadTo(5,6,9,6);p.lineTo(20,6);canvas.drawPath(p,paint);line(canvas,15,1,20,6,15,11);break;}
            case "calculator":{canvas.drawRoundRect(new RectF(5,2.8f,19,21.2f),2.6f,2.6f,paint);paint.setStyle(Paint.Style.FILL);canvas.drawRoundRect(new RectF(7.8f,5.6f,16.2f,9.2f),.8f,.8f,paint);for(float y:new float[]{12.6f,15.6f,18.4f})for(float x:new float[]{8.6f,12f,15.4f})canvas.drawCircle(x,y,1.15f,paint);break;}
            case "repeat":canvas.drawArc(new RectF(4,4,20,20),-170,290,false,paint);line(canvas,3,4,4,10,10,9);break;
            case "list":line(canvas,9,6,20,6);line(canvas,9,12,20,12);line(canvas,9,18,20,18);paint.setStyle(Paint.Style.FILL);canvas.drawCircle(4.5f,6,1.3f,paint);canvas.drawCircle(4.5f,12,1.3f,paint);canvas.drawCircle(4.5f,18,1.3f,paint);break;
            case "ticket":{Path p=new Path();p.moveTo(3,8);p.quadTo(5,10,3,12);p.lineTo(3,16);p.lineTo(21,16);p.lineTo(21,12);p.quadTo(19,10,21,8);p.lineTo(21,4);p.lineTo(3,4);p.close();canvas.drawPath(p,paint);line(canvas,9,6,9,8);line(canvas,9,11,9,14);break;}
            case "pin":{Path p=new Path();p.moveTo(12,21.5f);p.cubicTo(8,17,5,13.5f,5,9.5f);p.arcTo(new RectF(5,2.5f,19,16.5f),180,180);p.cubicTo(19,13.5f,16,17,12,21.5f);canvas.drawPath(p,paint);canvas.drawCircle(12,9.5f,2.5f,paint);break;}
            case "road":line(canvas,8,3,4,21);line(canvas,16,3,20,21);line(canvas,12,4,12,7);line(canvas,12,10.5f,12,13.5f);line(canvas,12,17,12,20);break;
            case "stop":canvas.drawRoundRect(new RectF(5,4,19,17),3,3,paint);line(canvas,5,11,19,11);line(canvas,8,17,8,20);line(canvas,16,17,16,20);break;
            case "map":line(canvas,3,6,9,3,15,6,21,3,21,18,15,21,9,18,3,21,3,6);line(canvas,9,3,9,18);line(canvas,15,6,15,21);break;
            case "net":canvas.drawCircle(11,11,7,paint);line(canvas,20,20,16,16);break;
            case "clock":canvas.drawCircle(12,12,9,paint);line(canvas,12,7,12,12,15,14);break;
            case "walk":canvas.drawCircle(13,4,1.8f,paint);line(canvas,9,21,12,14,10,11,11,7,14,10,17,11);line(canvas,12,14,15,17,16,21);break;
            case "mic":canvas.drawRoundRect(new RectF(9,3,15,14),3,3,paint);canvas.drawArc(new RectF(5,4,19,18),0,180,false,paint);line(canvas,12,18,12,21);break;
            case "bell":case "bell-on":{Path p=new Path();p.moveTo(3.5f,16.5f);p.quadTo(6,15,6,9);p.arcTo(new RectF(6,3,18,15),180,180);p.quadTo(18,15,20.5f,16.5f);p.close();if(kind.equals("bell-on"))paint.setStyle(Paint.Style.FILL_AND_STROKE);canvas.drawPath(p,paint);paint.setStyle(Paint.Style.STROKE);canvas.drawArc(new RectF(9.8f,17.6f,14.2f,22),20,140,false,paint);break;}
            case "warning":line(canvas,12,3,22,21,2,21,12,3);line(canvas,12,9,12,14);canvas.drawPoint(12,18,paint);break;
            default:line(canvas,12,21,12,3);line(canvas,5,10,12,3,19,10);
        }
        canvas.restore();
    }
    @Override public void setAlpha(int alpha){paint.setAlpha(alpha);}
    @Override public void setColorFilter(ColorFilter filter){paint.setColorFilter(filter);}
    @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
}
