-- Revocar una sesión corta el acceso a los datos en el acto, no al caducar su permiso.
--
-- Medido en supabase/pruebas/acceso.test.ts: tras «cerrar la sesión en los demás aparatos», el
-- servicio de cuentas rechazaba el permiso del aparato revocado (403), pero la base lo seguía
-- aceptando hasta que caducase (`jwt_expiry`, una hora), porque solo comprueba la firma. Para un
-- teléfono perdido eso es una hora de cuaderno abierto.
--
-- Todo acceso pasa por tres funciones: `rol_en` (las reglas de lectura de las tablas y del cubo,
-- `exigir_rol`, `puede_subir_archivo`), `exigir_sesion` y `mi_correo`. Las tres pasan a exigir
-- que la sesión del permiso exista todavía en `auth.sessions`. Mismas firmas, mismo comportamiento
-- con una sesión viva.

create function public.sesion_viva() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = nullif((select auth.jwt()) ->> 'session_id', '')::uuid
      and s.user_id = (select auth.uid())
      and (s.not_after is null or s.not_after > now())
  );
$$;

-- Interna, como `exigir_sesion`: la llaman funciones con los permisos de su dueño.
revoke all on function public.sesion_viva() from public, anon, authenticated;

create or replace function public.rol_en(p_cuaderno text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when c.propietario = (select auth.uid()) then 'propietario'
    else (select m.rol from public.miembro m
          where m.cuaderno_id = c.cuaderno_id and m.usuario = (select auth.uid()))
  end
  from public.cuaderno c
  where c.cuaderno_id = p_cuaderno
    and (select public.sesion_viva());
$$;

create or replace function public.mi_correo() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null
    and (select public.sesion_viva());
$$;

create or replace function public.exigir_sesion() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  yo uuid := (select auth.uid());
begin
  if yo is null or not public.sesion_viva() then
    raise exception 'hace falta una sesión' using errcode = '42501';
  end if;
  return yo;
end;
$$;
