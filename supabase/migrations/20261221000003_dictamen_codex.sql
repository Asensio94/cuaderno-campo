-- Dictamen independiente de Codex del 21-12-2026, hallazgos 3 y 5. Pruebas:
-- supabase/pruebas/dictamen-codex.test.ts.

-- Hallazgo 3. Toda decisión por identidad exige además sesión viva. `rol_en`, `mi_correo` y
-- `exigir_sesion` ya la exigen (20261221000001); quedaban la rama «mi propia fila» de
-- `miembro_ver` y `adjunto_mio`, que el cliente llama directamente.
-- La rama propia pasa por `rol_en`, que ya exige sesión viva y pertenencia: `sesion_viva` no se
-- puede llamar desde una política, porque las políticas corren con los permisos de quien consulta
-- y esa función está cerrada a propósito.
drop policy miembro_ver on public.miembro;
create policy miembro_ver on public.miembro for select to authenticated
  using ((usuario = (select auth.uid()) and public.rol_en(cuaderno_id) is not null)
         or public.rol_en(cuaderno_id) = 'propietario');

create or replace function public.adjunto_mio(p_cuaderno text, p_hash text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select public.sesion_viva()) and exists (
    select 1 from public.suceso s
    where s.cuaderno_id = p_cuaderno and s.tipo = 'medio.adjuntado'
      and s.autor = (select auth.uid())
      and case when pg_catalog.pg_input_is_valid(s.carga, 'jsonb')
               then (s.carga::jsonb ->> 'cdc:hashSha256') = p_hash
               else false end);
$$;

-- Hallazgo 5. Redactar tiene que **acreditar** que quita precisión, no solo tocar claves de
-- posición. Es lo mismo que hace el cliente (cliente/src/sinc/redaccion.ts, `cargaRedactada`):
--   - la latitud y la longitud pasan al centro de su celda en una de las tres mallas (0,01°,
--     0,1° o 1°), las dos en la misma;
--   - la incertidumbre no baja y queda en max(la que había, el lado de esa malla en metros);
--   - el recorrido solo puede vaciarse;
--   - el EXIF solo se quita de una foto (`StillImage`); las altitudes, cuando se generaliza.

-- El centro de la celda, como `generalizar` en el cliente.
create function public.centro_de_celda(p_valor numeric, p_grados numeric) returns numeric
language sql immutable set search_path = '' as $$
  select round((floor(p_valor / p_grados) + 0.5) * p_grados,
               case when p_grados >= 1 then 1 when p_grados >= 0.1 then 2 else 3 end);
$$;
revoke all on function public.centro_de_celda(numeric, numeric) from public, anon, authenticated;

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

  -- Nada nuevo, y lo que no es posición, recorrido, incertidumbre, altitud o EXIF, idéntico.
  for clave in select jsonb_object_keys(nueva) loop
    if not (vieja ? clave) then
      raise exception 'redactar no añade campos (%)', clave using errcode = '22023';
    end if;
    if not (clave = any (posicion || array[incertidumbre, 'cdc:recorrido']))
       and (nueva -> clave) is distinct from (vieja -> clave) then
      raise exception 'redactar solo quita detalle de la posición (%)', clave using errcode = '22023';
    end if;
  end loop;

  -- La posición: si cambia alguna coordenada, las que cambian van al centro de su celda en una
  -- misma malla, y las que estaban ya están en ese centro.
  if exists (select 1 from unnest(posicion) c where (nueva -> c) is distinct from (vieja -> c)) then
    vale := false;
    foreach malla in array array[0.01, 0.1, 1]::numeric[] loop
      vale := true;
      foreach clave in array posicion loop
        if not (vieja ? clave) then continue; end if;
        if not (nueva ? clave) or jsonb_typeof(nueva -> clave) <> 'number'
           or jsonb_typeof(vieja -> clave) <> 'number'
           or abs((nueva ->> clave)::numeric - public.centro_de_celda((vieja ->> clave)::numeric, malla)) > 1e-9 then
          vale := false;
        end if;
      end loop;
      exit when vale;
    end loop;
    if not vale then
      raise exception 'la posición redactada no es el centro de una celda de la malla' using errcode = '22023';
    end if;
    generalizada := true;
    metros := case malla when 0.01 then 1000 when 0.1 then 10000 else 100000 end;
  end if;

  -- La incertidumbre: solo sube, y a lo que dice la malla.
  if (nueva -> incertidumbre) is distinct from (vieja -> incertidumbre) then
    if not generalizada or not (nueva ? incertidumbre) or jsonb_typeof(nueva -> incertidumbre) <> 'number'
       or (vieja ? incertidumbre and jsonb_typeof(vieja -> incertidumbre) <> 'number')
       or (nueva ->> incertidumbre)::numeric
          <> greatest(coalesce((vieja ->> incertidumbre)::numeric, 0), metros) then
      raise exception 'la incertidumbre redactada no corresponde a la malla' using errcode = '22023';
    end if;
  end if;

  -- El recorrido: solo vaciarlo.
  if (nueva -> 'cdc:recorrido') is distinct from (vieja -> 'cdc:recorrido')
     and (nueva -> 'cdc:recorrido') is distinct from '[]'::jsonb then
    raise exception 'el recorrido solo se puede vaciar' using errcode = '22023';
  end if;

  -- Lo que se quita.
  for clave in select jsonb_object_keys(vieja) loop
    continue when nueva ? clave;
    if clave = 'cdc:exif' and vieja ->> 'dc:type' = 'StillImage' then continue; end if;
    if clave = any (altitudes) then continue; end if;
    raise exception 'redactar no quita campos (%)', clave using errcode = '22023';
  end loop;

  update public.suceso s
    set carga = p_carga, carga_sha256 = p_sha256, redactado = true,
        original_sha256 = coalesce(s.original_sha256, ya.carga_sha256)
    where s.cuaderno_id = p_cuaderno and s.suceso_id = p_suceso;
end;
$$;
