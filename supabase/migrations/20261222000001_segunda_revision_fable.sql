-- Segunda revisión independiente (Fable) del 21-12-2026: N1, N2, N3, N4 (función), N6, N8 (c y d)
-- y la parte barata de I5. Pruebas: supabase/pruebas/segunda-revision-fable.test.ts.
--
-- Todo lo que se comprueba al entrar un suceso va en el disparador de la M6
-- (`exigir_tipo_conocido`, que aquí se reescribe con el mismo nombre). Un rechazo del disparador
-- para la llamada entera a `subir_sucesos`, igual que cualquier otro rechazo de esa función (hash,
-- reloj de otro aparato, carga que no es JSON, tipo desconocido): el lote no entra a medias y el
-- cliente recibe el mensaje del suceso culpable. Es el comportamiento que ya tenían todos los
-- rechazos por suceso; no hay otro.

-- --- N6 · Cada tipo, su sujeto -----------------------------------------------------------------
-- El sujeto de cada tipo es el del registro (nucleo/generado/terminos.ts, `sujeto`). Sin valor
-- por omisión: un tipo nuevo llega con su migración, y esa migración dice de qué es.
alter table public.tipo_suceso add column sujeto_tipo text;
update public.tipo_suceso t set sujeto_tipo = case
    when t.tipo = 'taxon.resuelto' then 'identificacion'
    else split_part(t.tipo, '.', 1)
  end;
alter table public.tipo_suceso alter column sujeto_tipo set not null;

-- --- N1, N6 e I5 · Lo que se comprueba de cada suceso que entra ------------------------------
create or replace function public.exigir_tipo_conocido() returns trigger
language plpgsql set search_path = '' as $$
declare
  esperado text;
  carga jsonb;
  ms_id bigint;
  ms_registro bigint;
begin
  select t.sujeto_tipo into esperado from public.tipo_suceso t
    where t.tipo = new.tipo and t.tipo_version = new.tipo_version;
  if not found then
    raise exception 'tipo de suceso desconocido: % v%', new.tipo, new.tipo_version using errcode = '22023';
  end if;

  -- N6: el sujeto lo fija el tipo. Una nota sobre una ocurrencia atasca a quien la baja.
  if new.sujeto_tipo is distinct from esperado then
    raise exception 'el suceso % es de tipo % y su sujeto tiene que ser %, no %',
      new.suceso_id, new.tipo, esperado, new.sujeto_tipo using errcode = '22023';
  end if;

  -- N6: la carga es un objeto JSON (un `[]` o un `"x"` atascan igual que un tipo desconocido).
  begin
    carga := new.carga::jsonb;
  exception when others then
    raise exception 'el suceso % no trae una carga JSON', new.suceso_id using errcode = '22023';
  end;
  if jsonb_typeof(carga) <> 'object' then
    raise exception 'el suceso % no trae una carga que sea un objeto', new.suceso_id using errcode = '22023';
  end if;

  -- N1: un reloj de más de un día por delante no entra. Quien lo baja lo adopta, y una marca
  -- como 9999999999999-99999 deja su escritor sin poder escribir en ese cuaderno para siempre.
  -- La forma de la marca la comprueba `subir_sucesos`; aquí solo se mira si es legible.
  if new.hlc ~ '^[0-9]{13}-' then
    if left(new.hlc, 13)::bigint > (extract(epoch from now()) * 1000)::bigint + 86400000 then
      raise exception 'el suceso % trae un reloj de más de un día en el futuro (%)', new.suceso_id, left(new.hlc, 13)
        using errcode = '22023';
    end if;
  end if;

  -- I5 (parte barata): un UUID versión 7 lleva dentro el milisegundo en que se escribió, el mismo
  -- que `registrado_en` (nucleo/registro-ts/escritor.ts). Si no coinciden, alguien tocó el sobre.
  -- Los identificadores de otra versión no se miran.
  if new.suceso_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    ms_id := ('x' || substr(replace(new.suceso_id, '-', ''), 1, 12))::bit(48)::bigint;
    begin
      ms_registro := floor(extract(epoch from new.registrado_en::timestamptz) * 1000)::bigint;
    exception when others then
      ms_registro := null;
    end;
    if ms_registro is distinct from ms_id then
      raise exception 'el suceso % no se registró cuando dice (%)', new.suceso_id, new.registrado_en
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.exigir_tipo_conocido() from public, anon, authenticated;

-- --- N2 · Mis cuadernos, desde la pertenencia ---------------------------------------------------
-- Antes se recorrían todos los cuadernos del servidor llamando a `rol_en` en cada uno (unos
-- 177 µs por cuaderno existente). Es el mismo conjunto: `rol_en` no es nulo exactamente cuando
-- quien consulta es propietario o tiene una fila en `miembro` (sin estados: retirar a alguien
-- borra su fila), y la sesión está viva. La sesión se comprueba una vez por consulta.
create or replace function public.mis_cuadernos() returns setof text
language sql stable security definer set search_path = '' as $$
  with yo as (
    select (select auth.uid()) as id where (select public.sesion_viva())
  )
  select c.cuaderno_id from public.cuaderno c join yo on c.propietario = yo.id
  union
  select m.cuaderno_id from public.miembro m join yo on m.usuario = yo.id;
$$;
create index if not exists cuaderno_propietario on public.cuaderno (propietario);

-- --- N3, N8 (c) y N8 (d) · Redactar ---------------------------------------------------------
-- La malla vigente ya no se deduce de la incertidumbre:
--   - un apunte sin redactar admite cualquier malla, venga con la incertidumbre que venga (una
--     posición de 1.500 m se redacta a 1 km; antes se rechazaba, N3);
--   - en uno ya redactado, la malla vigente es la más fina de la que la posición guardada es
--     centro de celda; solo se admite esa o una más gruesa, también sin campo de incertidumbre
--     (N8 c). Si la posición guardada no es centro de ninguna (se redactó otra cosa, el EXIF o
--     el recorrido), se admite cualquiera.
-- La posición nueva es el centro de su celda en la malla elegida, calculado sobre la guardada:
-- las mallas están anidadas, así que el centro de una celda fina cae en la misma celda gruesa
-- que el punto original. Con la misma malla, la posición no cambia y la incertidumbre ya es
-- max(la guardada, la malla): solo se admite si algo pierde detalle (altitudes).
-- Una llamada que no cambia nada se rechaza (N8 d): marcaría como redactado un apunte intacto.
create or replace function public.redactar_suceso(p_cuaderno text, p_suceso text, p_carga text, p_sha256 text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
  ya public.suceso%rowtype;
  vieja jsonb;
  nueva jsonb;
  clave text;
  posicion constant text[] := array['dwc:decimalLatitude', 'dwc:decimalLongitude'];
  altitudes constant text[] := array['cdc:altitudGpsElipsoidal', 'cdc:altitudGpsExactitud',
    'dwc:minimumElevationInMeters'];
  incertidumbre constant text := 'dwc:coordinateUncertaintyInMeters';
  mallas constant numeric[] := array[0.01, 0.1, 1]::numeric[];
  malla numeric;
  vigente numeric := null;
  metros numeric;
  antes numeric;
  toca_posicion boolean;
  generalizada boolean := false;
  vale boolean;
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
  if p_carga = ya.carga or p_sha256 = ya.carga_sha256 then
    raise exception 'la redacción no cambia nada' using errcode = '22023';
  end if;
  begin
    vieja := ya.carga::jsonb;
    nueva := p_carga::jsonb;
  exception when others then
    raise exception 'la carga no es JSON' using errcode = '22023';
  end;
  if jsonb_typeof(nueva) <> 'object' or jsonb_typeof(vieja) <> 'object' then
    raise exception 'la carga no es un objeto' using errcode = '22023';
  end if;
  if nueva = vieja then
    raise exception 'la redacción no cambia nada' using errcode = '22023';
  end if;

  for clave in select jsonb_object_keys(nueva) loop
    if not (vieja ? clave) then
      raise exception 'redactar no añade campos (%)', clave using errcode = '22023';
    end if;
    if not (clave = any (posicion || array[incertidumbre, 'cdc:recorrido']))
       and (nueva -> clave) is distinct from (vieja -> clave) then
      raise exception 'redactar solo quita detalle de la posición (%)', clave using errcode = '22023';
    end if;
  end loop;

  toca_posicion :=
    exists (select 1 from unnest(posicion || array[incertidumbre]) c where (nueva -> c) is distinct from (vieja -> c))
    or exists (select 1 from unnest(altitudes) c where vieja ? c and not (nueva ? c));
  if toca_posicion then
    if not exists (select 1 from unnest(posicion) c where vieja ? c and jsonb_typeof(vieja -> c) = 'number') then
      raise exception 'no hay posición que generalizar' using errcode = '22023';
    end if;
    antes := case when jsonb_typeof(vieja -> incertidumbre) = 'number' then (vieja ->> incertidumbre)::numeric end;

    -- La malla en que está ya lo redactado: la más fina de la que cada coordenada es centro.
    if ya.redactado then
      foreach malla in array mallas loop
        vale := true;
        foreach clave in array posicion loop
          if not (vieja ? clave) then continue; end if;
          if jsonb_typeof(vieja -> clave) <> 'number'
             or abs((vieja ->> clave)::numeric - public.centro_de_celda((vieja ->> clave)::numeric, malla)) > 1e-9 then
            vale := false;
          end if;
        end loop;
        if vale then
          vigente := malla;
          exit;
        end if;
      end loop;
    end if;

    vale := false;
    foreach malla in array mallas loop
      -- Nunca una malla más fina que la vigente.
      continue when vigente is not null and malla < vigente;
      metros := case malla when 0.01 then 1000 when 0.1 then 10000 else 100000 end;
      vale := true;
      foreach clave in array posicion loop
        if not (vieja ? clave) then continue; end if;
        if not (nueva ? clave) or jsonb_typeof(nueva -> clave) <> 'number'
           or jsonb_typeof(vieja -> clave) <> 'number'
           or abs((nueva ->> clave)::numeric - public.centro_de_celda((vieja ->> clave)::numeric, malla)) > 1e-9 then
          vale := false;
        end if;
      end loop;
      if vale and (vieja ? incertidumbre or nueva ? incertidumbre) then
        vale := nueva ? incertidumbre and jsonb_typeof(nueva -> incertidumbre) = 'number'
                and (nueva ->> incertidumbre)::numeric = greatest(coalesce(antes, 0), metros);
      end if;
      exit when vale;
    end loop;
    if not vale then
      raise exception 'la redacción no generaliza a una malla igual o más gruesa' using errcode = '22023';
    end if;
    generalizada := true;
  end if;

  if (nueva -> 'cdc:recorrido') is distinct from (vieja -> 'cdc:recorrido')
     and (nueva -> 'cdc:recorrido') is distinct from '[]'::jsonb then
    raise exception 'el recorrido solo se puede vaciar' using errcode = '22023';
  end if;

  for clave in select jsonb_object_keys(vieja) loop
    continue when nueva ? clave;
    if clave = 'cdc:exif' and vieja ->> 'dc:type' = 'StillImage' then continue; end if;
    if clave = any (altitudes) and generalizada then continue; end if;
    raise exception 'redactar no quita campos (%)', clave using errcode = '22023';
  end loop;

  update public.suceso s
    set carga = p_carga, carga_sha256 = p_sha256, redactado = true,
        original_sha256 = coalesce(s.original_sha256, ya.carga_sha256)
    where s.cuaderno_id = p_cuaderno and s.suceso_id = p_suceso;
end;
$$;

-- --- N4 · Las huellas declaradas de lo redactado -----------------------------------------------
-- Para que un aparato que ya tiene apuntes (restaurados de una copia, por ejemplo) contraste lo
-- que guarda con la huella del original que declaró quien lo subió. De cualquier autor: es lo
-- que cualquiera con acceso al cuaderno ya puede leer en `suceso`. Por clave, como
-- `para_redactar`.
create function public.declaraciones_redaccion(p_cuaderno text, p_despues text, p_limite integer)
returns table (suceso_id text, original_sha256 text, carga_sha256 text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.exigir_sesion();
  perform public.exigir_rol(p_cuaderno, array['propietario', 'editor', 'lector']);
  return query
    select s.suceso_id, s.original_sha256, s.carga_sha256
    from public.suceso s
    where s.cuaderno_id = p_cuaderno and s.redactado and s.original_sha256 is not null
      and s.suceso_id > coalesce(p_despues, '')
    order by s.suceso_id
    limit least(greatest(coalesce(p_limite, 1000), 1), 1000);
end;
$$;
revoke all on function public.declaraciones_redaccion(text, text, integer) from public, anon;
grant execute on function public.declaraciones_redaccion(text, text, integer) to authenticated;
