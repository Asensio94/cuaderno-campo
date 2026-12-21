// Cuánto ocupa y cuánto viaja: un escenario fijo, medido contra la pila local.
//
//   node --experimental-strip-types --experimental-sqlite supabase/pruebas/medicion.ts
//
// Dos cuentas, cada una con su cuaderno y dos aparatos (teléfono y ordenador). Por cuaderno: 4
// salidas, 20 observaciones con una foto de 2,5 MB, 5 audios de 30 s, 20 notas y 20 enmiendas.
// El ordenador baja el registro y las miniaturas y abre 5 fotos enteras.
//
// **Medido**: bytes en la base y en el cubo, bytes que suben y que bajan. **Supuesto**: el
// tamaño de las fotos y de las miniaturas (son ficheros ficticios del tamaño indicado, no fotos
// de un teléfono) y el número de apuntes por salida.

import { execFileSync } from 'node:child_process';

import { sincronizar } from '../../cliente/src/sinc/motor.ts';
import type { Remoto } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { aparato, despedir, id, jpegFicticio, persona, wavFicticio } from './apoyo.ts';

const FOTO = 2_500_000;
const SEGUNDOS_AUDIO = 30;

function sql(consulta: string): string {
  return execFileSync('docker', ['exec', 'supabase_db_cuaderno-campo', 'psql', '-U', 'postgres', '-At', '-c', consulta], { encoding: 'utf8' }).trim();
}

function contando(remoto: Remoto & { bajarArchivo(c: string, h: string, k: 'original' | 'mini'): Promise<Blob> }) {
  const n = { subidaRegistro: 0, subidaArchivos: 0, bajadaRegistro: 0, bajadaArchivos: 0, peticiones: 0 };
  const envuelto = {
    ...remoto,
    cursores: async (c: string) => { n.peticiones += 1; return remoto.cursores(c); },
    objetos: async (c: string) => { n.peticiones += 1; return remoto.objetos(c); },
    subir: async (c: string, lote: Parameters<Remoto['subir']>[1]) => { n.peticiones += 1; n.subidaRegistro += JSON.stringify(lote).length; return remoto.subir(c, lote); },
    bajar: async (c: string, d: string, s: number, l: number) => { n.peticiones += 1; const r = await remoto.bajar(c, d, s, l); n.bajadaRegistro += JSON.stringify(r).length; return r; },
    subirArchivo: async (c: string, h: string, k: 'original' | 'mini', a: Parameters<Remoto['subirArchivo']>[3]) => { n.peticiones += 1; n.subidaArchivos += a.bytes.length; return remoto.subirArchivo(c, h, k, a); },
    registrarObjeto: async (...a: Parameters<Remoto['registrarObjeto']>) => { n.peticiones += 1; return remoto.registrarObjeto(...a); },
    bajarArchivo: async (c: string, h: string, k: 'original' | 'mini') => { n.peticiones += 1; const b = await remoto.bajarArchivo(c, h, k); n.bajadaArchivos += b.size; return b; },
  };
  return { remoto: envuelto, n };
}

const antes = { base: Number(sql("select pg_database_size('postgres')")), cubo: Number(sql("select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects where bucket_id='medios'")) };
const personas = [await persona('medida-a'), await persona('medida-b')];
const porCuenta = [];

for (const [k, p] of personas.entries()) {
  const cuaderno = id();
  const movil = await aparato(cuaderno, `movil-${k}`);
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': `Medición ${k}`, 'dwc:recordedBy': 'Ficticia' });
  const fotos: string[] = [];
  for (let s = 0; s < 4; s += 1) {
    const salida = id();
    await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': `2026-12-${10 + s}T09:00:00+01:00`, 'cdc:zonaHoraria': 'Europe/Madrid', 'dwc:locality': `Salida ficticia ${s}` });
    for (let i = 0; i < 5; i += 1) {
      const o = id();
      await movil.escribir('ocurrencia.registrada', o, {
        'dwc:eventID': salida, 'dwc:recordedBy': 'Ficticia', 'dwc:decimalLatitude': 43.2 + i / 1000, 'dwc:decimalLongitude': -3.8 - s / 1000,
        'dwc:coordinateUncertaintyInMeters': 8, 'dwc:occurrenceRemarks': 'Seta parda bajo haya, sombrero de seis centímetros, láminas adnatas.',
        'dwc:dynamicProperties': { hongo: { himenoforo: 'laminas', anillo: 'no', volva: 'no' } }, 'cdc:capturadoEn': '2026-12-20T08:05:00.000Z',
      });
      fotos.push(await movil.adjuntar(o, new Blob([jpegFicticio(FOTO, k * 100 + s * 10 + i, true)], { type: 'image/jpeg' }), 'StillImage', { Make: 'Ficticio', GPSLatitude: 43.2 }));
      if (i === 0) await movil.adjuntar(o, new Blob([wavFicticio(SEGUNDOS_AUDIO, k * 100 + s)], { type: 'audio/wav' }), 'Sound', { sampleRate: 48000 });
      await movil.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'dwc:occurrenceID': o, 'cdc:cuerpoMarkdown': 'Olor harinoso, esporada blanca. Comparar con la guía, página por determinar.' });
      await movil.escribir('ocurrencia.enmendada', o, { 'dwc:occurrenceRemarks': 'Seta parda bajo haya; corregido el tamaño: ocho centímetros.' });
    }
    if (s === 0) await movil.adjuntar(fotos[0].slice(0, 0) || id(), new Blob([wavFicticio(SEGUNDOS_AUDIO, k * 100 + 99)], { type: 'audio/wav' }), 'Sound');
    await movil.escribir('salida.cerrada', salida, { 'dwc:eventDate': `2026-12-${10 + s}T09:00:00+01:00/2026-12-${10 + s}T13:00:00+01:00` });
  }
  await p.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: `Medición ${k}` });
  const opciones = { cuaderno, rol: 'propietario' as const, alcance: ALCANCE_POR_DEFECTO };

  const sube = contando(p.remoto);
  const t0 = Date.now();
  const r1 = await sincronizar(movil.local, sube.remoto, { ...opciones, miDispositivo: `movil-${k}` });
  const msSubida = Date.now() - t0;
  if (r1.corte) throw new Error(`corte al subir: ${r1.corte.mensaje}`);

  const pc = await aparato(cuaderno, `pc-${k}`);
  const baja = contando(p.remoto);
  await sincronizar(pc.local, baja.remoto, { ...opciones, miDispositivo: `pc-${k}` });
  for (const o of (await baja.remoto.objetos(cuaderno)).filter((x) => x.clase === 'mini')) await baja.remoto.bajarArchivo(cuaderno, o.hash, 'mini');
  for (const h of fotos.slice(0, 5)) await baja.remoto.bajarArchivo(cuaderno, h, 'original');

  // Un día normal después: un ciclo sin nada que hacer.
  const reposo = contando(p.remoto);
  await sincronizar(movil.local, reposo.remoto, { ...opciones, miDispositivo: `movil-${k}` });

  porCuenta.push({
    sucesos: (await movil.almacen.todos()).length,
    fotos: fotos.length,
    audios: 5,
    subida: sube.n,
    msSubida,
    bajadaOrdenador: baja.n,
    cicloEnReposo: reposo.n,
    filas: Number(sql(`select count(*) from public.suceso where cuaderno_id='${cuaderno}'`)),
    bytesCargas: Number(sql(`select coalesce(sum(octet_length(carga)),0) from public.suceso where cuaderno_id='${cuaderno}'`)),
    bytesCubo: Number(sql(`select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects where bucket_id='medios' and name like '${cuaderno}/%'`)),
    bytesCuboOriginales: Number(sql(`select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects where bucket_id='medios' and name like '${cuaderno}/original/%'`)),
  });
}

const despues = {
  base: Number(sql("select pg_database_size('postgres')")),
  cubo: Number(sql("select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects where bucket_id='medios'")),
  tablaSuceso: Number(sql("select pg_total_relation_size('public.suceso')")),
  tablaObjeto: Number(sql("select pg_total_relation_size('public.objeto')")),
};
console.log(JSON.stringify({
  escenario: { cuentas: 2, salidasPorCuaderno: 4, observaciones: 20, bytesFoto: FOTO, segundosAudio: SEGUNDOS_AUDIO, audios: 5, notas: 20, enmiendas: 20, bytesMiniaturaSupuesta: 40_000, fotosEnterasAbiertasEnOrdenador: 5 },
  medido: { incrementoBase: despues.base - antes.base, incrementoCubo: despues.cubo - antes.cubo, tablaSuceso: despues.tablaSuceso, tablaObjeto: despues.tablaObjeto, porCuenta },
}, null, 2));
await despedir(...personas);
