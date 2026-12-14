-- Avisos de Compras MX por empresa (filtro por objeto social).
--
-- Una organización recibe todos sus avisos en una sola dirección, pero puede
-- tener varias empresas (empresa_perfil). Cada aviso se asigna a la(s)
-- empresa(s) cuyo objeto social coincide con lo que pide, para que la bandeja
-- se pueda filtrar por empresa. La coincidencia la calcula la app
-- (src/lib/correos-empresas.ts) al recibir el correo y cada vez que cambia el
-- objeto social, el giro o las palabras clave de una empresa.
--
-- 1. `empresa_perfil.palabras_clave_compras`: palabras clave propias de la
--    empresa para los avisos. Vacío = se usan las de su objeto social y giro.
-- 2. `correos_compras_mx_empresas`: una fila por (correo, empresa) que
--    coincide, con los términos que coincidieron. Es derivada: se puede borrar
--    y recalcular sin perder nada; el correo recibido no se toca.
--
-- Rollback:
--   drop table if exists public.correos_compras_mx_empresas;  -- safe: derivada, se recalcula
--   drop function if exists public.correos_compras_mx_empresas_misma_org();
--   alter table public.empresa_perfil drop column if exists palabras_clave_compras;  -- safe: columna nueva

-- ── 1. palabras clave por empresa ──────────────────────────────────────
alter table public.empresa_perfil
  add column palabras_clave_compras text[] not null default '{}',
  add constraint empresa_perfil_palabras_clave_compras_tope
    check (cardinality(palabras_clave_compras) <= 60);

comment on column public.empresa_perfil.palabras_clave_compras is
  'Palabras clave para asignar avisos de Compras MX a esta empresa. Vacío = se derivan de objeto_social y giro.';

-- ── 2. coincidencias aviso ↔ empresa ───────────────────────────────────
create table public.correos_compras_mx_empresas (
  correo_id uuid not null references public.correos_compras_mx (id) on delete cascade,
  empresa_perfil_id uuid not null references public.empresa_perfil (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  puntaje integer not null check (puntaje > 0),
  coincidencias text[] not null default '{}',
  calculado_en timestamptz not null default now(),
  primary key (correo_id, empresa_perfil_id)
);

comment on table public.correos_compras_mx_empresas is
  'Empresas de la organización con las que coincide cada correo de Compras MX (por objeto social o palabras clave). Derivada: se recalcula desde la app.';

create index correos_compras_mx_empresas_empresa_idx
  on public.correos_compras_mx_empresas (organization_id, empresa_perfil_id);

-- El correo y la empresa deben ser de la misma organización que la fila
-- (también para service_role, que no pasa por RLS).
create or replace function public.correos_compras_mx_empresas_misma_org()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
       select 1 from public.correos_compras_mx c
        where c.id = new.correo_id and c.organization_id = new.organization_id)
     or not exists (
       select 1 from public.empresa_perfil e
        where e.id = new.empresa_perfil_id and e.organization_id = new.organization_id) then
    raise exception 'El correo y la empresa deben ser de la misma organización' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.correos_compras_mx_empresas_misma_org() from public;

create trigger correos_compras_mx_empresas_misma_org
  before insert or update on public.correos_compras_mx_empresas
  for each row
  execute function public.correos_compras_mx_empresas_misma_org();

alter table public.correos_compras_mx_empresas enable row level security;

create policy "correos_empresas_select_own_org" on public.correos_compras_mx_empresas
  for select using (organization_id = public.user_org_id());

-- Recalcular = borrar e insertar las filas de los correos de su organización.
create policy "correos_empresas_insert_own_org" on public.correos_compras_mx_empresas
  for insert
  with check (organization_id = public.user_org_id() and public.is_write_role());

create policy "correos_empresas_delete_own_org" on public.correos_compras_mx_empresas
  for delete
  using (organization_id = public.user_org_id() and public.is_write_role());
-- Sin política de update: una coincidencia no se edita, se recalcula.
