-- Seguridad — funciones SECURITY DEFINER que el asesor de Supabase marca como
-- ejecutables sin sesión (lint 0028 anon_security_definer_function_executable).
--
-- Las tres que marcaba:
--
-- 1) is_platform_admin(): NO la necesita anon. Solo la usan las policies de
--    escritura de platform_admins, y el front resuelve el rol de plataforma
--    leyendo la propia fila con sesión (src/lib/platform-admin.ts). Se revoca
--    de PUBLIC y anon. Como esas policies son `to public`, también se quitan
--    los privilegios de tabla de anon sobre platform_admins: sin ellos, una
--    escritura anónima se rechaza por el grant antes de evaluar la policy (y
--    de llamar a la función), y anon no tenía nada que leer ahí.
--
-- 2) invitacion_info(uuid): SÍ la necesita anon (la pantalla
--    /invitacion/[token] la consulta antes de que exista la cuenta). Se
--    acota:
--      - solo devuelve fila si la invitación sigue pendiente y vigente; un
--        token aceptado o vencido ya no revela correo, organización ni rol
--        (la pantalla muestra "Invitación no válida" igual que antes);
--      - deja de devolver organizacion_id, que el front no usa;
--      - se quita el grant a PUBLIC y se deja explícito a anon,
--        authenticated y service_role.
--    `valido` se conserva (siempre true) para que el front en producción
--    siga funcionando sin cambios durante el despliegue.
--
-- 3) create_organization_for_signup(text, text): SÍ la necesita anon (primer
--    paso del registro, antes de tener cuenta) y ya rechaza a usuarios con
--    sesión. Se acota la entrada: nombre de 2 a 200 caracteres y RFC con
--    formato válido si se envía (el front no lo envía hoy). El tope global
--    de altas por ventana se conserva.
--
-- 2) y 3) seguirán apareciendo en el asesor: son públicas a propósito.
--
-- Rollback:
--   grant execute on function public.is_platform_admin() to public, anon;
--   grant all on table public.platform_admins to anon;
--   y recrear invitacion_info/create_organization_for_signup con la versión
--   de 20260826210000_p0_secure_signup.sql.

-- ---------------------------------------------------------------------------
-- 1) is_platform_admin
-- ---------------------------------------------------------------------------

revoke execute on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;

revoke all on table public.platform_admins from anon;

-- ---------------------------------------------------------------------------
-- 2) invitacion_info — cambia el tipo de retorno, hay que recrearla
-- ---------------------------------------------------------------------------

drop function if exists public.invitacion_info(uuid);

create function public.invitacion_info(p_token uuid)
returns table (
  organizacion_nombre text,
  email text,
  rol_jerarquico text,
  valido boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.nombre,
    i.email,
    i.rol_jerarquico,
    true as valido
  from public.invitaciones_staff i
  join public.organizations o on o.id = i.organization_id
  where i.token = p_token
    and i.aceptada_at is null
    and i.expires_at > now();
$$;

revoke execute on function public.invitacion_info(uuid) from public;
grant execute on function public.invitacion_info(uuid) to anon, authenticated, service_role;

comment on function public.invitacion_info(uuid) is
  'INTENCIONALMENTE EJECUTABLE POR anon. La pantalla /invitacion/[token] la '
  'consulta para mostrar organización y rol ANTES de que el invitado tenga '
  'cuenta. Solo devuelve fila si la invitación está pendiente y vigente; un '
  'token aceptado, vencido o inexistente no devuelve nada. No expone el id '
  'de la organización. La vinculación real la hace handle_new_user() con el '
  'token + correo autenticado. Acotada en 20261201150000.';

-- ---------------------------------------------------------------------------
-- 3) create_organization_for_signup — misma firma, entrada más estricta
-- ---------------------------------------------------------------------------

create or replace function public.create_organization_for_signup(p_nombre text, p_rfc text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_ticket_id uuid;
  v_recientes int;
  v_nombre text := trim(coalesce(p_nombre, ''));
  v_rfc text := nullif(upper(trim(coalesce(p_rfc, ''))), '');
begin
  if auth.uid() is not null then
    raise exception 'Usuarios autenticados no pueden crear organizaciones vía signup';
  end if;

  if length(v_nombre) < 2 or length(v_nombre) > 200 then
    raise exception 'Nombre de organización inválido';
  end if;

  -- RFC de persona moral (12) o física (13).
  if v_rfc is not null and v_rfc !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' then
    raise exception 'RFC inválido';
  end if;

  -- Freno burdo (sin identidad de anon disponible para limitar por IP/actor)
  -- contra scripts que crean organizaciones en masa: tope global de altas
  -- por ventana de 10 minutos. Riesgo residual documentado — no sustituye
  -- un límite por IP en la capa de Next.js.
  select count(*) into v_recientes
  from public.organizations
  where created_at > now() - interval '10 minutes';

  if v_recientes >= 30 then
    raise exception 'Se alcanzó el límite temporal de registros nuevos, intenta de nuevo en unos minutos';
  end if;

  insert into public.organizations (nombre, rfc)
  values (v_nombre, v_rfc)
  returning id into v_org_id;

  insert into public.signup_tickets (organization_id)
  values (v_org_id)
  returning id into v_ticket_id;

  return v_ticket_id;
end;
$$;

revoke execute on function public.create_organization_for_signup(text, text) from public, authenticated;
grant execute on function public.create_organization_for_signup(text, text) to anon, service_role;
