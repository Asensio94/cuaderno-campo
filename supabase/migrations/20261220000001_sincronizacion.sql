-- Sincronización opcional del Cuaderno de campo (docs/sincronizacion/diseno.md).
--
-- Reglas de fondo, que todo lo de abajo aplica en el servidor y no en el cliente:
--
--   1. Un cuaderno es privado al crearse: solo lo ve su propietario.
--   2. Tres papeles por cuaderno: propietario, editor y lector. Solo el propietario invita,
--      revoca, cambia papeles y elimina el cuaderno.
--   3. Las lecturas van por RLS (seguridad a nivel de fila). Las escrituras no tienen política:
--      van todas por funciones que comprueban el papel, de modo que no hay forma de escribir
--      «por la tabla» saltándose una comprobación.
--   4. El registro de sucesos es de solo añadir también aquí. La única corrección admitida es
--      redactar la carga de un suceso propio (quitarle coordenadas), nunca cambiar lo que dice.
--   5. Los archivos siguen las mismas reglas que las filas, por la ruta: `<cuaderno>/<clase>/<hash>`.

create extension if not exists pgcrypto with schema extensions;

-- --- Tablas ---------------------------------------------------------------------------------

create table public.cuaderno (
  cuaderno_id  text primary key check (cuaderno_id ~ '^[0-9a-f-]{36}$'),
  propietario  uuid not null references auth.users (id) on delete restrict,
  nombre       text not null check (char_length(nombre) between 1 and 200),
  -- Techo de almacenamiento de archivos del cuaderno. Es el freno del gasto involuntario: al
  -- llegar, las subidas se rechazan y el cuaderno sigue funcionando en local.
  tope_bytes   bigint not null default 524288000 check (tope_bytes >= 0),
  creado_en    timestamptz not null default now()
);

-- Un cuaderno eliminado no resucita: su identificador queda aquí y ni su antiguo propietario ni
-- un aparato que no se enteró pueden volver a crearlo o a subirle sucesos.
create table public.cuaderno_eliminado (
  cuaderno_id  text primary key,
  eliminado_en timestamptz not null default now()
);

create table public.miembro (
  cuaderno_id text not null references public.cuaderno (cuaderno_id) on delete cascade,
  usuario     uuid not null references auth.users (id) on delete cascade,
  rol         text not null check (rol in ('lector', 'editor')),
  -- El correo con que se le invitó: el propietario ya lo conoce, y así ve a quién dio acceso
  -- sin que nadie pueda leer la tabla de usuarios.
  correo      text not null,
  desde       timestamptz not null default now(),
  primary key (cuaderno_id, usuario)
);
create index miembro_usuario on public.miembro (usuario);

create table public.invitacion (
  invitacion_id uuid primary key default gen_random_uuid(),
  cuaderno_id   text not null references public.cuaderno (cuaderno_id) on delete cascade,
  -- Vinculada al destinatario: solo la acepta la cuenta cuyo correo confirmado es este.
  correo        text not null check (correo = lower(correo) and correo like '%_@_%'),
  rol           text not null check (rol in ('lector', 'editor')),
  creada_en     timestamptz not null default now(),
  caduca_en     timestamptz not null,
  revocada_en   timestamptz,
  aceptada_en   timestamptz,
  aceptada_por  uuid references auth.users (id) on delete set null
);
create index invitacion_cuaderno on public.invitacion (cuaderno_id);
create index invitacion_correo on public.invitacion (correo);

-- Cada aparato pertenece a una cuenta dentro de un cuaderno. El primero que sube con un
-- identificador se lo queda; otra cuenta con el mismo identificador se rechaza. Es lo que
-- impide que dos cuentas se mezclen en una misma cadena de `seq`.
create table public.dispositivo (
  cuaderno_id    text not null references public.cuaderno (cuaderno_id) on delete cascade,
  dispositivo_id text not null check (char_length(dispositivo_id) between 1 and 64),
  usuario        uuid not null references auth.users (id) on delete cascade,
  visto_en       timestamptz not null default now(),
  primary key (cuaderno_id, dispositivo_id)
);

-- El registro. Las mismas columnas que el almacén del teléfono (nucleo/generado), más quién lo
-- subió y si la carga va redactada. La carga es texto, no jsonb: el hash cubre esos bytes.
create table public.suceso (
  cuaderno_id     text not null references public.cuaderno (cuaderno_id) on delete cascade,
  suceso_id       text not null check (char_length(suceso_id) between 1 and 64),
  dispositivo_id  text not null,
  hlc             text not null check (char_length(hlc) <= 128),
  seq             bigint not null check (seq >= 1),
  registrado_en   text not null check (char_length(registrado_en) <= 64),
  tipo            text not null check (char_length(tipo) <= 64),
  tipo_version    bigint not null default 1,
  sujeto_tipo     text not null check (char_length(sujeto_tipo) <= 64),
  sujeto_id       text not null check (char_length(sujeto_id) <= 64),
  carga           text not null check (octet_length(carga) <= 262144),
  carga_sha256    text not null check (carga_sha256 ~ '^[0-9a-f]{64}$'),
  anterior_sha256 text check (anterior_sha256 is null or anterior_sha256 ~ '^[0-9a-f]{64}$'),
  -- La carga no es la que escribió el aparato: se le quitaron o generalizaron coordenadas antes
  -- de salir de él (cliente/src/sinc/redaccion.ts). `original_sha256` es el hash de la original,
  -- para que el aparato de origen reconozca su suceso.
  redactado       boolean not null default false,
  original_sha256 text check (original_sha256 is null or original_sha256 ~ '^[0-9a-f]{64}$'),
  autor           uuid not null references auth.users (id) on delete restrict,
  recibido_en     timestamptz not null default now(),
  primary key (cuaderno_id, suceso_id),
  unique (cuaderno_id, dispositivo_id, seq),
  foreign key (cuaderno_id, dispositivo_id)
    references public.dispositivo (cuaderno_id, dispositivo_id) on delete cascade
);

-- Para saber quién adjuntó cada medio (quién puede subir su archivo) sin recorrer el registro.
create index suceso_tipo_autor on public.suceso (cuaderno_id, tipo, autor);

-- Qué archivos hay de cada medio. `hash` es el del medio en el registro (el del fichero tal
-- como se capturó); `sha256_subido` es el de los bytes que hay en el cubo, que no son los mismos
-- cuando a la foto se le quitaron los metadatos antes de subirla.
create table public.objeto (
  cuaderno_id   text not null references public.cuaderno (cuaderno_id) on delete cascade,
  hash          text not null check (hash ~ '^[0-9a-f]{64}$'),
  clase         text not null check (clase in ('original', 'mini')),
  sha256_subido text not null check (sha256_subido ~ '^[0-9a-f]{64}$'),
  bytes         bigint not null check (bytes > 0),
  formato       text not null check (char_length(formato) <= 100),
  saneado       boolean not null,
  subido_por    uuid not null references auth.users (id) on delete restrict,
  subido_en     timestamptz not null default now(),
  primary key (cuaderno_id, hash, clase)
);

-- Dos aparatos cambiaron lo mismo sin haberse visto. Las dos versiones están en el registro;
-- esta fila solo dice que alguien tiene que mirarlas.
create table public.conflicto (
  conflicto_id  uuid primary key default gen_random_uuid(),
  cuaderno_id   text not null references public.cuaderno (cuaderno_id) on delete cascade,
  sujeto_tipo   text not null,
  sujeto_id     text not null,
  campo         text not null,
  suceso_a      text not null,
  suceso_b      text not null,
  detectado_por uuid not null references auth.users (id) on delete cascade,
  detectado_en  timestamptz not null default now(),
  resuelto_en   timestamptz,
  unique (cuaderno_id, suceso_a, suceso_b, campo)
);

-- --- Quién es quién ---------------------------------------------------------------------------

-- El papel de quien llama en un cuaderno, o null. `security definer` porque las políticas de
-- las tablas la llaman y, si leyese con los permisos del que llama, se llamaría a sí misma.
create function public.rol_en(p_cuaderno text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when c.propietario = (select auth.uid()) then 'propietario'
    else (select m.rol from public.miembro m
          where m.cuaderno_id = c.cuaderno_id and m.usuario = (select auth.uid()))
  end
  from public.cuaderno c
  where c.cuaderno_id = p_cuaderno;
$$;

create function public.mi_correo() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null;
$$;

create function public.exigir_sesion() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  yo uuid := (select auth.uid());
begin
  if yo is null then
    raise exception 'hace falta una sesión' using errcode = '42501';
  end if;
  return yo;
end;
$$;

create function public.exigir_rol(p_cuaderno text, p_roles text[]) returns text
language plpgsql stable set search_path = '' as $$
declare
  rol text;
begin
  perform public.exigir_sesion();
  rol := public.rol_en(p_cuaderno);
  -- El mismo mensaje exista o no el cuaderno: quien prueba identificadores no aprende cuáles hay.
  if rol is null or not (rol = any (p_roles)) then
    raise exception 'sin permiso sobre ese cuaderno' using errcode = '42501';
  end if;
  return rol;
end;
$$;

-- --- RLS: lecturas ----------------------------------------------------------------------------

alter table public.cuaderno           enable row level security;
alter table public.cuaderno_eliminado enable row level security;
alter table public.miembro            enable row level security;
alter table public.invitacion         enable row level security;
alter table public.dispositivo        enable row level security;
alter table public.suceso             enable row level security;
alter table public.objeto             enable row level security;
alter table public.conflicto          enable row level security;

create policy cuaderno_ver on public.cuaderno for select to authenticated
  using (public.rol_en(cuaderno_id) is not null);

-- El propietario ve a todos los miembros; cada miembro, solo su propia fila.
create policy miembro_ver on public.miembro for select to authenticated
  using (usuario = (select auth.uid()) or public.rol_en(cuaderno_id) = 'propietario');

-- El propietario ve las invitaciones de su cuaderno; el destinatario, las suyas.
create policy invitacion_ver on public.invitacion for select to authenticated
  using (public.rol_en(cuaderno_id) = 'propietario' or correo = public.mi_correo());

create policy dispositivo_ver on public.dispositivo for select to authenticated
  using (public.rol_en(cuaderno_id) is not null);

create policy suceso_ver on public.suceso for select to authenticated
  using (public.rol_en(cuaderno_id) is not null);

create policy objeto_ver on public.objeto for select to authenticated
  using (public.rol_en(cuaderno_id) is not null);

create policy conflicto_ver on public.conflicto for select to authenticated
  using (public.rol_en(cuaderno_id) is not null);

-- `cuaderno_eliminado` no tiene política: nadie la lee desde fuera.

-- Sin políticas de escritura a propósito, y además sin el permiso: dos cerrojos.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.cuaderno, public.miembro, public.invitacion, public.dispositivo,
  public.suceso, public.objeto, public.conflicto to authenticated;

-- --- Cuadernos --------------------------------------------------------------------------------

create function public.crear_cuaderno(p_cuaderno text, p_nombre text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
begin
  -- El mismo mensaje que «es de otro»: quien prueba un identificador no aprende si existió.
  if exists (select 1 from public.cuaderno_eliminado e where e.cuaderno_id = p_cuaderno) then
    raise exception 'sin permiso sobre ese cuaderno' using errcode = '42501';
  end if;
  -- Dos altas simultáneas de la misma cuenta no se saltan el tope.
  perform pg_advisory_xact_lock(hashtextextended('cuadernos/' || yo::text, 0));
  if exists (select 1 from public.cuaderno c where c.cuaderno_id = p_cuaderno) then
    -- Idempotente para su propietario; para cualquier otro, el mismo «sin permiso» de siempre.
    perform public.exigir_rol(p_cuaderno, array['propietario']);
    return;
  end if;
  if (select count(*) from public.cuaderno c where c.propietario = yo) >= 10 then
    raise exception 'límite de cuadernos por cuenta alcanzado' using errcode = '53400';
  end if;
  insert into public.cuaderno (cuaderno_id, propietario, nombre) values (p_cuaderno, yo, p_nombre);
end;
$$;

-- Eliminar es del propietario y no se deshace. Exige que los archivos ya estén borrados (los
-- borra el cliente por la API de Storage, que es la única vía que libera el espacio de verdad):
-- así no quedan objetos huérfanos ocupando y cobrando sin fila que los nombre.
create function public.eliminar_cuaderno(p_cuaderno text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  quedan bigint;
begin
  perform public.exigir_rol(p_cuaderno, array['propietario']);
  select count(*) into quedan from storage.objects o
    where o.bucket_id = 'medios' and o.name like p_cuaderno || '/%';
  if quedan > 0 then
    raise exception 'quedan % archivos en el cuaderno; bórralos antes', quedan using errcode = '55006';
  end if;
  insert into public.cuaderno_eliminado (cuaderno_id) values (p_cuaderno)
    on conflict (cuaderno_id) do nothing;
  delete from public.cuaderno c where c.cuaderno_id = p_cuaderno;
end;
$$;

-- --- Invitaciones y miembros ------------------------------------------------------------------

create function public.invitar(p_cuaderno text, p_correo text, p_rol text, p_dias integer default 7)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_correo text := lower(trim(p_correo));
  nueva uuid;
begin
  perform public.exigir_rol(p_cuaderno, array['propietario']);
  if p_rol not in ('lector', 'editor') then
    raise exception 'papel desconocido: %', p_rol using errcode = '22023';
  end if;
  if p_dias is null or p_dias < 1 or p_dias > 30 then
    raise exception 'la invitación caduca entre 1 y 30 días' using errcode = '22023';
  end if;
  if v_correo = public.mi_correo() then
    raise exception 'no puedes invitarte a tu propio cuaderno' using errcode = '22023';
  end if;
  if (select count(*) from public.invitacion i
      where i.cuaderno_id = p_cuaderno and i.aceptada_en is null and i.revocada_en is null
        and i.caduca_en > now()) >= 20 then
    raise exception 'demasiadas invitaciones pendientes' using errcode = '53400';
  end if;
  -- Una invitación viva por correo y cuaderno: la nueva sustituye a la anterior. Si no, retirar
  -- a alguien o bajarle el papel dejaría una invitación vieja con la que volver a entrar.
  update public.invitacion i set revocada_en = now()
    where i.cuaderno_id = p_cuaderno and i.correo = v_correo
      and i.aceptada_en is null and i.revocada_en is null;
  insert into public.invitacion (cuaderno_id, correo, rol, caduca_en)
    values (p_cuaderno, v_correo, p_rol, now() + make_interval(days => p_dias))
    returning invitacion_id into nueva;
  return nueva;
end;
$$;

create function public.revocar_invitacion(p_invitacion uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  cuaderno text;
begin
  select i.cuaderno_id into cuaderno from public.invitacion i where i.invitacion_id = p_invitacion;
  perform public.exigir_rol(coalesce(cuaderno, ''), array['propietario']);
  update public.invitacion i set revocada_en = now()
    where i.invitacion_id = p_invitacion and i.revocada_en is null and i.aceptada_en is null;
end;
$$;

create function public.aceptar_invitacion(p_invitacion uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
  correo text := public.mi_correo();
  inv public.invitacion%rowtype;
begin
  select * into inv from public.invitacion i where i.invitacion_id = p_invitacion for update;
  -- Un solo mensaje para «no existe», «no es para ti», «caducó» y «se revocó»: quien tiene un
  -- identificador de invitación ajeno no aprende nada de ella.
  if not found or correo is null or inv.correo <> correo or inv.revocada_en is not null
     or inv.aceptada_en is not null or inv.caduca_en <= now() then
    raise exception 'la invitación no es válida' using errcode = '42501';
  end if;
  if exists (select 1 from public.cuaderno c
             where c.cuaderno_id = inv.cuaderno_id and c.propietario = yo) then
    raise exception 'la invitación no es válida' using errcode = '42501';
  end if;
  insert into public.miembro (cuaderno_id, usuario, rol, correo)
    values (inv.cuaderno_id, yo, inv.rol, inv.correo)
    on conflict (cuaderno_id, usuario) do update set rol = excluded.rol;
  update public.invitacion i set aceptada_en = now(), aceptada_por = yo
    where i.invitacion_id = p_invitacion;
  return inv.cuaderno_id;
end;
$$;

create function public.cambiar_rol(p_cuaderno text, p_usuario uuid, p_rol text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol(p_cuaderno, array['propietario']);
  if p_rol not in ('lector', 'editor') then
    raise exception 'papel desconocido: %', p_rol using errcode = '22023';
  end if;
  update public.miembro m set rol = p_rol where m.cuaderno_id = p_cuaderno and m.usuario = p_usuario;
  -- Una invitación pendiente a esa persona con otro papel deja de valer.
  update public.invitacion i set revocada_en = now()
    where i.cuaderno_id = p_cuaderno and i.aceptada_en is null and i.revocada_en is null
      and i.correo = (select m.correo from public.miembro m
                      where m.cuaderno_id = p_cuaderno and m.usuario = p_usuario);
end;
$$;

-- Revocar el acceso de alguien. Surte efecto en la siguiente petición: el papel se consulta en
-- cada lectura, no viaja en la sesión.
create function public.retirar_miembro(p_cuaderno text, p_usuario uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol(p_cuaderno, array['propietario']);
  -- Retirar el acceso anula también lo que esa persona tuviese pendiente de aceptar.
  update public.invitacion i set revocada_en = now()
    where i.cuaderno_id = p_cuaderno and i.aceptada_en is null and i.revocada_en is null
      and i.correo = (select m.correo from public.miembro m
                      where m.cuaderno_id = p_cuaderno and m.usuario = p_usuario);
  delete from public.miembro m where m.cuaderno_id = p_cuaderno and m.usuario = p_usuario;
end;
$$;

create function public.salir_de_cuaderno(p_cuaderno text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
begin
  delete from public.miembro m where m.cuaderno_id = p_cuaderno and m.usuario = yo;
end;
$$;

-- --- El registro ------------------------------------------------------------------------------

create function public.sha256_hex(p_texto text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(p_texto, 'UTF8'), 'sha256'), 'hex');
$$;

-- Hasta dónde tiene el servidor el registro de cada aparato. Es lo que el cliente compara con lo
-- suyo para saber qué subir y qué bajar: la cola de subida es el propio registro local.
create function public.cursores(p_cuaderno text)
returns table (dispositivo_id text, seq bigint, propio boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_rol(p_cuaderno, array['propietario', 'editor', 'lector']);
  return query
    select d.dispositivo_id,
           coalesce((select max(s.seq) from public.suceso s
                     where s.cuaderno_id = d.cuaderno_id and s.dispositivo_id = d.dispositivo_id), 0),
           d.usuario = (select auth.uid())
    from public.dispositivo d
    where d.cuaderno_id = p_cuaderno;
end;
$$;

-- Sube un lote de sucesos de un aparato. Idempotente: lo que ya estaba idéntico se cuenta como
-- repetido; lo que ya estaba distinto, o deja un hueco en el `seq`, para el lote entero.
create function public.subir_sucesos(p_cuaderno text, p_lote jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
  e jsonb;
  dueno uuid;
  ya public.suceso%rowtype;
  esperado bigint;
  nuevos integer := 0;
  repetidos integer := 0;
  v_dispositivo text;
  v_seq bigint;
  v_carga text;
  v_sha text;
begin
  perform public.exigir_rol(p_cuaderno, array['propietario', 'editor']);
  if jsonb_typeof(p_lote) <> 'array' or jsonb_array_length(p_lote) > 500 then
    raise exception 'el lote es una lista de hasta 500 sucesos' using errcode = '22023';
  end if;
  -- Techo de filas por cuaderno: un cuaderno personal de muchos años no llega; un cliente
  -- averiado o malintencionado, sí, y la base es lo que más cuesta recuperar si se llena.
  if (select count(*) from public.suceso s where s.cuaderno_id = p_cuaderno)
     + jsonb_array_length(p_lote) > 250000 then
    raise exception 'el cuaderno ha llegado a su tope de apuntes en la nube' using errcode = '53400';
  end if;

  for e in
    select value from jsonb_array_elements(p_lote) as t(value)
    order by value ->> 'dispositivo_id', (value ->> 'seq')::bigint
  loop
    v_dispositivo := e ->> 'dispositivo_id';
    v_seq := (e ->> 'seq')::bigint;
    v_carga := e ->> 'carga';
    v_sha := e ->> 'carga_sha256';

    if (e ->> 'cuaderno_id') is distinct from p_cuaderno then
      raise exception 'el suceso % no es de este cuaderno', e ->> 'suceso_id' using errcode = '22023';
    end if;
    if v_carga is null or public.sha256_hex(v_carga) <> v_sha then
      raise exception 'el suceso % no cuadra con su hash', e ->> 'suceso_id' using errcode = '22023';
    end if;
    -- El reloj lógico lleva dentro el aparato: los dos tienen que decir el mismo.
    if v_dispositivo is null or v_dispositivo !~ '^[A-Za-z0-9_-]{1,64}$'
       or coalesce(e ->> 'hlc', '') <> substr(e ->> 'hlc', 1, 20) || v_dispositivo
       or (e ->> 'hlc') !~ '^[0-9]{13}-[0-9]{5}-' then
      raise exception 'el suceso % trae un reloj que no es de su aparato', e ->> 'suceso_id' using errcode = '22023';
    end if;
    begin
      perform v_carga::jsonb;
    exception when others then
      raise exception 'el suceso % no trae una carga JSON', e ->> 'suceso_id' using errcode = '22023';
    end;

    -- Un aparato, una cuenta. El cerrojo serializa dos subidas simultáneas del mismo aparato.
    perform pg_advisory_xact_lock(hashtextextended(p_cuaderno || '/' || v_dispositivo, 0));
    select d.usuario into dueno from public.dispositivo d
      where d.cuaderno_id = p_cuaderno and d.dispositivo_id = v_dispositivo;
    if not found then
      if (select count(*) from public.dispositivo d where d.cuaderno_id = p_cuaderno) >= 100 then
        raise exception 'demasiados aparatos en este cuaderno' using errcode = '53400';
      end if;
      insert into public.dispositivo (cuaderno_id, dispositivo_id, usuario)
        values (p_cuaderno, v_dispositivo, yo);
    elsif dueno <> yo then
      raise exception 'el aparato % es de otra cuenta', v_dispositivo using errcode = '42501';
    end if;

    select * into ya from public.suceso s
      where s.cuaderno_id = p_cuaderno and s.suceso_id = e ->> 'suceso_id';
    if found then
      if ya.dispositivo_id = v_dispositivo and ya.seq = v_seq
         and (ya.carga_sha256 = v_sha or ya.original_sha256 = coalesce(e ->> 'original_sha256', v_sha)) then
        repetidos := repetidos + 1;
        continue;
      end if;
      raise exception 'el suceso % ya está con otro contenido', ya.suceso_id using errcode = '23505';
    end if;

    select coalesce(max(s.seq), 0) + 1 into esperado from public.suceso s
      where s.cuaderno_id = p_cuaderno and s.dispositivo_id = v_dispositivo;
    if v_seq <> esperado then
      -- P0001 con este texto es lo que el cliente reconoce para volver a pedir los cursores.
      raise exception 'hueco en el registro de %: se esperaba seq % y llegó %',
        v_dispositivo, esperado, v_seq using errcode = 'P0001', hint = 'cursor';
    end if;

    insert into public.suceso (cuaderno_id, suceso_id, dispositivo_id, hlc, seq, registrado_en,
      tipo, tipo_version, sujeto_tipo, sujeto_id, carga, carga_sha256, anterior_sha256,
      redactado, original_sha256, autor)
    values (p_cuaderno, e ->> 'suceso_id', v_dispositivo, e ->> 'hlc', v_seq, e ->> 'registrado_en',
      e ->> 'tipo', coalesce((e ->> 'tipo_version')::bigint, 1), e ->> 'sujeto_tipo', e ->> 'sujeto_id',
      v_carga, v_sha, e ->> 'anterior_sha256',
      coalesce((e ->> 'redactado')::boolean, false), e ->> 'original_sha256', yo);
    nuevos := nuevos + 1;
  end loop;

  update public.dispositivo d set visto_en = now()
    where d.cuaderno_id = p_cuaderno and d.usuario = yo
      and d.dispositivo_id in (select value ->> 'dispositivo_id' from jsonb_array_elements(p_lote) as t(value));
  return jsonb_build_object('nuevos', nuevos, 'repetidos', repetidos);
end;
$$;

-- Redactar un suceso ya subido: cuando una observación pasa a ser sensible después de haberse
-- sincronizado con su posición exacta. Solo quien lo subió, y solo para quitar detalle: la carga
-- nueva no puede traer ninguna clave que la anterior no tuviese, y todo lo que no sea posición
-- tiene que quedar idéntico. Así esta función no sirve para reescribir un apunte, que es lo que
-- el registro de solo añadir existe para impedir. Las copias que otros aparatos ya bajaron no
-- cambian.
create function public.redactar_suceso(p_cuaderno text, p_suceso text, p_carga text, p_sha256 text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
  ya public.suceso%rowtype;
  vieja jsonb;
  nueva jsonb;
  clave text;
  -- Lo único que una redacción puede cambiar (cliente/src/sinc/redaccion.ts).
  redactables constant text[] := array['dwc:decimalLatitude', 'dwc:decimalLongitude',
    'dwc:coordinateUncertaintyInMeters', 'cdc:recorrido'];
begin
  perform public.exigir_rol(p_cuaderno, array['propietario', 'editor']);
  select * into ya from public.suceso s
    where s.cuaderno_id = p_cuaderno and s.suceso_id = p_suceso for update;
  if not found or ya.autor <> yo then
    raise exception 'sin permiso sobre ese suceso' using errcode = '42501';
  end if;
  if public.sha256_hex(p_carga) <> p_sha256 then
    raise exception 'la carga no cuadra con su hash' using errcode = '22023';
  end if;
  begin
    vieja := ya.carga::jsonb;
    nueva := p_carga::jsonb;
  exception when others then
    raise exception 'la carga no es JSON' using errcode = '22023';
  end;
  if jsonb_typeof(nueva) <> 'object' then
    raise exception 'la carga no es un objeto' using errcode = '22023';
  end if;
  for clave in select jsonb_object_keys(nueva) loop
    if not (vieja ? clave) then
      raise exception 'redactar no añade campos (%)', clave using errcode = '22023';
    end if;
    if not (clave = any (redactables)) and (nueva -> clave) is distinct from (vieja -> clave) then
      raise exception 'redactar solo quita detalle de la posición (%)', clave using errcode = '22023';
    end if;
  end loop;
  update public.suceso s
    set carga = p_carga, carga_sha256 = p_sha256, redactado = true,
        original_sha256 = coalesce(s.original_sha256, ya.carga_sha256)
    where s.cuaderno_id = p_cuaderno and s.suceso_id = p_suceso;
end;
$$;

-- --- Archivos ---------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('medios', 'medios', false, 26214400,
        array['image/jpeg', 'image/png', 'image/webp', 'audio/wav', 'audio/x-wav', 'audio/wave'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- La ruta es el permiso: `<cuaderno>/<original|mini>/<sha256 del medio>`.
create function public.cuaderno_de_ruta(p_ruta text) returns text
language sql immutable set search_path = '' as $$
  select case when p_ruta ~ '^[0-9a-f-]{36}/(original|mini)/[0-9a-f]{64}$'
              then split_part(p_ruta, '/', 1) end;
$$;

create function public.bytes_usados(p_cuaderno text) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o
  where o.bucket_id = 'medios' and o.name like p_cuaderno || '/%';
$$;

-- ¿Adjuntó quien llama un medio con ese hash en ese cuaderno? El archivo de un medio solo lo
-- sube la cuenta que escribió su `medio.adjuntado`: si no, una editora podría ocupar con otra
-- imagen el sitio de una foto que la propietaria aún no ha subido, y no hay forma de pisarla.
create function public.adjunto_mio(p_cuaderno text, p_hash text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.suceso s
    where s.cuaderno_id = p_cuaderno and s.tipo = 'medio.adjuntado'
      and s.autor = (select auth.uid())
      and position('"cdc:hashSha256":"' || p_hash || '"' in s.carga) > 0);
$$;

create function public.puede_subir_archivo(p_ruta text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    public.rol_en(public.cuaderno_de_ruta(p_ruta)) in ('propietario', 'editor')
    and public.adjunto_mio(public.cuaderno_de_ruta(p_ruta), split_part(p_ruta, '/', 3))
    and public.bytes_usados(public.cuaderno_de_ruta(p_ruta))
        < (select c.tope_bytes from public.cuaderno c
           where c.cuaderno_id = public.cuaderno_de_ruta(p_ruta)),
    false);
$$;

create policy medios_ver on storage.objects for select to authenticated
  using (bucket_id = 'medios' and public.rol_en(public.cuaderno_de_ruta(name)) is not null);

create policy medios_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'medios' and public.puede_subir_archivo(name));

-- Sin política de UPDATE: un archivo subido no se sobrescribe. Borrar, solo el propietario
-- (eliminar el cuaderno y la limpieza de subidas a medias).
create policy medios_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'medios' and public.rol_en(public.cuaderno_de_ruta(name)) = 'propietario');

-- Anota un archivo ya subido. Comprueba que está en el cubo y que el tamaño declarado es el real.
create function public.registrar_objeto(p_cuaderno text, p_hash text, p_clase text,
  p_sha256_subido text, p_bytes bigint, p_formato text, p_saneado boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
  real bigint;
begin
  perform public.exigir_rol(p_cuaderno, array['propietario', 'editor']);
  if not public.adjunto_mio(p_cuaderno, p_hash) then
    raise exception 'ese medio no lo adjuntaste tú' using errcode = '42501';
  end if;
  select (o.metadata ->> 'size')::bigint into real from storage.objects o
    where o.bucket_id = 'medios' and o.name = p_cuaderno || '/' || p_clase || '/' || p_hash;
  if not found then
    raise exception 'ese archivo no está subido' using errcode = '22023';
  end if;
  if real is distinct from p_bytes then
    raise exception 'el archivo ocupa % bytes y se declararon %', real, p_bytes using errcode = '22023';
  end if;
  insert into public.objeto (cuaderno_id, hash, clase, sha256_subido, bytes, formato, saneado, subido_por)
    values (p_cuaderno, p_hash, p_clase, p_sha256_subido, p_bytes, p_formato, p_saneado, yo)
    on conflict (cuaderno_id, hash, clase) do nothing;
end;
$$;

-- Quita la anotación de un archivo que ya se ha borrado del cubo: el de un medio que se retiró
-- de su observación. Solo la propietaria, que es la única que borra archivos.
create function public.olvidar_objeto(p_cuaderno text, p_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.exigir_rol(p_cuaderno, array['propietario']);
  if exists (select 1 from storage.objects o where o.bucket_id = 'medios'
             and o.name in (p_cuaderno || '/original/' || p_hash, p_cuaderno || '/mini/' || p_hash)) then
    raise exception 'el archivo sigue en el cubo; bórralo antes' using errcode = '55006';
  end if;
  delete from public.objeto o where o.cuaderno_id = p_cuaderno and o.hash = p_hash;
end;
$$;

-- --- Conflictos -------------------------------------------------------------------------------

create function public.anotar_conflicto(p_cuaderno text, p_sujeto_tipo text, p_sujeto_id text,
  p_campo text, p_suceso_a text, p_suceso_b text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
begin
  perform public.exigir_rol(p_cuaderno, array['propietario', 'editor']);
  -- Un conflicto señala dos apuntes que existen. El propio (`suceso_a`) puede no haber subido
  -- aún, así que solo se exige el que llegó; y un tope, para que nadie llene la tabla de avisos.
  if not exists (select 1 from public.suceso s where s.cuaderno_id = p_cuaderno
                 and s.suceso_id in (p_suceso_a, p_suceso_b)) then
    raise exception 'ese conflicto no señala ningún apunte del cuaderno' using errcode = '22023';
  end if;
  if (select count(*) from public.conflicto c where c.cuaderno_id = p_cuaderno and c.resuelto_en is null) >= 500 then
    return;
  end if;
  insert into public.conflicto (cuaderno_id, sujeto_tipo, sujeto_id, campo, suceso_a, suceso_b, detectado_por)
    values (p_cuaderno, p_sujeto_tipo, p_sujeto_id, p_campo,
            least(p_suceso_a, p_suceso_b), greatest(p_suceso_a, p_suceso_b), yo)
    on conflict (cuaderno_id, suceso_a, suceso_b, campo) do nothing;
end;
$$;

create function public.resolver_conflicto(p_conflicto uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  cuaderno text;
begin
  select c.cuaderno_id into cuaderno from public.conflicto c where c.conflicto_id = p_conflicto;
  perform public.exigir_rol(coalesce(cuaderno, ''), array['propietario', 'editor']);
  update public.conflicto c set resuelto_en = now()
    where c.conflicto_id = p_conflicto and c.resuelto_en is null;
end;
$$;

-- --- La cuenta --------------------------------------------------------------------------------

-- Borra la cuenta de quien llama. Antes tiene que haber eliminado sus cuadernos (con sus
-- archivos): así el borrado de la cuenta no deja nada a nombre de nadie. Sale de los cuadernos
-- ajenos; los sucesos que escribió en ellos se quedan, porque son del cuaderno de otro, pero ya
-- sin su cuenta detrás (ver docs/privacidad/datos.md).
create function public.eliminar_mi_cuenta() returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
begin
  if exists (select 1 from public.cuaderno c where c.propietario = yo) then
    raise exception 'elimina antes tus cuadernos' using errcode = '55006';
  end if;
  if exists (select 1 from public.suceso s where s.autor = yo)
     or exists (select 1 from public.objeto o where o.subido_por = yo) then
    raise exception 'tienes aportaciones en cuadernos ajenos; pide a su propietario que las retire o escribe al responsable'
      using errcode = '55006';
  end if;
  delete from public.miembro m where m.usuario = yo;
  delete from auth.users u where u.id = yo;
end;
$$;

-- --- Permisos de ejecución --------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.rol_en(text), public.mi_correo(),
  public.crear_cuaderno(text, text), public.eliminar_cuaderno(text),
  public.invitar(text, text, text, integer), public.revocar_invitacion(uuid),
  public.aceptar_invitacion(uuid), public.cambiar_rol(text, uuid, text),
  public.retirar_miembro(text, uuid), public.salir_de_cuaderno(text),
  public.cursores(text), public.subir_sucesos(text, jsonb),
  public.redactar_suceso(text, text, text, text),
  public.cuaderno_de_ruta(text), public.puede_subir_archivo(text), public.adjunto_mio(text, text),
  public.registrar_objeto(text, text, text, text, bigint, text, boolean),
  public.olvidar_objeto(text, text),
  public.anotar_conflicto(text, text, text, text, text, text), public.resolver_conflicto(uuid),
  public.eliminar_mi_cuenta()
to authenticated;
-- Las de apoyo no se llaman desde fuera.
revoke execute on function public.exigir_sesion(), public.exigir_rol(text, text[]),
  public.sha256_hex(text), public.bytes_usados(text) from authenticated;
