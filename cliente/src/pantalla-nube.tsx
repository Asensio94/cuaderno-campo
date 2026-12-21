// Cuenta y sincronización: entrar, ver qué va a salir del aparato, activar, compartir y borrar.
//
// El orden de la pantalla es el de las decisiones: primero la cuenta, luego —con lo que subiría
// delante— activar; y solo entonces lo demás. Nada de lo que hay aquí pasa sin un toque: entrar
// no sube, y aceptar una invitación no baja nada a este aparato hasta que se abre el cuaderno.

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { cuadernoId } from './campo.ts';
import { mb } from './ficheros.ts';
import { cambiarDePerfil, perfilActivo, perfiles, PERFIL_PRINCIPAL } from './perfil.ts';
import { Aviso, Hoja } from './piezas.tsx';
import * as nube from './sinc/nube.ts';
import type { CuadernoNube, ConflictoNube, Invitacion, Miembro } from './sinc/nube.ts';
import { ALCANCE_POR_DEFECTO } from './sinc/redaccion.ts';
import type { Alcance } from './sinc/redaccion.ts';
import { escuchar, estado as estadoSinc, sincronizarAhora } from './sinc/servicio.ts';
import type { Estado } from './sinc/servicio.ts';
import { alCambiarSesion, canjearCodigo, configuracion, pedirCodigo, salir, salirEnLosDemas, sesion, vinculo } from './sinc/sesion.ts';

const PAPEL: Record<string, string> = { propietario: 'tuyo', editor: 'puedes editar', lector: 'solo lectura' };
const fecha = (iso: string) => new Date(iso).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });

export function useEstadoSinc(): Estado {
  const [e, setE] = useState<Estado>(estadoSinc());
  useEffect(() => escuchar(setE), []);
  return e;
}

/** Una línea para el inicio: cómo está la nube, sin abrir la pantalla. */
export function resumenSinc(e: Estado): string {
  switch (e.fase) {
    case 'sin_nube':
      return 'Solo en este aparato';
    case 'sin_sesion':
      return vinculo() ? 'Sesión cerrada: no se está sincronizando' : 'Solo en este aparato. Opcional: verlo también en el ordenador';
    case 'sin_vinculo':
      return 'Con cuenta, sin sincronizar este cuaderno';
    case 'otra_cuenta':
      return `Vinculado a ${e.correo}: con esta cuenta no se sincroniza`;
    case 'sin_red':
      return 'Sin red: se sincronizará al volver';
    case 'en_curso':
      return `Sincronizando: ${e.paso}…`;
    case 'al_dia':
      return `Al día · ${fecha(e.cuando)}`;
    case 'cortada':
      return e.motivo;
  }
}

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="nube-bloque">
      <h3>{titulo}</h3>
      {children}
    </section>
  );
}

export function PantallaNube({ nombreCuaderno, observador, cerrar }: { nombreCuaderno: string | null; observador: string; cerrar: () => void }) {
  const hayNube = configuracion() !== null;
  const [correoSesion, setCorreoSesion] = useState<string | null | undefined>(undefined);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [version, setVersion] = useState(0);
  const sinc = useEstadoSinc();
  const v = vinculo();

  useEffect(() => {
    if (!hayNube) return;
    let quitar: (() => void) | null = null;
    void sesion().then((s) => setCorreoSesion(s?.user.email ?? null));
    // También si la sesión se cierra en otra pestaña: esta lo refleja sin recargar.
    void alCambiarSesion((s) => setCorreoSesion(s?.user.email ?? null)).then((q) => {
      quitar = q;
    });
    return () => quitar?.();
  }, [hayNube]);

  const hacer = useCallback(async (que: () => Promise<unknown>, dicho?: string) => {
    setFallo(null);
    setHecho(null);
    setOcupado(true);
    try {
      await que();
      if (dicho) setHecho(dicho);
    } catch (error) {
      setFallo(error instanceof Error ? error.message : String(error));
    } finally {
      setOcupado(false);
      setVersion((n) => n + 1);
    }
  }, []);

  if (!hayNube) {
    return (
      <Hoja titulo="Cuenta y sincronización" cerrar={cerrar}>
        <p>
          Esta edición del cuaderno no tiene nube configurada: todo lo que apuntas vive en este
          aparato y sale de él con <strong>Guardar copia</strong>.
        </p>
        <PerfilesLocales />
      </Hoja>
    );
  }

  return (
    <Hoja titulo="Cuenta y sincronización" cerrar={cerrar}>
      <p className="tenue">
        Opcional. Sin cuenta el cuaderno funciona igual y nada sale de este aparato. Con ella,
        puedes ver y completar tus apuntes desde otro aparato y compartir un cuaderno con quien
        tú invites.
      </p>
      {fallo && <Aviso tono="mal">{fallo}</Aviso>}
      {hecho && <Aviso tono="bien">{hecho}</Aviso>}

      {correoSesion === undefined && <p className="cargando">Mirando la sesión…</p>}
      {correoSesion === null && <Entrar hacer={hacer} ocupado={ocupado} />}

      {correoSesion && (
        <>
          <Bloque titulo="Tu cuenta">
            <p>
              Has entrado como <strong>{correoSesion}</strong>.
            </p>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => void hacer(salir, 'Sesión cerrada en este navegador. El cuaderno sigue en este aparato.')}>
              Cerrar sesión
            </button>
            <p className="ayuda">
              ¿Has perdido un teléfono o has entrado en un ordenador ajeno? Cierra la sesión en los
              demás aparatos: dejan de sincronizar en menos de una hora. Lo ya subido sigue en la nube.
            </p>
            <button type="button" className="secundario" disabled={ocupado} onClick={() => void hacer(salirEnLosDemas, 'Sesión cerrada en los demás aparatos. Aquí sigue abierta.')}>
              Cerrar la sesión en los demás aparatos
            </button>
          </Bloque>

          {v && v.correo !== correoSesion && (
            <Aviso tono="flojo">
              Este cuaderno está vinculado a <strong>{v.correo}</strong>. Con la cuenta actual no se
              sincroniza ni se mezcla: entra con aquella, o deja de sincronizarlo aquí.
            </Aviso>
          )}

          {nombreCuaderno && cuadernoId() && !v && <Activar nombre={nombreCuaderno} hacer={hacer} ocupado={ocupado} />}

          {v && v.correo === correoSesion && (
            <Vinculado key={version} sinc={sinc} hacer={hacer} ocupado={ocupado} nombre={nombreCuaderno ?? 'Cuaderno'} />
          )}

          <EnLaNube key={`n${version}`} hacer={hacer} ocupado={ocupado} observador={observador} />
          <BorrarCuenta hacer={hacer} ocupado={ocupado} />
        </>
      )}
      <PerfilesLocales />
      <p className="ayuda">
        Qué se guarda, dónde, cuánto tiempo y cómo se borra: <code>docs/privacidad/datos.md</code>.
        La aplicación no dice si algo se puede comer: una foto es una hipótesis.
      </p>
    </Hoja>
  );
}

type Hacer = (que: () => Promise<unknown>, dicho?: string) => Promise<void>;

function Entrar({ hacer, ocupado }: { hacer: Hacer; ocupado: boolean }) {
  const [correo, setCorreo] = useState('');
  const [codigo, setCodigo] = useState('');
  const [pedido, setPedido] = useState(false);
  return (
    <Bloque titulo="Entrar">
      <label className="campo">
        <span>Tu correo</span>
        <input type="email" inputMode="email" autoComplete="email" value={correo} onChange={(e) => setCorreo(e.target.value)} placeholder="nombre@ejemplo.org" />
      </label>
      {!pedido ? (
        <button
          type="button"
          className="primario"
          disabled={ocupado || !/.+@.+\..+/.test(correo)}
          onClick={() => void hacer(async () => { await pedirCodigo(correo); setPedido(true); })}
        >
          Pedir código de acceso
        </button>
      ) : (
        <>
          <p className="tenue">
            Si ese correo tiene cuenta, le ha llegado un mensaje. Si trae un código de ocho
            cifras, tecléalo aquí. Si trae un enlace, ábrelo <strong>en este mismo navegador</strong> y
            vuelve a esta pantalla. Caduca en diez minutos. Las cuentas son por invitación: si no
            te llega, pide el alta.
          </p>
          <label className="campo">
            <span>Código</span>
            <input inputMode="numeric" autoComplete="one-time-code" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="00000000" maxLength={10} />
          </label>
          <button type="button" className="primario" disabled={ocupado || codigo.replace(/\D/g, '').length < 8} onClick={() => void hacer(() => canjearCodigo(correo, codigo))}>
            Entrar
          </button>
          <button type="button" className="enlace" disabled={ocupado} onClick={() => { setPedido(false); setCodigo(''); }}>
            Usar otro correo
          </button>
        </>
      )}
    </Bloque>
  );
}

function Alcances({ alcance, cambiar }: { alcance: Alcance; cambiar: (a: Alcance) => void }) {
  return (
    <fieldset className="nube-alcance">
      <legend>Qué sale de este aparato</legend>
      <label>
        <input type="checkbox" checked={alcance.archivos} onChange={(e) => cambiar({ ...alcance, archivos: e.target.checked })} />
        <span>Fotos y audios, sin sus metadatos (posición de la cámara, modelo de teléfono)</span>
      </label>
      <label>
        <input type="checkbox" checked={alcance.posiciones === 'segun_politica'} onChange={(e) => cambiar({ ...alcance, posiciones: e.target.checked ? 'segun_politica' : 'ninguna' })} />
        <span>La posición exacta de las observaciones que no has marcado como sensibles. Las sensibles suben siempre difuminadas.</span>
      </label>
      <label>
        <input type="checkbox" checked={alcance.recorridos} onChange={(e) => cambiar({ ...alcance, recorridos: e.target.checked })} />
        <span>El recorrido GPS de las salidas</span>
      </label>
    </fieldset>
  );
}

function Activar({ nombre, hacer, ocupado }: { nombre: string; hacer: Hacer; ocupado: boolean }) {
  const [alcance, setAlcance] = useState<Alcance>(ALCANCE_POR_DEFECTO);
  const [cuanto, setCuanto] = useState<{ sucesos: number; medios: number; bytes: number } | null>(null);
  const [visto, setVisto] = useState(false);
  useEffect(() => {
    void nube.loQueSubiria().then(setCuanto, () => setCuanto(null));
  }, []);
  return (
    <Bloque titulo={`Sincronizar «${nombre}»`}>
      <p>
        Ahora mismo este cuaderno está <strong>solo en este aparato</strong>. Si lo activas, se
        guarda también en tu cuenta, privado: nadie más lo ve salvo que tú lo compartas.
      </p>
      {cuanto && (
        <p>
          Saldrían de aquí <strong>{cuanto.sucesos}</strong> apuntes del registro
          {alcance.archivos && cuanto.medios > 0 ? (
            <>
              {' '}y <strong>{cuanto.medios}</strong> fotos o audios ({mb(cuanto.bytes)}; por wifi mejor)
            </>
          ) : null}
          .
        </p>
      )}
      <Alcances alcance={alcance} cambiar={setAlcance} />
      <p className="tenue">
        Nunca salen: los metadatos de las fotos, los modelos, los mapas, las fichas y las cachés.
        Nada se publica: esto no manda observaciones a ningún portal.
      </p>
      <label className="nube-visto">
        <input type="checkbox" checked={visto} onChange={(e) => setVisto(e.target.checked)} />
        <span>He visto qué va a salir de este aparato</span>
      </label>
      <button type="button" className="primario" disabled={ocupado || !visto} onClick={() => void hacer(() => nube.activar(nombre, alcance), 'Sincronización activada.')}>
        Activar la sincronización
      </button>
    </Bloque>
  );
}

function Vinculado({ sinc, hacer, ocupado, nombre }: { sinc: Estado; hacer: Hacer; ocupado: boolean; nombre: string }) {
  const v = vinculo();
  const [alcance, setAlcance] = useState<Alcance>(v?.alcance ?? ALCANCE_POR_DEFECTO);
  const [conflictos, setConflictos] = useState<ConflictoNube[]>([]);
  useEffect(() => {
    if (v) void nube.conflictosAbiertos(v.cuaderno).then(setConflictos, () => undefined);
  }, [v?.cuaderno, sinc.fase]);
  if (!v) return null;
  const r = sinc.fase === 'al_dia' || sinc.fase === 'cortada' ? sinc.resultado : undefined;
  return (
    <>
      <Bloque titulo={`«${nombre}» en la nube`}>
        <p>
          {PAPEL[v.rol] === 'tuyo' ? 'Es tuyo.' : `Compartido contigo: ${PAPEL[v.rol]}.`} {resumenSinc(sinc)}
        </p>
        {r && (r.subidos > 0 || r.bajados > 0 || r.archivosSubidos > 0) && (
          <p className="tenue">
            Última vez: {r.subidos} subidos, {r.bajados} bajados, {r.archivosSubidos} archivos.
            {r.redactados > 0 ? ` ${r.redactados} salieron sin posición exacta o sin metadatos.` : ''}
          </p>
        )}
        {v.rol === 'lector' && (
          <Aviso tono="flojo">
            Solo lectura: lo que apuntes en este aparato no sube a la nube. Se queda aquí y entra en tus
            copias.
          </Aviso>
        )}
        {r && r.redaccionesFallidas.length > 0 && (
          <Aviso tono="mal">
            {r.redaccionesFallidas.length === 1 ? 'Una observación' : `${r.redaccionesFallidas.length} observaciones`} que
            marcaste como sensibles siguen en la nube con más detalle del que pediste: el servidor no aceptó
            el cambio ({r.redaccionesFallidas[0].motivo}). Se reintenta en cada sincronización; lo demás sí
            se ha sincronizado.
          </Aviso>
        )}
        {r && r.relojesAdelantados.length > 0 && (
          <Aviso tono="mal">
            Hay apuntes fechados más de un día en el futuro (aparato {r.relojesAdelantados.join(', ')}): ese
            aparato tiene la hora adelantada. La nube no admite apuntes con esa fecha, así que lo de ese
            aparato no sube hasta que la hora real la alcance; aquí sigue todo guardado y entra en la copia.
            Corrige la hora del aparato.
          </Aviso>
        )}
        {r && r.sinAcreditar.length > 0 && (
          <Aviso tono="mal">
            {r.sinAcreditar.length === 1 ? 'Un apunte' : `${r.sinAcreditar.length} apuntes`} de este aparato no
            {r.sinAcreditar.length === 1 ? ' coincide' : ' coinciden'} con lo que hay en la nube ni con el original
            que la nube conoce (vendrá de una copia restaurada). No se ha tocado nada; restaura la copia del
            aparato que lo apuntó para recuperar el original.
          </Aviso>
        )}
        {r && r.archivosOmitidos.length > 0 && (
          <Aviso tono="flojo">
            {r.archivosOmitidos.length} archivo(s) no han subido: {r.archivosOmitidos[0].motivo}. Siguen en este aparato.
          </Aviso>
        )}
        <button type="button" className="primario" disabled={ocupado || sinc.fase === 'en_curso'} onClick={() => void hacer(sincronizarAhora)}>
          Sincronizar ahora
        </button>
        {v.rol !== 'lector' && (
          <>
            <Alcances
              alcance={alcance}
              cambiar={(a) => {
                setAlcance(a);
                nube.cambiarAlcance(a);
              }}
            />
            <p className="ayuda">Un cambio de alcance vale para lo que suba a partir de ahora; lo ya subido no se retira solo.</p>
          </>
        )}
        <button type="button" className="secundario" disabled={ocupado} onClick={() => void hacer(nube.desactivar, 'Este aparato ya no sincroniza el cuaderno. No se ha borrado nada, ni aquí ni en la nube.')}>
          Dejar de sincronizar en este aparato
        </button>
      </Bloque>

      {conflictos.length > 0 && (
        <Bloque titulo="Dos versiones de lo mismo">
          <p className="tenue">
            Dos aparatos cambiaron lo mismo sin haberse visto. No se ha perdido ninguna: están las
            dos, y se enseña la más reciente. Míralas y, si hace falta, corrige el texto a mano.
          </p>
          {conflictos.map((c) => (
            <Conflicto key={c.conflicto_id} c={c} hacer={hacer} ocupado={ocupado} />
          ))}
        </Bloque>
      )}

      {v.rol === 'propietario' && <Compartir cuaderno={v.cuaderno} hacer={hacer} ocupado={ocupado} nombre={nombre} />}
    </>
  );
}

function Conflicto({ c, hacer, ocupado }: { c: ConflictoNube; hacer: Hacer; ocupado: boolean }) {
  const [versiones, setVersiones] = useState<Awaited<ReturnType<typeof nube.versionesDe>>>([]);
  useEffect(() => {
    void nube.versionesDe(c).then(setVersiones);
  }, [c]);
  return (
    <div className="tarjeta">
      {versiones.map((x) => (
        <p key={x.suceso}>
          <span className="tenue">
            {x.aparato} · {fecha(x.cuando)}
          </span>
          <br />
          {x.valor}
        </p>
      ))}
      <button type="button" className="secundario" disabled={ocupado} onClick={() => void hacer(() => nube.resolverConflicto(c.conflicto_id))}>
        Ya lo he mirado
      </button>
    </div>
  );
}

function Compartir({ cuaderno, nombre, hacer, ocupado }: { cuaderno: string; nombre: string; hacer: Hacer; ocupado: boolean }) {
  const [correo, setCorreo] = useState('');
  const [rol, setRol] = useState<'lector' | 'editor'>('lector');
  const [gente, setGente] = useState<Miembro[]>([]);
  const [pendientes, setPendientes] = useState<Invitacion[]>([]);
  const [borrando, setBorrando] = useState('');
  useEffect(() => {
    void nube.miembros(cuaderno).then(setGente, () => undefined);
    void nube.invitacionesDe(cuaderno).then(setPendientes, () => undefined);
  }, [cuaderno]);
  return (
    <>
      <Bloque titulo="Compartir">
        <p className="tenue">
          Solo tú invitas y solo tú retiras el acceso. Quien lee, ve el cuaderno; quien edita,
          además añade apuntes con su nombre. La invitación vale para ese correo y caduca en siete días.
        </p>
        {gente.map((m) => (
          <div key={m.usuario} className="tarjeta nube-fila">
            <span>
              <strong>{m.correo}</strong>
              <br />
              <span className="tenue">{m.rol === 'editor' ? 'Puede editar' : 'Solo lectura'} · desde {fecha(m.desde)}</span>
            </span>
            <span className="nube-acciones">
              <button type="button" className="secundario compacto" disabled={ocupado} onClick={() => void hacer(() => nube.cambiarRol(cuaderno, m.usuario, m.rol === 'editor' ? 'lector' : 'editor'))}>
                {m.rol === 'editor' ? 'Pasar a lectura' : 'Dejar editar'}
              </button>
              <button type="button" className="secundario compacto" disabled={ocupado} onClick={() => void hacer(() => nube.retirar(cuaderno, m.usuario), `${m.correo} ya no tiene acceso. Lo que bajó antes a su aparato, lo conserva.`)}>
                Retirar acceso
              </button>
            </span>
          </div>
        ))}
        {pendientes.map((i) => (
          <div key={i.invitacion_id} className="tarjeta nube-fila">
            <span>
              {i.correo}
              <br />
              <span className="tenue">Invitación pendiente ({i.rol === 'editor' ? 'editar' : 'lectura'}) · caduca {fecha(i.caduca_en)}</span>
            </span>
            <button type="button" className="secundario compacto" disabled={ocupado} onClick={() => void hacer(() => nube.revocarInvitacion(i.invitacion_id))}>
              Anular
            </button>
          </div>
        ))}
        <label className="campo">
          <span>Invitar a</span>
          <input type="email" inputMode="email" value={correo} onChange={(e) => setCorreo(e.target.value)} placeholder="correo de la otra persona" />
        </label>
        <label className="campo">
          <span>Podrá</span>
          <select value={rol} onChange={(e) => setRol(e.target.value as 'lector' | 'editor')}>
            <option value="lector">Solo ver</option>
            <option value="editor">Ver y editar</option>
          </select>
        </label>
        <button
          type="button"
          className="secundario"
          disabled={ocupado || !/.+@.+\..+/.test(correo)}
          onClick={() => void hacer(async () => { await nube.invitar(cuaderno, correo, rol, 7); setCorreo(''); }, 'Invitación creada. La otra persona la verá al entrar con ese correo.')}
        >
          Invitar
        </button>
      </Bloque>

      <Bloque titulo="Eliminar de la nube">
        <p className="tenue">
          Borra de la nube el cuaderno, sus fotos y sus audios, para ti y para quien lo compartías.
          No se puede deshacer ni volver a subir con el mismo cuaderno. <strong>En este aparato no
          se borra nada.</strong> Guarda antes una copia.
        </p>
        <label className="campo">
          <span>Escribe el nombre del cuaderno para confirmar</span>
          <input value={borrando} onChange={(e) => setBorrando(e.target.value)} placeholder={nombre} />
        </label>
        <button type="button" className="peligro" disabled={ocupado || borrando.trim() !== nombre.trim()} onClick={() => void hacer(() => nube.eliminarDeLaNube(cuaderno), 'Eliminado de la nube. El cuaderno sigue en este aparato.')}>
          Eliminar de la nube
        </button>
      </Bloque>
    </>
  );
}

function EnLaNube({ hacer, ocupado, observador }: { hacer: Hacer; ocupado: boolean; observador: string }) {
  const [lista, setLista] = useState<CuadernoNube[] | null>(null);
  const [invitaciones, setInvitaciones] = useState<Invitacion[]>([]);
  const [nombre, setNombre] = useState(observador);
  useEffect(() => {
    void nube.cuadernos().then(setLista, () => setLista([]));
    void nube.misInvitaciones().then(setInvitaciones, () => undefined);
  }, []);
  const aqui = cuadernoId();
  const otros = (lista ?? []).filter((c) => c.cuaderno_id !== aqui);
  if (invitaciones.length === 0 && otros.length === 0) return null;
  return (
    <Bloque titulo="Cuadernos en tu cuenta">
      {invitaciones.map((i) => (
        <div key={i.invitacion_id} className="tarjeta nube-fila">
          <span>
            Te invitan a un cuaderno ({i.rol === 'editor' ? 'ver y editar' : 'solo ver'})
            <br />
            <span className="tenue">Caduca {fecha(i.caduca_en)}. Aceptar no baja nada a este aparato.</span>
          </span>
          <button type="button" className="secundario compacto" disabled={ocupado} onClick={() => void hacer(() => nube.aceptarInvitacion(i.invitacion_id), 'Invitación aceptada.')}>
            Aceptar
          </button>
        </div>
      ))}
      {otros.length > 0 && !observador && (
        <label className="campo">
          <span>Tu nombre en este aparato</span>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Para firmar lo que apuntes aquí" />
        </label>
      )}
      {otros.map((c) => (
        <div key={c.cuaderno_id} className="tarjeta nube-fila">
          <span>
            <strong>{c.nombre}</strong>
            <br />
            <span className="tenue">{PAPEL[c.rol]}</span>
          </span>
          <span className="nube-acciones">
            <button type="button" className="secundario compacto" disabled={ocupado || !(observador || nombre).trim()} onClick={() => void hacer(() => nube.abrirAqui(c, (observador || nombre).trim()))}>
              Abrir en este aparato
            </button>
            {c.rol !== 'propietario' && (
              <button type="button" className="secundario compacto" disabled={ocupado} onClick={() => void hacer(() => nube.salirDe(c.cuaderno_id), 'Has salido de ese cuaderno.')}>
                Salir
              </button>
            )}
          </span>
        </div>
      ))}
    </Bloque>
  );
}

function BorrarCuenta({ hacer, ocupado }: { hacer: Hacer; ocupado: boolean }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <Bloque titulo="Borrar la cuenta">
      {!abierto ? (
        <button type="button" className="enlace" onClick={() => setAbierto(true)}>
          Quiero borrar mi cuenta
        </button>
      ) : (
        <>
          <p className="tenue">
            Antes elimina de la nube tus cuadernos (arriba). Si añadiste apuntes o fotos al cuaderno
            de otra persona, la cuenta no se puede borrar desde aquí: lo que aportaste es parte de su
            registro. Borrar la cuenta quita tu acceso a los que te compartían y no se puede deshacer.
            Lo que hay en tus aparatos se queda.
          </p>
          <button type="button" className="peligro" disabled={ocupado} onClick={() => void hacer(async () => { await nube.eliminarCuenta(); await salir().catch(() => undefined); }, 'Cuenta borrada.')}>
            Borrar mi cuenta
          </button>
        </>
      )}
    </Bloque>
  );
}

function PerfilesLocales() {
  const otros = perfiles();
  const activo = perfilActivo();
  if (otros.length === 0) return null;
  return (
    <Bloque titulo="Cuadernos en este aparato">
      <p className="tenue">Cada uno tiene su propio almacén; cambiar de cuaderno recarga la aplicación.</p>
      <div className="tarjeta nube-fila">
        <span>
          <strong>El cuaderno de este aparato</strong>
        </span>
        {activo === PERFIL_PRINCIPAL ? <span className="etiqueta bien">abierto</span> : (
          <button type="button" className="secundario compacto" onClick={() => cambiarDePerfil(PERFIL_PRINCIPAL)}>Abrir</button>
        )}
      </div>
      {otros.map((p) => (
        <div key={p.id} className="tarjeta nube-fila">
          <span>
            <strong>{p.nombre}</strong>
            <br />
            <span className="tenue">traído de la nube</span>
          </span>
          {activo === p.id ? <span className="etiqueta bien">abierto</span> : (
            <button type="button" className="secundario compacto" onClick={() => cambiarDePerfil(p.id)}>Abrir</button>
          )}
        </div>
      ))}
    </Bloque>
  );
}
