// Copia y restauración conjunta de un cuaderno de la nube: el registro y sus archivos, juntos.
//
// Es la copia del lado del servidor, para quien administra el proyecto o para la propia
// propietaria: lo que hay en Postgres y lo que hay en Storage salen a una carpeta con un
// manifiesto que lleva recuentos y la huella SHA-256 de cada archivo, y de esa carpeta se puede
// volver a levantar el cuaderno en un proyecto vacío. Corre con la sesión de una cuenta —no con
// una clave privilegiada—, así que solo saca lo que esa cuenta puede ver.
//
// Límites, dichos: no guarda quién era miembro ni las invitaciones (compartir se rehace a mano,
// a propósito), y al restaurar todos los aparatos del registro quedan a nombre de quien
// restaura. Un cuaderno eliminado con «Eliminar de la nube» no se puede restaurar en el mismo
// proyecto: su identificador queda vetado. Para eso es esta copia: para otro proyecto.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { SupabaseClient } from '@supabase/supabase-js';

export interface ManifiestoNube {
  readonly formato: 'cdc-copia-nube';
  readonly version: 1;
  readonly cuaderno_id: string;
  readonly nombre: string;
  readonly exportado_en: string;
  readonly sucesos: number;
  readonly sucesos_sha256: string;
  readonly archivos: { clase: string; hash: string; sha256: string; bytes: number; formato: string; saneado: boolean }[];
}

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

const COLUMNAS = 'suceso_id,cuaderno_id,dispositivo_id,hlc,seq,registrado_en,tipo,tipo_version,sujeto_tipo,sujeto_id,carga,carga_sha256,anterior_sha256,redactado,original_sha256';

async function todas<T>(pagina: (desde: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const salida: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pagina(desde);
    if (error) throw new Error(error.message);
    salida.push(...(data ?? []));
    if (!data || data.length < 1000) return salida;
  }
}

export async function exportar(sb: SupabaseClient, cuaderno: string, carpeta: string): Promise<ManifiestoNube> {
  const { data: fila, error } = await sb.from('cuaderno').select('nombre').eq('cuaderno_id', cuaderno).maybeSingle();
  if (error || !fila) throw new Error('ese cuaderno no existe o no tienes acceso');
  await mkdir(path.join(carpeta, 'archivos', 'original'), { recursive: true });
  await mkdir(path.join(carpeta, 'archivos', 'mini'), { recursive: true });

  const sucesos = await todas<Record<string, unknown>>((desde) =>
    sb.from('suceso').select(COLUMNAS).eq('cuaderno_id', cuaderno).order('dispositivo_id').order('seq').range(desde, desde + 999),
  );
  const jsonl = sucesos.map((s) => JSON.stringify(s)).join('\n') + (sucesos.length ? '\n' : '');
  await writeFile(path.join(carpeta, 'sucesos.jsonl'), jsonl, 'utf8');

  const objetos = await todas<{ hash: string; clase: string; sha256_subido: string; bytes: number; formato: string; saneado: boolean }>((desde) =>
    sb.from('objeto').select('hash,clase,sha256_subido,bytes,formato,saneado').eq('cuaderno_id', cuaderno).order('hash').order('clase').range(desde, desde + 999),
  );
  const archivos: ManifiestoNube['archivos'] = [];
  for (const o of objetos) {
    const { data, error: fallo } = await sb.storage.from('medios').download(`${cuaderno}/${o.clase}/${o.hash}`);
    if (fallo || !data) throw new Error(`no se pudo bajar ${o.clase}/${o.hash}: ${fallo?.message}`);
    const bytes = new Uint8Array(await data.arrayBuffer());
    const huella = sha256(bytes);
    // Lo que se baja se comprueba contra lo que el servidor anotó al subirlo: una copia que
    // guarda un archivo roto sin decirlo es peor que no tener copia.
    if (huella !== o.sha256_subido) throw new Error(`${o.clase}/${o.hash}: la huella no cuadra con la anotada`);
    await writeFile(path.join(carpeta, 'archivos', o.clase, o.hash), bytes);
    archivos.push({ clase: o.clase, hash: o.hash, sha256: huella, bytes: bytes.length, formato: o.formato, saneado: o.saneado });
  }

  const manifiesto: ManifiestoNube = {
    formato: 'cdc-copia-nube',
    version: 1,
    cuaderno_id: cuaderno,
    nombre: fila.nombre as string,
    exportado_en: new Date().toISOString(),
    sucesos: sucesos.length,
    sucesos_sha256: sha256(jsonl),
    archivos,
  };
  await writeFile(path.join(carpeta, 'manifiesto.json'), JSON.stringify(manifiesto, null, 2) + '\n', 'utf8');
  return manifiesto;
}

/** Comprueba una carpeta de copia contra su propio manifiesto, sin red. */
export async function comprobarCarpeta(carpeta: string): Promise<ManifiestoNube> {
  const m = JSON.parse(await readFile(path.join(carpeta, 'manifiesto.json'), 'utf8')) as ManifiestoNube;
  if (m.formato !== 'cdc-copia-nube') throw new Error('eso no es una copia de la nube');
  const jsonl = await readFile(path.join(carpeta, 'sucesos.jsonl'), 'utf8');
  if (sha256(jsonl) !== m.sucesos_sha256) throw new Error('sucesos.jsonl no cuadra con el manifiesto');
  if (jsonl.split('\n').filter(Boolean).length !== m.sucesos) throw new Error('el recuento de sucesos no cuadra');
  for (const a of m.archivos) {
    const bytes = await readFile(path.join(carpeta, 'archivos', a.clase, a.hash));
    if (sha256(bytes) !== a.sha256 || bytes.length !== a.bytes) throw new Error(`${a.clase}/${a.hash} no cuadra con el manifiesto`);
  }
  return m;
}

export interface Restaurado {
  readonly sucesosNuevos: number;
  readonly sucesosRepetidos: number;
  readonly archivosSubidos: number;
  readonly archivosYaEstaban: number;
}

/** Levanta el cuaderno de una carpeta de copia, a nombre de la cuenta de la sesión. Idempotente:
 * repetirlo tras un corte termina lo que faltaba. */
export async function restaurar(sb: SupabaseClient, carpeta: string): Promise<Restaurado> {
  const m = await comprobarCarpeta(carpeta);
  const crear = await sb.rpc('crear_cuaderno', { p_cuaderno: m.cuaderno_id, p_nombre: m.nombre });
  if (crear.error) throw new Error(crear.error.message);

  const sucesos = (await readFile(path.join(carpeta, 'sucesos.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  let nuevos = 0;
  let repetidos = 0;
  for (let i = 0; i < sucesos.length; i += 200) {
    const { data, error } = await sb.rpc('subir_sucesos', { p_cuaderno: m.cuaderno_id, p_lote: sucesos.slice(i, i + 200) });
    if (error) throw new Error(error.message);
    nuevos += (data as { nuevos: number }).nuevos;
    repetidos += (data as { repetidos: number }).repetidos;
  }

  let subidos = 0;
  let ya = 0;
  const { data: anotados } = await sb.from('objeto').select('hash,clase').eq('cuaderno_id', m.cuaderno_id);
  const hechos = new Set((anotados ?? []).map((o) => `${o.clase}/${o.hash}`));
  for (const a of m.archivos) {
    if (hechos.has(`${a.clase}/${a.hash}`)) {
      ya += 1;
      continue;
    }
    const bytes = await readFile(path.join(carpeta, 'archivos', a.clase, a.hash));
    const sube = await sb.storage.from('medios').upload(`${m.cuaderno_id}/${a.clase}/${a.hash}`, new Blob([new Uint8Array(bytes)], { type: a.formato }), { contentType: a.formato, upsert: false });
    if (sube.error && !/exists|Duplicate/i.test(sube.error.message)) throw new Error(sube.error.message);
    const anota = await sb.rpc('registrar_objeto', { p_cuaderno: m.cuaderno_id, p_hash: a.hash, p_clase: a.clase, p_sha256_subido: a.sha256, p_bytes: a.bytes, p_formato: a.formato, p_saneado: a.saneado });
    if (anota.error) throw new Error(anota.error.message);
    subidos += 1;
  }
  return { sucesosNuevos: nuevos, sucesosRepetidos: repetidos, archivosSubidos: subidos, archivosYaEstaban: ya };
}
