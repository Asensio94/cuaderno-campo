-- Dos agujeros que encontró la auditoría independiente de aislamiento (relevo-gemini/A, G-A-01 y
-- G-A-02). Migración aparte: la primera ya está aplicada en el proyecto gestionado y no se edita.

-- G-A-01. `redactar_suceso` solo miraba las claves que traía la carga nueva, así que mandar `{}`
-- borraba las notas, la fecha o la sensibilidad de un apunte ya subido: reescribir el registro
-- con la excusa de redactar. Ahora se mira también lo que falta. Puede desaparecer solo lo que
-- quita la redacción del cliente (cliente/src/sinc/redaccion.ts): la posición, su incertidumbre,
-- las altitudes, el recorrido y el EXIF de una foto. Lo demás tiene que seguir, idéntico.
create or replace function public.redactar_suceso(p_cuaderno text, p_suceso text, p_carga text, p_sha256 text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := public.exigir_sesion();
  ya public.suceso%rowtype;
  vieja jsonb;
  nueva jsonb;
  clave text;
  -- Lo que una redacción puede cambiar.
  redactables constant text[] := array['dwc:decimalLatitude', 'dwc:decimalLongitude',
    'dwc:coordinateUncertaintyInMeters', 'cdc:recorrido'];
  -- Lo que una redacción puede quitar: lo anterior más las altitudes y el EXIF.
  quitables constant text[] := array['dwc:decimalLatitude', 'dwc:decimalLongitude',
    'dwc:coordinateUncertaintyInMeters', 'cdc:recorrido', 'cdc:altitudGpsElipsoidal',
    'cdc:altitudGpsExactitud', 'dwc:minimumElevationInMeters', 'cdc:exif'];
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
    if not (clave = any (redactables)) and (nueva -> clave) is distinct from (vieja -> clave) then
      raise exception 'redactar solo quita detalle de la posición (%)', clave using errcode = '22023';
    end if;
  end loop;
  for clave in select jsonb_object_keys(vieja) loop
    if not (nueva ? clave) and not (clave = any (quitables)) then
      raise exception 'redactar no quita campos (%)', clave using errcode = '22023';
    end if;
  end loop;
  update public.suceso s
    set carga = p_carga, carga_sha256 = p_sha256, redactado = true,
        original_sha256 = coalesce(s.original_sha256, ya.carga_sha256)
    where s.cuaderno_id = p_cuaderno and s.suceso_id = p_suceso;
end;
$$;

-- G-A-02. `adjunto_mio` buscaba el hash como texto dentro de la carga, así que una editora podía
-- escribir un `medio.adjuntado` propio con el hash de una foto ajena metido en otro campo y
-- ocupar su sitio en el almacén antes de que la propietaria la subiese. Ahora se lee el campo.
create or replace function public.adjunto_mio(p_cuaderno text, p_hash text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.suceso s
    where s.cuaderno_id = p_cuaderno and s.tipo = 'medio.adjuntado'
      and s.autor = (select auth.uid())
      -- Una carga que no se lee como JSON no adjunta nada (y no hace fallar a las demás).
      and case when pg_catalog.pg_input_is_valid(s.carga, 'jsonb')
               then (s.carga::jsonb ->> 'cdc:hashSha256') = p_hash
               else false end);
$$;
