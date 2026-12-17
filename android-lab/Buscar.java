package es.cuaderno.pixel;

import java.io.*;
import java.util.*;

final class Buscar {
    static String ordenar(float[] v, InputStream datos, DataInputStream indice,
                          DataInputStream nombres) throws IOException {
        int[] ids = new int[24];
        float[] top = new float[ids.length];
        Arrays.fill(top, -2f);
        double norma = 0;
        for (float a : v) norma += a*a;
        if (!(norma > 0) || !Double.isFinite(norma)) throw new IOException("Imagen inválida");
        byte[] fila = new byte[768];
        DataInputStream in = new DataInputStream(new BufferedInputStream(datos, 262144));
        for (int i=0; i<867455; i++) {
            in.readFully(fila);
            float dot = 0;
            int n = 0;
            for (int j=0; j<768; j++) {
                int b = fila[j];
                dot += b*v[j];
                n += b*b;
            }
            if (n==0) continue;
            float sim = (float)(dot / Math.sqrt(n * norma));
            int k = ids.length-1;
            if (sim <= top[k]) continue;
            while (k>0 && top[k-1]<sim) {
                top[k]=top[k-1]; ids[k]=ids[k-1]; k--;
            }
            top[k]=sim;
            ids[k]=i;
        }
        byte[] offsets = new byte[867456*4];
        indice.readFully(offsets);
        java.nio.ByteBuffer ix = java.nio.ByteBuffer.wrap(offsets);
        byte[] labels = new byte[ix.getInt(867455*4)];
        nombres.readFully(labels);
        Set<String> vistos = new HashSet<>();
        StringBuilder resultado = new StringBuilder();
        for (int k=0; k<ids.length && vistos.size()<5; k++) {
            int p = ids[k]*4, a = ix.getInt(p), b = ix.getInt(p+4);
            if (a == b) {
                if (k==0) return "Sin propuesta para estos cuatro grupos.";
                continue;
            }
            String label = new String(labels,a,b-a,java.nio.charset.StandardCharsets.UTF_8);
            if (vistos.add(label))
                resultado.append(String.format(Locale.ROOT,"%s   ·   %.3f%n",label,top[k]));
        }
        return resultado.toString();
    }

    public static void main(String[] args) throws Exception {
        float[] v = new float[768];
        try (DataInputStream f = new DataInputStream(new FileInputStream("prueba.bin"))) {
            for (int i=0; i<v.length; i++) v[i]=f.readFloat();
        }
        String res = ordenar(v,new FileInputStream("assets/vectores"),
            new DataInputStream(new FileInputStream("assets/indice")),
            new DataInputStream(new FileInputStream("assets/nombres")));
        System.out.println(res);
        if (!res.startsWith("Erithacus rubecula")) throw new AssertionError(res);
    }
}
