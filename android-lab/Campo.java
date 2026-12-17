package es.cuaderno.pixel;

import android.app.Activity;
import android.content.Intent;
import android.graphics.*;
import android.net.Uri;
import android.os.Bundle;
import android.widget.*;
import ai.onnxruntime.*;
import java.util.*;
import java.util.concurrent.*;
import java.nio.*;
import java.io.*;

public class Campo extends Activity {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private OrtSession session;
    private Button elegir;
    private TextView resultado;
    private ImageView vista;

    private int dp(int n) { return Math.round(n*getResources().getDisplayMetrics().density); }
    private TextView texto(LinearLayout panel, String t, int size) {
        TextView v = new TextView(this);
        v.setText(t); v.setTextSize(size); v.setTextColor(0xff253e33);
        v.setPadding(0,dp(9),0,dp(9)); v.setLineSpacing(0,1.15f);
        v.setTextIsSelectable(true);
        panel.addView(v);
        return v;
    }

    public void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView scroll = new ScrollView(this);
        LinearLayout p = new LinearLayout(this);
        p.setOrientation(LinearLayout.VERTICAL);
        p.setPadding(dp(22),dp(40),dp(22),dp(44));
        scroll.setBackgroundColor(0xfff7f5ef); scroll.addView(p);
        texto(p,"CUADERNO DE CAMPO   /   PRUEBA LOCAL",12);
        texto(p,"Identificar una foto",29).setTypeface(Typeface.SERIF);
        texto(p,"Centra el ejemplar. Se analiza el recorte cuadrado de la imagen en este teléfono.",16);
        elegir = new Button(this); elegir.setText("Elegir fotografía");
        elegir.setOnClickListener(v -> startActivityForResult(
            new Intent("android.provider.action.PICK_IMAGES").setType("image/*"),1));
        p.addView(elegir);
        vista = new ImageView(this);
        p.addView(vista, -1, dp(210));
        resultado = texto(p,"BioCLIP 2 · Preparado para trabajar sin conexión.",17);
        texto(p,"Hipótesis visuales · Aves y plantas hasta especie, hongos hasta género e insectos hasta familia. Los números indican similitud, no probabilidad. No se guarda ninguna determinación.",14);
        Button diario = new Button(this);
        diario.setText("Abrir el cuaderno web");
        diario.setOnClickListener(v -> startActivity(new Intent(Intent.ACTION_VIEW,
            Uri.parse("https://asensio94.github.io/cuaderno-campo/"))));
        p.addView(diario);
        texto(p,"Imageomics · BioCLIP 2 y TreeOfLife-200M\nConversión INT8 de chichama · ONNX Runtime",12);
        setContentView(scroll);
    }

    protected void onActivityResult(int request, int code, Intent data) {
        super.onActivityResult(request,code,data);
        if (code!=RESULT_OK || data==null || data.getData()==null) return;
        elegir.setEnabled(false);
        resultado.setText("Analizando en el teléfono…");
        worker.execute(() -> {
            try {
                long t = System.nanoTime();
                Bitmap original = ImageDecoder.decodeBitmap(
                    ImageDecoder.createSource(getContentResolver(),data.getData()),(d,info,s)->{
                        d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                        d.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB));
                        int lado=Math.min(info.getSize().getWidth(),info.getSize().getHeight());
                        d.setTargetSampleSize(Math.max(1,lado/448));
                    });
                int w=original.getWidth(),h=original.getHeight(),m=Math.min(w,h);
                Bitmap foto=Bitmap.createScaledBitmap(Bitmap.createBitmap(original,(w-m)/2,(h-m)/2,m,m),224,224,true);
                runOnUiThread(()->vista.setImageBitmap(foto));
                float[] pixels = new float[3*224*224];
                float[] mean={.48145466f,.4578275f,.40821073f},std={.26862954f,.26130258f,.27577711f};
                for(int i=0;i<50176;i++){
                    int rgb=foto.getPixel(i%224,i/224);
                    for(int c=0;c<3;c++)
                        pixels[c*50176+i]=(((rgb>>(16-c*8))&255)/255f-mean[c])/std[c];
                }
                OrtEnvironment env=OrtEnvironment.getEnvironment();
                if(session==null) {
                    try (android.content.res.AssetFileDescriptor fd=getAssets().openFd("bio.onnx");
                         FileInputStream stream=fd.createInputStream();
                         OrtSession.SessionOptions opt=new OrtSession.SessionOptions()) {
                        opt.setIntraOpNumThreads(3);
                        ByteBuffer model=stream.getChannel().map(java.nio.channels.FileChannel.MapMode.READ_ONLY,
                            fd.getStartOffset(),fd.getLength());
                        session=env.createSession(model,opt);
                    }
                }
                long listo=System.nanoTime();
                float[] v=new float[768];
                try(OnnxTensor input=OnnxTensor.createTensor(env,FloatBuffer.wrap(pixels),new long[]{1,3,224,224});
                    OrtSession.Result output=session.run(Collections.singletonMap(session.getInputNames().iterator().next(),input))){
                    ((OnnxTensor)output.get(0)).getFloatBuffer().get(v);
                }
                long fin=System.nanoTime();
                try(InputStream vec=getAssets().open("vectores");
                    DataInputStream idx=new DataInputStream(getAssets().open("indice"));
                    DataInputStream nom=new DataInputStream(getAssets().open("nombres"))){
                    String res=Buscar.ordenar(v,vec,idx,nom);
                    String tiempos=String.format(Locale.FRANCE,"\nPreparación %.2f s · Modelo %.2f s · Búsqueda %.2f s",
                        (listo-t)/1e9,(fin-listo)/1e9,(System.nanoTime()-fin)/1e9);
                    runOnUiThread(()->resultado.setText(res+tiempos));
                }
            } catch(Exception | LinkageError e) {
                runOnUiThread(()->resultado.setText("Error local: "+e));
            } finally { runOnUiThread(()->elegir.setEnabled(true)); }
        });
    }

    protected void onDestroy(){
        worker.execute(()->{try{if(session!=null)session.close();}catch(OrtException ignored){}});
        worker.shutdown();
        super.onDestroy();
    }
}
