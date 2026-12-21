// Lo que la pantalla de cuenta hace con la nube aparte de sincronizar: activar un cuaderno,
// compartirlo, traer uno a este aparato, eliminarlo y borrar la cuenta.

import { adoptarCuaderno, almacen, cuadernoId, dispositivoId } from '../campo.ts';
import { cambiarDePerfil, clave, perfilActivo, perfilPara, PERFIL_PRINCIPAL } from '../perfil.ts';
import type { Cursor, Rol } from './motor.ts';
import { pendiente } from './motor.ts';
import type { Alcance } from './redaccion.ts';
import { CUBO } from './remoto.ts';
import { almacenLocal, sincronizarAhora, vaciarCache } from './servicio.ts';
import { desvincular, guardarVinculo, sesion, supabase, vinculo } from './sesion.ts';

export class ErrorNube extends Error {}

function decir(error: { message?: string; code?: string } | null): never {
  const m = error?.message ?? 'error desconocido';
  if (/Failed to fetch|NetworkError/i.test(m)) throw new ErrorNube('Sin conexión con la nube.');
  throw new ErrorNube(m.charAt(0).toUpperCase() + m.slice(1));
}

export interface CuadernoNube {
  readonly cuaderno_id: string;
  readonly nombre: string;
  readonly rol: Rol;
  readonly creado_en: string;
}

/** Los cuadernos de la nube a los que esta cuenta tiene acceso, con su papel en cada uno. */
export async function cuadernos(): Promise<CuadernoNube[]> {
  const sb = await supabase();
  const s = await sesion();
  if (!s) return [];
  const { data, error } = await sb.from('cuaderno').select('cuaderno_id,nombre,propietario,creado_en').order('creado_en');
  if (error) decir(error);
  const { data: mias } = await sb.from('miembro').select('cuaderno_id,rol').eq('usuario', s.user.id);
  const papeles = new Map((mias ?? []).map((m) => [m.cuaderno_id as string, m.rol as Rol]));
  return (data ?? []).map((c) => ({
    cuaderno_id: c.cuaderno_id as string,
    nombre: c.nombre as string,
    creado_en: c.creado_en as string,
    rol: c.propietario === s.user.id ? 'propietario' : (papeles.get(c.cuaderno_id as string) ?? 'lector'),
  }));
}

/** Qué saldría de este aparato si se activase ahora, sin sacar nada. */
export async function loQueSubiria(): Promise<{ sucesos: number; medios: number; bytes: number }> {
  let cursores: Cursor[] = [];
  const v = vinculo();
  if (v) {
    const sb = await supabase();
    const { data } = await sb.rpc('cursores', { p_cuaderno: v.cuaderno });
    cursores = ((data ?? []) as Cursor[]).map((c) => ({ ...c, seq: Number(c.seq) }));
  }
  return pendiente(almacenLocal(), cursores, cuadernoId() ?? undefined);
}

/** Activa la sincronización del cuaderno abierto: lo crea en la nube a nombre de esta cuenta
 * (o comprueba que ya es suyo) y guarda el vínculo. Hasta aquí no ha salido nada del aparato. */
export async function activar(nombre: string, alcance: Alcance): Promise<void> {
  const cuaderno = cuadernoId();
  const s = await sesion();
  if (!cuaderno || !s) throw new ErrorNube('Hace falta un cuaderno abierto y una sesión.');
  const previo = vinculo();
  if (previo && previo.usuario !== s.user.id) {
    throw new ErrorNube(`Este cuaderno está vinculado a ${previo.correo}. Entra con esa cuenta.`);
  }
  const sb = await supabase();
  const { error } = await sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: nombre });
  if (error) {
    if (error.code === '42501') throw new ErrorNube('Este cuaderno ya está en la nube a nombre de otra cuenta, o se eliminó de ella.');
    decir(error);
  }
  guardarVinculo({
    usuario: s.user.id,
    correo: s.user.email ?? '',
    cuaderno,
    rol: 'propietario',
    alcance,
    activadoEn: new Date().toISOString(),
  });
  await sincronizarAhora();
}

export function cambiarAlcance(alcance: Alcance): void {
  const v = vinculo();
  if (v) guardarVinculo({ ...v, alcance });
}

/** Deja de sincronizar aquí. La nube y el aparato se quedan como están. */
export async function desactivar(): Promise<void> {
  desvincular();
  await vaciarCache();
}

// --- Traer un cuaderno de la nube a este aparato -------------------------------------------

/**
 * Abre en este aparato un cuaderno de la nube. Si el aparato está vacío, lo adopta en el perfil
 * de siempre; si ya tiene un cuaderno, en un perfil aparte, sin mezclar almacenes.
 *
 * Adoptar no baja nada todavía: fija la identidad (un identificador de aparato **nuevo**, como
 * al restaurar una copia) y el vínculo, y recarga; el primer ciclo trae el registro.
 */
export async function abrirAqui(c: CuadernoNube, observador: string): Promise<void> {
  const s = await sesion();
  if (!s) throw new ErrorNube('Hace falta una sesión.');
  const vacio = cuadernoId() === null && perfilActivo() === PERFIL_PRINCIPAL;
  const nuevoVinculo = {
    usuario: s.user.id,
    correo: s.user.email ?? '',
    cuaderno: c.cuaderno_id,
    rol: c.rol,
    alcance: { posiciones: 'segun_politica', recorridos: false, archivos: true } as Alcance,
    activadoEn: new Date().toISOString(),
  };
  if (vacio) {
    // Puede haber sucesos de una prueba anterior en la base: adoptar exige que esté limpia.
    if ((await almacen.todos()).length > 0) throw new ErrorNube('Este aparato ya tiene un registro; ábrelo desde «Cuadernos en este aparato».');
    adoptarCuaderno(c.cuaderno_id, observador);
    guardarVinculo(nuevoVinculo);
    location.reload();
    return;
  }
  if (cuadernoId() === c.cuaderno_id) {
    const actual = vinculo();
    if (actual && actual.usuario !== s.user.id) throw new ErrorNube(`Este cuaderno está vinculado a ${actual.correo} en este aparato.`);
    guardarVinculo(nuevoVinculo);
    await sincronizarAhora();
    return;
  }
  // Ese cuaderno ya está abierto en este navegador por otra cuenta: su almacén y su identidad
  // de aparato son de ella. Entrar ahí con esta sería escribir con su aparato.
  const idPerfil = `c-${c.cuaderno_id.replace(/[^0-9a-f]/g, '').slice(0, 16)}`;
  const previo = JSON.parse(localStorage.getItem(clave('cdc.nube', idPerfil)) ?? 'null') as { usuario?: string; correo?: string } | null;
  if (previo?.usuario && previo.usuario !== s.user.id) {
    throw new ErrorNube(`Ese cuaderno ya está abierto en este navegador con la cuenta ${previo.correo ?? 'de otra persona'}. Usa otro navegador u otro perfil del navegador.`);
  }
  const perfil = perfilPara(c.cuaderno_id, c.nombre);
  // La identidad y el vínculo del perfil nuevo se escriben con sus claves antes de entrar en él.
  if (!localStorage.getItem(clave('cdc.cuaderno', perfil))) {
    const sufijo = Array.from(crypto.getRandomValues(new Uint8Array(3))).map((b) => b.toString(16).padStart(2, '0')).join('');
    const raiz = (observador || 'cuaderno').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'cuaderno';
    localStorage.setItem(clave('cdc.cuaderno', perfil), c.cuaderno_id);
    localStorage.setItem(clave('cdc.dispositivo', perfil), `${raiz}-${sufijo}`);
  }
  localStorage.setItem(clave('cdc.nube', perfil), JSON.stringify(nuevoVinculo));
  cambiarDePerfil(perfil);
}

export { dispositivoId };

// --- Compartir ---------------------------------------------------------------------------

export interface Invitacion {
  readonly invitacion_id: string;
  readonly cuaderno_id: string;
  readonly correo: string;
  readonly rol: 'lector' | 'editor';
  readonly caduca_en: string;
  readonly revocada_en: string | null;
  readonly aceptada_en: string | null;
}

export interface Miembro {
  readonly usuario: string;
  readonly correo: string;
  readonly rol: 'lector' | 'editor';
  readonly desde: string;
}

export async function miembros(cuaderno: string): Promise<Miembro[]> {
  const sb = await supabase();
  const { data, error } = await sb.from('miembro').select('usuario,correo,rol,desde').eq('cuaderno_id', cuaderno).order('desde');
  if (error) decir(error);
  return (data ?? []) as Miembro[];
}

/** Las invitaciones de un cuaderno (para su propietaria) que siguen vivas. */
export async function invitacionesDe(cuaderno: string): Promise<Invitacion[]> {
  const sb = await supabase();
  const { data, error } = await sb.from('invitacion').select('*').eq('cuaderno_id', cuaderno).is('aceptada_en', null).is('revocada_en', null).gt('caduca_en', new Date().toISOString()).order('creada_en');
  if (error) decir(error);
  return (data ?? []) as Invitacion[];
}

/** Las invitaciones que esta cuenta tiene pendientes de aceptar, con el nombre no: el cuaderno
 * no se ve hasta aceptar. */
export async function misInvitaciones(): Promise<Invitacion[]> {
  const sb = await supabase();
  const s = await sesion();
  if (!s?.user.email) return [];
  const { data, error } = await sb.from('invitacion').select('*').eq('correo', s.user.email.toLowerCase()).is('aceptada_en', null).is('revocada_en', null).gt('caduca_en', new Date().toISOString());
  if (error) decir(error);
  return (data ?? []) as Invitacion[];
}

async function llamar(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const sb = await supabase();
  const { data, error } = await sb.rpc(fn, args);
  if (error) decir(error);
  return data;
}

export const invitar = (cuaderno: string, correo: string, rol: 'lector' | 'editor', dias: number) =>
  llamar('invitar', { p_cuaderno: cuaderno, p_correo: correo, p_rol: rol, p_dias: dias });
export const revocarInvitacion = (id: string) => llamar('revocar_invitacion', { p_invitacion: id });
export const aceptarInvitacion = (id: string) => llamar('aceptar_invitacion', { p_invitacion: id });
export const cambiarRol = (cuaderno: string, usuario: string, rol: 'lector' | 'editor') =>
  llamar('cambiar_rol', { p_cuaderno: cuaderno, p_usuario: usuario, p_rol: rol });
export const retirar = (cuaderno: string, usuario: string) => llamar('retirar_miembro', { p_cuaderno: cuaderno, p_usuario: usuario });
export const salirDe = (cuaderno: string) => llamar('salir_de_cuaderno', { p_cuaderno: cuaderno });

// --- Conflictos --------------------------------------------------------------------------

export interface ConflictoNube {
  readonly conflicto_id: string;
  readonly sujeto_tipo: string;
  readonly sujeto_id: string;
  readonly campo: string;
  readonly suceso_a: string;
  readonly suceso_b: string;
  readonly detectado_en: string;
}

export async function conflictosAbiertos(cuaderno: string): Promise<ConflictoNube[]> {
  const sb = await supabase();
  const { data, error } = await sb.from('conflicto').select('*').eq('cuaderno_id', cuaderno).is('resuelto_en', null).order('detectado_en');
  if (error) decir(error);
  return (data ?? []) as ConflictoNube[];
}

/** Las dos versiones de un conflicto, leídas del registro local: están las dos, siempre. */
export async function versionesDe(c: ConflictoNube): Promise<{ suceso: string; aparato: string; cuando: string; valor: string }[]> {
  const todos = await almacen.todos();
  return [c.suceso_a, c.suceso_b].flatMap((id) => {
    const s = todos.find((x) => x.suceso_id === id);
    if (!s) return [];
    const valor = (JSON.parse(s.carga) as Record<string, unknown>)[c.campo];
    return [{ suceso: id, aparato: s.dispositivo_id, cuando: s.registrado_en, valor: typeof valor === 'string' ? valor : JSON.stringify(valor) }];
  });
}

export const resolverConflicto = (id: string) => llamar('resolver_conflicto', { p_conflicto: id });

// --- Eliminar ----------------------------------------------------------------------------

/** Borra de la nube los archivos del cuaderno y luego el cuaderno. Solo su propietaria. No toca
 * este aparato: lo apuntado sigue aquí, y el cuaderno deja de estar vinculado. */
export async function eliminarDeLaNube(cuaderno: string, avance?: (borrados: number) => void): Promise<void> {
  const sb = await supabase();
  let borrados = 0;
  for (const clase of ['original', 'mini']) {
    for (;;) {
      const { data, error } = await sb.storage.from(CUBO).list(`${cuaderno}/${clase}`, { limit: 100 });
      if (error) decir(error);
      if (!data?.length) break;
      const { data: quitados, error: fallo } = await sb.storage.from(CUBO).remove(data.map((o) => `${cuaderno}/${clase}/${o.name}`));
      if (fallo) decir(fallo);
      // Storage responde sin error y sin borrar cuando no hay permiso: sin esto, el bucle no acaba.
      if (!quitados?.length) throw new ErrorNube('La nube no ha dejado borrar los archivos. Solo puede hacerlo quien es dueño del cuaderno.');
      borrados += quitados.length;
      avance?.(borrados);
    }
  }
  await llamar('eliminar_cuaderno', { p_cuaderno: cuaderno });
  if (vinculo()?.cuaderno === cuaderno) await desactivar();
}

export const eliminarCuenta = () => llamar('eliminar_mi_cuenta', {});
