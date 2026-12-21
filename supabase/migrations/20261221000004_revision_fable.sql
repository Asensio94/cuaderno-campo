-- Revisión independiente (Fable) del 21-12-2026: A1, I1, I3, M1 y M6. Pruebas:
-- supabase/pruebas/revision-fable.test.ts.

-- --- M6 · Solo tipos de suceso que existen ------------------------------------------------------
-- Un tipo que ningún aparato entiende atasca la cadena de su aparato en todos los demás. La
-- lista es la del registro (nucleo/generado/terminos.ts, `TIPOS_POR_CLAVE`); un tipo nuevo llega
-- con su migración, antes que el cliente que lo escribe.
create table public.tipo_suceso (
  tipo         text   not null,
  tipo_version bigint not null,
  primary key (tipo, tipo_version)
);
insert into public.tipo_suceso (tipo, tipo_version)
select split_part(t, '@', 1), split_part(t, '@', 2)::bigint
from unnest(array[
  'cuaderno.declarado@1', 'cuaderno.enmendado@1', 'sitio.declarado@1', 'sitio.enmendado@1',
  'salida.iniciada@1', 'salida.enmendada@1', 'salida.recorrido.anexado@1', 'salida.cerrada@1',
  'ocurrencia.registrada@1', 'ocurrencia.enmendada@1', 'ocurrencia.retractada@1',
  'ocurrencia.sensibilidad.fijada@1', 'medio.adjuntado@1', 'medio.desadjuntado@1',
  'nota.escrita@1', 'nota.revisada@1', 'nota.retractada@1', 'identificacion.propuesta@1',
  'identificacion.aceptada@1', 'identificacion.rechazada@1', 'taxon.resuelto@1',
  'senal.detectada@1'
]) as t;
revoke all on public.tipo_suceso from anon, authenticated;

create function public.exigir_tipo_conocido() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.tipo_suceso t
                 where t.tipo = new.tipo and t.tipo_version = new.tipo_version) then
    raise exception 'tipo de suceso desconocido: % v%', new.tipo, new.tipo_version using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.exigir_tipo_conocido() from public, anon, authenticated;
create trigger suceso_tipo_conocido before insert on public.suceso
  for each row execute function public.exigir_tipo_conocido();

-- --- I3 · Leer sin una función por fila -------------------------------------------------------
-- `rol_en(cuaderno_id)` en la regla de lectura se evaluaba fila a fila (unos 79 µs cada una). Los
-- cuadernos a los que llega quien consulta se calculan una vez por consulta; es la misma
-- condición, porque `rol_en` no es nulo exactamente en esos cuadernos (y exige sesión viva).
create function public.mis_cuadernos() returns setof text
language sql stable security definer set search_path = '' as $$
  select c.cuaderno_id from public.cuaderno c where public.rol_en(c.cuaderno_id) is not null;
$$;
revoke all on function public.mis_cuadernos() from public, anon;
grant execute on function public.mis_cuadernos() to authenticated;

drop policy suceso_ver on public.suceso;
create policy suceso_ver on public.suceso for select to authenticated
  using (cuaderno_id in (select public.mis_cuadernos()));
drop policy objeto_ver on public.objeto;
create policy objeto_ver on public.objeto for select to authenticated
  using (cuaderno_id in (select public.mis_cuadernos()));
drop policy dispositivo_ver on public.dispositivo;
create policy dispositivo_ver on public.dispositivo for select to authenticated
  using (cuaderno_id in (select public.mis_cuadernos()));
drop policy conflicto_ver on public.conflicto;
create policy conflicto_ver on public.conflicto for select to authenticated
  using (cuaderno_id in (select public.mis_cuadernos()));

create index if not exists suceso_autor_sujeto on public.suceso (cuaderno_id, autor, sujeto_id, suceso_id);

-- --- A1 · Lo que hay que mirar para la redacción tardía ---------------------------------------
-- Los apuntes propios con posición, redactados o no: endurecer la política de uno ya redactado
-- (de 1 km a retenido) también tiene que llegar. Solo de los sujetos pedidos (las ocurrencias con
-- política no pública), o de todos si el alcance es «ninguna posición». Por clave, no por
-- desplazamiento: cada página cuesta lo mismo.
create function public.para_redactar(p_cuaderno text, p_tipos text[], p_sujetos text[],
                                     p_despues text, p_limite integer)
returns table (suceso_id text, dispositivo_id text, sujeto_id text, seq bigint, carga text,
               carga_sha256 text, redactado boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
begin
  perform public.exigir_rol(p_cuaderno, array['propietario', 'editor']);
  return query
    select s.suceso_id, s.dispositivo_id, s.sujeto_id, s.seq, s.carga, s.carga_sha256, s.redactado
    from public.suceso s
    where s.cuaderno_id = p_cuaderno and s.autor = yo
      and s.tipo = any (p_tipos)
      and (p_sujetos is null or s.sujeto_id = any (p_sujetos))
      and s.suceso_id > coalesce(p_despues, '')
    order by s.suceso_id
    limit least(greatest(coalesce(p_limite, 500), 1), 1000);
end;
$$;
revoke all on function public.para_redactar(text, text[], text[], text, integer) from public, anon;
grant execute on function public.para_redactar(text, text[], text[], text, integer) to authenticated;

-- --- I1 y M1 · Redactar: solo hacia una malla igual o más gruesa ------------------------------
-- La posición nueva es el centro de su celda en una malla (0,01°, 0,1° o 1°) que no sea más fina
-- que la que ya declara la incertidumbre: se puede pasar de 1 km a retenido, no al revés, ni
-- «afinar» dentro de lo retenido. Si la posición ya estaba en el centro de la celda, basta con
-- subir la incertidumbre (antes se rechazaba). Las altitudes solo se quitan al generalizar.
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
  malla numeric;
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
  begin
    vieja := ya.carga::jsonb;
    nueva := p_carga::jsonb;
  exception when others then
    raise exception 'la carga no es JSON' using errcode = '22023';
  end;
  if jsonb_typeof(nueva) <> 'object' or jsonb_typeof(vieja) <> 'object' then
    raise exception 'la carga no es un objeto' using errcode = '22023';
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
    vale := false;
    foreach malla in array array[0.01, 0.1, 1]::numeric[] loop
      metros := case malla when 0.01 then 1000 when 0.1 then 10000 else 100000 end;
      -- Nunca una malla más fina que la que ya se declara.
      continue when antes is not null and antes > metros;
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
