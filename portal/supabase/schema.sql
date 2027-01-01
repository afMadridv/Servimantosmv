-- ============================================================
-- Portal de Reportes de Obra · Servimantos
-- Ejecutar en: Supabase Dashboard → SQL Editor → New query
--
-- El archivo es IDEMPOTENTE y SEGURO de re-ejecutar: no borra
-- tablas ni datos. Cada vez que cambie algo, se pega completo
-- otra vez y se le da Run.
--
-- Contenido:
--   0) Perfiles y roles (admin / trabajador)
--   1) Reportes
--   2) Consecutivo del número de reporte (INF-VT-001, -002, …)
--   3) Storage privado de fotos
--   4) Proyectos de la página web (solo administradores)
--   5) Storage público de las fotos de proyectos
--   6) Eventos: auditoría y avisos en vivo
--   7) Dispositivos de cada cuenta (alertas de seguridad)
--   8) Suscripciones Web Push
--   9) Administrador: ve y gestiona todos los reportes
--  10) Contabilidad: compras y gastos (solo administradores)
--  11) Endurecimiento (avisos de seguridad de Supabase)
--  12) Contabilidad fase 2: ventas, IVA y resultados
--  13) Obras y trabajadores (solo administradores)
--  14) Plan semanal (solo administradores)
-- ============================================================


-- ============================================================
-- 0) PERFILES Y ROLES
--    Cada usuario de Authentication tiene una fila aquí. El
--    PRIMER usuario queda como «admin»; los que se creen después,
--    como «trabajador». El rol se cambia a mano en
--    Table Editor → perfiles → columna rol.
-- ============================================================
create table if not exists public.perfiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  nombre     text not null default '',
  rol        text not null default 'trabajador' check (rol in ('admin', 'trabajador')),
  created_at timestamptz not null default now()
);

alter table public.perfiles enable row level security;

-- ¿El usuario de esta petición es administrador? security definer
-- para poder usarla dentro de otras políticas sin recursión de RLS.
create or replace function public.es_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'admin');
$$;

revoke all on function public.es_admin() from public, anon;
grant execute on function public.es_admin() to authenticated;

-- Cada quien lee su perfil; el admin, todos. Nadie lo escribe desde
-- el navegador: así un trabajador no puede ascenderse a admin.
drop policy if exists "perfil_select" on public.perfiles;
create policy "perfil_select" on public.perfiles
  for select to authenticated using (id = auth.uid() or public.es_admin());

-- Perfil automático para cada usuario nuevo.
create or replace function public.crear_perfil()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.perfiles (id, nombre, rol)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    case when exists (select 1 from public.perfiles where rol = 'admin') then 'trabajador' else 'admin' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Funciones de trigger: nadie las llama por la API (/rest/v1/rpc). El
-- trigger sigue funcionando: PostgreSQL revisa EXECUTE solo al crearlo.
revoke all on function public.crear_perfil() from public, anon, authenticated;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil();

-- Usuarios que ya existían antes de esta tabla.
insert into public.perfiles (id, nombre, rol)
select u.id, coalesce(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1)), 'trabajador'
from auth.users u
on conflict (id) do nothing;

-- Si todavía nadie es admin, lo es el usuario más antiguo.
update public.perfiles set rol = 'admin'
 where id = (select id from auth.users order by created_at limit 1)
   and not exists (select 1 from public.perfiles where rol = 'admin');


-- ============================================================
-- 1) REPORTES
-- ============================================================
create table if not exists public.reportes (
  id         uuid primary key default gen_random_uuid(),
  numero     text not null,
  data       jsonb not null default '{}'::jsonb,
  user_id    uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reportes_fecha_idx on public.reportes (updated_at desc);
create index if not exists reportes_user_idx  on public.reportes (user_id, updated_at desc);

alter table public.reportes enable row level security;

-- Cada quien ve y edita solo lo suyo (el admin, todo: ver sección 8). Con un único usuario esto
-- equivale a "todo", pero deja el portal listo por si algún día
-- entra alguien más sin que se mezclen los reportes.
drop policy if exists "rep_select" on public.reportes;
create policy "rep_select" on public.reportes
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "rep_insert" on public.reportes;
create policy "rep_insert" on public.reportes
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "rep_update" on public.reportes;
create policy "rep_update" on public.reportes
  for update to authenticated using (user_id = auth.uid());

drop policy if exists "rep_delete" on public.reportes;
create policy "rep_delete" on public.reportes
  for delete to authenticated using (user_id = auth.uid());

-- La fecha de modificación la pone el servidor, no el reloj del navegador.
create or replace function public.tocar_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.tocar_updated_at() from public, anon, authenticated;

drop trigger if exists rep_updated_at on public.reportes;
create trigger rep_updated_at
  before update on public.reportes
  for each row execute function public.tocar_updated_at();


-- ============================================================
-- 2) CONSECUTIVO DEL NÚMERO DE REPORTE
--    Lo entrega el servidor: dos reportes creados a la vez no
--    pueden quedar con el mismo número.
-- ============================================================
create table if not exists public.consecutivos (
  prefijo text primary key,
  ultimo  bigint not null default 0
);

alter table public.consecutivos enable row level security;
-- Sin políticas: nadie la toca directo. Solo la función de abajo,
-- que es security definer y por eso sí puede escribir.

-- Arranca el contador donde va la numeración actual.
insert into public.consecutivos (prefijo, ultimo)
select 'INF-VT', count(*) from public.reportes
on conflict (prefijo) do nothing;

create or replace function public.siguiente_numero(p_prefijo text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  n bigint;
  p text := upper(trim(coalesce(p_prefijo, '')));
begin
  if auth.uid() is null then
    raise exception 'No autenticado';
  end if;
  -- admite prefijos con guion: INF-VT
  if p !~ '^[A-Z]{2,8}(-[A-Z]{2,8})?$' then
    raise exception 'Prefijo no válido';
  end if;
  insert into public.consecutivos (prefijo, ultimo)
  values (p, 1)
  on conflict (prefijo) do update set ultimo = public.consecutivos.ultimo + 1
  returning ultimo into n;
  return p || '-' || lpad(n::text, 3, '0');
end;
$$;

revoke all on function public.siguiente_numero(text) from public, anon;
grant execute on function public.siguiente_numero(text) to authenticated;

-- Índice único sobre el número. Si ya hubiera duplicados NO se crea
-- y se avisa cuáles son (no se borra ni se renombra nada solo).
do $$
declare
  dups integer;
begin
  select count(*) into dups from (
    select numero from public.reportes group by numero having count(*) > 1
  ) t;
  if dups > 0 then
    raise warning 'Hay % número(s) repetido(s): no se creó el índice único. Míralos con:  select numero, count(*) from public.reportes group by numero having count(*) > 1;', dups;
  else
    create unique index if not exists reportes_numero_key on public.reportes (numero);
  end if;
end;
$$;


-- ============================================================
-- 3) STORAGE — fotos de obra (bucket PRIVADO)
--    El portal abre cada foto con una URL firmada temporal.
--    Con el bucket público, cualquiera con la anon key (que va
--    en el navegador) podría listarse todas las fotos.
-- ============================================================
insert into storage.buckets (id, name, public)
values ('reportes-obra', 'reportes-obra', false)
on conflict (id) do nothing;

update storage.buckets
   set public = false,
       file_size_limit = 10485760,          -- 10 MB por foto
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'reportes-obra';

-- Cada usuario sube a su propia carpeta: <uuid-usuario>/archivo.jpg
drop policy if exists "obra_img_insert" on storage.objects;
create policy "obra_img_insert" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'reportes-obra'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "obra_img_select" on storage.objects;
create policy "obra_img_select" on storage.objects
  for select to authenticated using (
    bucket_id = 'reportes-obra'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "obra_img_delete" on storage.objects;
create policy "obra_img_delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'reportes-obra'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ============================================================
-- 4) PROYECTOS DE LA PÁGINA WEB
--    Lo que se ve en la sección «Proyectos» del sitio público.
--    Se administra desde el portal y lo lee cualquier visitante
--    con la anon key, siempre que esté publicado.
-- ============================================================
create table if not exists public.proyectos (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  descripcion text not null default '',
  -- [{ "src": "<ruta dentro del bucket>", "desc": "pie de foto" }, …]
  -- La primera imagen es la portada de la caja en la web.
  imagenes    jsonb not null default '[]'::jsonb,
  orden       integer not null default 0,
  publicado   boolean not null default true,
  user_id     uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists proyectos_orden_idx on public.proyectos (orden, created_at);

alter table public.proyectos enable row level security;

-- El sitio público entra sin sesión: solo puede leer lo publicado.
drop policy if exists "proy_select_anon" on public.proyectos;
create policy "proy_select_anon" on public.proyectos
  for select to anon using (publicado);

-- Esto es contenido del sitio, no de cada quien: no se filtra por
-- user_id. Con trabajadores en el portal, cambiar la web pública es
-- solo de administradores.
drop policy if exists "proy_select_auth" on public.proyectos;
create policy "proy_select_auth" on public.proyectos
  for select to authenticated using (true);

drop policy if exists "proy_insert" on public.proyectos;
create policy "proy_insert" on public.proyectos
  for insert to authenticated with check (public.es_admin());

drop policy if exists "proy_update" on public.proyectos;
create policy "proy_update" on public.proyectos
  for update to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "proy_delete" on public.proyectos;
create policy "proy_delete" on public.proyectos
  for delete to authenticated using (public.es_admin());

drop trigger if exists proy_updated_at on public.proyectos;
create trigger proy_updated_at
  before update on public.proyectos
  for each row execute function public.tocar_updated_at();


-- ============================================================
-- 5) STORAGE — fotos de los proyectos (bucket PÚBLICO)
--    Al revés que las fotos de obra: estas se muestran en la web
--    abierta, así que la URL es directa, fija y cacheable.
-- ============================================================
insert into storage.buckets (id, name, public)
values ('proyectos-web', 'proyectos-web', true)
on conflict (id) do nothing;

update storage.buckets
   set public = true,
       file_size_limit = 10485760,          -- 10 MB por foto
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'proyectos-web';

drop policy if exists "proy_img_select" on storage.objects;
create policy "proy_img_select" on storage.objects
  for select to anon, authenticated using (bucket_id = 'proyectos-web');

-- Subir y borrar: solo administradores, cada uno en su carpeta.
drop policy if exists "proy_img_insert" on storage.objects;
create policy "proy_img_insert" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'proyectos-web'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.es_admin()
  );

drop policy if exists "proy_img_delete" on storage.objects;
create policy "proy_img_delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'proyectos-web'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.es_admin()
  );


-- ============================================================
-- 6) EVENTOS: auditoría y avisos en vivo
--    El portal inserta una fila por cada cosa que avisa (entrar,
--    abrir un formato, completarlo, dispositivo nuevo). Los
--    administradores la reciben en vivo por Realtime y, si hay
--    Web Push, también con el portal cerrado.
-- ============================================================
create table if not exists public.eventos (
  id           bigint generated always as identity primary key,
  actor_id     uuid references auth.users (id) on delete set null,
  actor_nombre text not null default '',
  tipo         text not null check (tipo in (
                 'login', 'login_nuevo_dispositivo', 'formato_abierto', 'formato_completado')),
  detalle      jsonb not null default '{}'::jsonb,
  notificado   boolean not null default false,   -- la Edge Function ya mandó el push
  created_at   timestamptz not null default now()
);

create index if not exists eventos_fecha_idx on public.eventos (created_at desc);
create index if not exists eventos_actor_idx on public.eventos (actor_id, created_at desc);

alter table public.eventos enable row level security;

-- Quién lo hizo lo pone el servidor, no el navegador: nadie puede
-- inventar un evento a nombre de otro.
create or replace function public.firmar_evento()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.actor_id     := auth.uid();
  -- el full_name de Authentication manda: suele ponerse DESPUÉS de crear el usuario
  new.actor_nombre := coalesce(
    (select nullif(raw_user_meta_data->>'full_name', '') from auth.users where id = auth.uid()),
    (select nullif(nombre, '') from public.perfiles where id = auth.uid()),
    '');
  new.notificado   := false;
  new.created_at   := now();
  return new;
end;
$$;
revoke all on function public.firmar_evento() from public, anon, authenticated;

drop trigger if exists eventos_firmar on public.eventos;
create trigger eventos_firmar
  before insert on public.eventos
  for each row execute function public.firmar_evento();

drop policy if exists "ev_insert" on public.eventos;
create policy "ev_insert" on public.eventos
  for insert to authenticated with check (auth.uid() is not null);

-- El admin ve todo; cada quien, lo suyo (sus alertas de seguridad).
drop policy if exists "ev_select" on public.eventos;
create policy "ev_select" on public.eventos
  for select to authenticated using (actor_id = auth.uid() or public.es_admin());

-- Realtime: avisos en vivo. Respeta las políticas de arriba.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'eventos'
  ) then
    alter publication supabase_realtime add table public.eventos;
  end if;
end;
$$;


-- ============================================================
-- 7) DISPOSITIVOS de cada cuenta
--    Un navegador que la cuenta no conocía = alerta de seguridad
--    en los otros dispositivos del mismo usuario.
-- ============================================================
create table if not exists public.dispositivos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id   text not null,
  descripcion text not null default '',   -- «Chrome en Android (móvil)»
  primera_vez timestamptz not null default now(),
  ultima_vez  timestamptz not null default now(),
  unique (user_id, device_id)
);

alter table public.dispositivos enable row level security;

drop policy if exists "disp_select" on public.dispositivos;
create policy "disp_select" on public.dispositivos
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "disp_insert" on public.dispositivos;
create policy "disp_insert" on public.dispositivos
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "disp_update" on public.dispositivos;
create policy "disp_update" on public.dispositivos
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());


-- ============================================================
-- 8) SUSCRIPCIONES WEB PUSH
--    Una por navegador. `prefs` son las preferencias de la
--    campanita de ese dispositivo: la Edge Function solo manda
--    los avisos que estén encendidos ahí.
-- ============================================================
create table if not exists public.push_suscripciones (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id  text not null default '',
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  prefs      jsonb not null default '{}'::jsonb,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_suscripciones enable row level security;

drop policy if exists "push_select" on public.push_suscripciones;
create policy "push_select" on public.push_suscripciones
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "push_insert" on public.push_suscripciones;
create policy "push_insert" on public.push_suscripciones
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "push_update" on public.push_suscripciones;
create policy "push_update" on public.push_suscripciones
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "push_delete" on public.push_suscripciones;
create policy "push_delete" on public.push_suscripciones
  for delete to authenticated using (user_id = auth.uid());

drop trigger if exists push_updated_at on public.push_suscripciones;
create trigger push_updated_at
  before update on public.push_suscripciones
  for each row execute function public.tocar_updated_at();


-- ============================================================
-- USUARIOS DEL PORTAL
--
-- 1. Authentication → Users → Add user
--    · marca "Auto Confirm User"
--    · correo y contraseña con los que se va a entrar
--    · el PRIMER usuario queda como admin; los siguientes, como
--      trabajador (trigger «al_crear_usuario» de la sección 0)
--
-- 2. En ese mismo usuario → Raw User Meta Data, deja:
--        { "full_name": "Miriam Villar Sepulveda" }
--    Ese es el nombre que aparece en el portal y en los avisos.
--
-- 3. Para cambiar un rol: Table Editor → perfiles → columna rol
--    («admin» o «trabajador»).
--
-- 4. Authentication → Providers → Email: apaga "Enable Sign Ups"
--    para que nadie pueda registrarse solo.
-- ============================================================


-- ============================================================
-- 9) ADMINISTRADOR: ve y gestiona todos los reportes
--    admin@servimantos.com queda como admin. Los admin leen,
--    editan y borran cualquier reporte (y sus fotos), para ver en
--    el Historial lo que guardó o descargó cada trabajador.
--    Las contraseñas de los demás las cambia la Edge Function
--    «usuarios» (solo esa cuenta), nunca el navegador.
-- ============================================================
update public.perfiles set rol = 'admin'
 where id in (select id from auth.users where lower(email) = 'admin@servimantos.com');

drop policy if exists "rep_select" on public.reportes;
create policy "rep_select" on public.reportes
  for select to authenticated using (user_id = auth.uid() or public.es_admin());

drop policy if exists "rep_update" on public.reportes;
create policy "rep_update" on public.reportes
  for update to authenticated using (user_id = auth.uid() or public.es_admin());

drop policy if exists "rep_delete" on public.reportes;
create policy "rep_delete" on public.reportes
  for delete to authenticated using (user_id = auth.uid() or public.es_admin());

drop policy if exists "obra_img_select" on storage.objects;
create policy "obra_img_select" on storage.objects
  for select to authenticated using (
    bucket_id = 'reportes-obra'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.es_admin())
  );

drop policy if exists "obra_img_delete" on storage.objects;
create policy "obra_img_delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'reportes-obra'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.es_admin())
  );


-- ============================================================
-- 10) CONTABILIDAD: compras y gastos (solo administradores)
--     Facturas de proveedores → asiento contable → Excel anual
--     para Siigo. Los trabajadores no ven nada de esto: todas las
--     políticas piden es_admin(). Los originales (fotos, PDF, XML)
--     van a un bucket PRIVADO.
-- ============================================================

-- Plan de cuentas. «uso» dice en qué lista sale cada cuenta:
--   gasto / costo → lo que se compra   ·  iva → IVA descontable
--   pago → contrapartida (caja, bancos, por pagar)   ·  otro
create table if not exists public.conta_cuentas (
  codigo     text primary key check (codigo ~ '^[0-9]{1,12}$'),
  nombre     text not null,
  uso        text not null default 'gasto' check (uso in ('gasto', 'costo', 'iva', 'pago', 'otro')),
  claves     text not null default '',      -- palabras para sugerirla sola: «manto, imprimante»
  activa     boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Proveedores. en_siigo = ya se creó en Siigo (sale o no en la hoja
-- «Terceros nuevos» del Excel).
create table if not exists public.conta_terceros (
  nit        text primary key check (nit ~ '^[0-9]{3,15}$'),
  dv         text not null default '',
  tipo_doc   text not null default '31',    -- 31 NIT · 13 cédula · 22 cédula de extranjería
  nombre     text not null default '',
  direccion  text not null default '',
  ciudad     text not null default '',
  telefono   text not null default '',
  correo     text not null default '',
  en_siigo   boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Una fila por factura (o compra a no obligado a facturar). El
-- asiento se arma de: conceptos (débitos al gasto/costo) + IVA
-- descontable (débito) + cuenta_pago (crédito por el total).
create table if not exists public.conta_facturas (
  id              uuid primary key default gen_random_uuid(),
  consecutivo     text not null unique,              -- CC-2026-12-001 (interno del portal)
  fecha           date not null,                     -- fecha de EMISIÓN: decide el mes
  tipo            text not null default 'factura_electronica'
                    check (tipo in ('factura_electronica', 'factura_papel', 'documento_soporte')),
  origen          text not null default 'manual' check (origen in ('xml', 'foto', 'pdf', 'manual')),
  referencia      text not null default '',          -- número de la factura del proveedor
  cufe            text not null default '',
  tercero_nit     text not null default '',
  tercero_nombre  text not null default '',
  detalle         text not null default '',
  glosa           text not null default '',
  subtotal        numeric(16, 2) not null default 0, -- antes de impuestos
  iva             numeric(16, 2) not null default 0, -- IVA descontable
  otros_impuestos numeric(16, 2) not null default 0, -- INC, bolsas…: no se descuentan, van al gasto
  total           numeric(16, 2) not null default 0,
  conceptos       jsonb not null default '[]'::jsonb, -- [{ cuenta, detalle, valor }]
  cuenta_iva      text not null default '',
  cuenta_pago     text not null default '',
  requiere_ds     boolean not null default false,    -- hay que emitir documento soporte en Siigo
  estado          text not null default 'por_revisar' check (estado in ('por_revisar', 'revisada')),
  archivo         text not null default '',          -- ruta del original en el bucket
  archivo_tipo    text not null default '',
  extraido        jsonb not null default '{}'::jsonb, -- lo que leyó la IA o el XML, tal cual
  user_id         uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists conta_fact_fecha_idx on public.conta_facturas (fecha);
create index if not exists conta_fact_nit_idx on public.conta_facturas (tercero_nit, fecha desc);
-- Duplicados: la misma factura electrónica (CUFE) o el mismo número
-- del mismo proveedor no entran dos veces.
create unique index if not exists conta_fact_cufe_key on public.conta_facturas (cufe) where cufe <> '';
create unique index if not exists conta_fact_ref_key on public.conta_facturas (tercero_nit, upper(referencia))
  where tercero_nit <> '' and referencia <> '';

-- Ajustes (comprobante de Siigo, cuentas por defecto, NIT de la empresa…)
create table if not exists public.conta_config (
  clave      text primary key,
  valor      text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.conta_cuentas  enable row level security;
alter table public.conta_terceros enable row level security;
alter table public.conta_facturas enable row level security;
alter table public.conta_config   enable row level security;

drop policy if exists "conta_cuentas_admin" on public.conta_cuentas;
create policy "conta_cuentas_admin" on public.conta_cuentas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "conta_terceros_admin" on public.conta_terceros;
create policy "conta_terceros_admin" on public.conta_terceros
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "conta_facturas_admin" on public.conta_facturas;
create policy "conta_facturas_admin" on public.conta_facturas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "conta_config_admin" on public.conta_config;
create policy "conta_config_admin" on public.conta_config
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop trigger if exists conta_cuentas_updated_at on public.conta_cuentas;
create trigger conta_cuentas_updated_at before update on public.conta_cuentas
  for each row execute function public.tocar_updated_at();
drop trigger if exists conta_terceros_updated_at on public.conta_terceros;
create trigger conta_terceros_updated_at before update on public.conta_terceros
  for each row execute function public.tocar_updated_at();
drop trigger if exists conta_facturas_updated_at on public.conta_facturas;
create trigger conta_facturas_updated_at before update on public.conta_facturas
  for each row execute function public.tocar_updated_at();
drop trigger if exists conta_config_updated_at on public.conta_config;
create trigger conta_config_updated_at before update on public.conta_config
  for each row execute function public.tocar_updated_at();

-- Consecutivo interno por mes: CC-2026-12-001, CC-2026-12-002, …
-- Usa la misma tabla «consecutivos» que los reportes.
create or replace function public.siguiente_consecutivo_conta(p_fecha date)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  n bigint;
  p text;
begin
  if not public.es_admin() then
    raise exception 'Solo administradores';
  end if;
  if p_fecha is null then
    raise exception 'Falta la fecha';
  end if;
  p := 'CC-' || to_char(p_fecha, 'YYYY-MM');
  insert into public.consecutivos (prefijo, ultimo)
  values (p, 1)
  on conflict (prefijo) do update set ultimo = public.consecutivos.ultimo + 1
  returning ultimo into n;
  return p || '-' || lpad(n::text, 3, '0');
end;
$$;

revoke all on function public.siguiente_consecutivo_conta(date) from public, anon;
grant execute on function public.siguiente_consecutivo_conta(date) to authenticated;

-- Originales: bucket PRIVADO, solo administradores.
insert into storage.buckets (id, name, public)
values ('contabilidad', 'contabilidad', false)
on conflict (id) do nothing;

update storage.buckets
   set public = false,
       file_size_limit = 15728640,          -- 15 MB por archivo
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp',
                                  'application/pdf', 'application/xml', 'text/xml', 'application/zip']
 where id = 'contabilidad';

drop policy if exists "conta_arch_select" on storage.objects;
create policy "conta_arch_select" on storage.objects
  for select to authenticated using (bucket_id = 'contabilidad' and public.es_admin());

drop policy if exists "conta_arch_insert" on storage.objects;
create policy "conta_arch_insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'contabilidad' and public.es_admin());

drop policy if exists "conta_arch_delete" on storage.objects;
create policy "conta_arch_delete" on storage.objects
  for delete to authenticated using (bucket_id = 'contabilidad' and public.es_admin());

-- ============================================================
-- 11) ENDURECIMIENTO (avisos de seguridad de Supabase)
--     rls_auto_enable() la crea Supabase (activa RLS en tablas
--     nuevas). Es un event trigger: nadie debe llamarla por la API.
--     Avisos que quedan A PROPÓSITO:
--     · es_admin(), siguiente_numero() y siguiente_consecutivo_conta()
--       ejecutables por «authenticated»: las usan las políticas RLS y
--       el portal; las de consecutivo revisan la sesión por dentro.
--     · «consecutivos» con RLS y sin políticas: solo se toca a través
--       de esas funciones.
--     · La protección de contraseñas filtradas se prende en el
--       dashboard (Authentication), no por SQL.
-- ============================================================
do $$
begin
  if exists (select 1 from pg_proc where proname = 'rls_auto_enable'
             and pronamespace = 'public'::regnamespace) then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

-- ============================================================
-- 12) CONTABILIDAD fase 2: ventas, notas crédito, IVA y resultados
--     (solo administradores, igual que la sección 10)
-- ============================================================

-- Compras: notas crédito del proveedor y destino del IVA.
--   iva_tratamiento  descontable → débito al 2408 · costo → se suma al
--                    costo (IVA de materiales cuando el IVA de la venta
--                    se cobra solo sobre la utilidad, art. 1.3.1.7.9 DUR 1625)
--   clase            bien / servicio: decide la casilla del formulario 300
--   iva_detalle      [{ tarifa, base, iva }] tal como viene en el XML
--   afecta           nota crédito: número de la factura que corrige
alter table public.conta_facturas drop constraint if exists conta_facturas_tipo_check;
alter table public.conta_facturas add constraint conta_facturas_tipo_check
  check (tipo in ('factura_electronica', 'factura_papel', 'documento_soporte', 'nota_credito'));
alter table public.conta_facturas
  add column if not exists iva_tratamiento text not null default 'descontable'
    check (iva_tratamiento in ('descontable', 'costo')),
  add column if not exists clase text not null default 'bien' check (clase in ('bien', 'servicio')),
  add column if not exists iva_detalle jsonb not null default '[]'::jsonb,
  add column if not exists afecta text not null default '';

-- Ventas: se emiten en Siigo; aquí se sube su ZIP/XML. NO se exportan
-- a Siigo (quedarían dobles). Las notas crédito van con valores
-- positivos y tipo «nota_credito»: el portal las resta.
create table if not exists public.conta_ventas (
  id              uuid primary key default gen_random_uuid(),
  fecha           date not null,
  tipo            text not null default 'factura' check (tipo in ('factura', 'nota_credito')),
  origen          text not null default 'manual' check (origen in ('xml', 'manual')),
  numero          text not null default '',
  cufe            text not null default '',
  afecta          text not null default '',
  cliente_nit     text not null default '',
  cliente_nombre  text not null default '',
  detalle         text not null default '',
  subtotal        numeric(16, 2) not null default 0 check (subtotal >= 0), -- valor antes de IVA
  iva             numeric(16, 2) not null default 0 check (iva >= 0),
  iva_detalle     jsonb not null default '[]'::jsonb,                      -- [{ tarifa, base, iva }]
  otros_impuestos numeric(16, 2) not null default 0 check (otros_impuestos >= 0),
  total           numeric(16, 2) not null default 0 check (total >= 0),
  retefuente      numeric(16, 2) not null default 0 check (retefuente >= 0), -- lo que retuvo el cliente
  reteiva         numeric(16, 2) not null default 0 check (reteiva >= 0),
  reteica         numeric(16, 2) not null default 0 check (reteica >= 0),
  estado          text not null default 'por_revisar' check (estado in ('por_revisar', 'revisada')),
  archivo         text not null default '',
  archivo_tipo    text not null default '',
  extraido        jsonb not null default '{}'::jsonb,
  user_id         uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists conta_ventas_fecha_idx on public.conta_ventas (fecha);
create unique index if not exists conta_ventas_cufe_key on public.conta_ventas (cufe) where cufe <> '';
create unique index if not exists conta_ventas_numero_key on public.conta_ventas (tipo, upper(numero)) where numero <> '';

-- Registro mensual de lo que no llega como factura. Solo alimenta el
-- estado de resultados; no pasa a Siigo.
create table if not exists public.conta_mensual (
  mes        text not null check (mes ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  concepto   text not null check (concepto in
               ('nomina', 'seguridad_social', 'intereses', 'impuestos', 'depreciacion')),
  valor      numeric(16, 2) not null default 0 check (valor >= 0),
  updated_at timestamptz not null default now(),
  primary key (mes, concepto)
);

alter table public.conta_ventas  enable row level security;
alter table public.conta_mensual enable row level security;

drop policy if exists "conta_ventas_admin" on public.conta_ventas;
create policy "conta_ventas_admin" on public.conta_ventas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "conta_mensual_admin" on public.conta_mensual;
create policy "conta_mensual_admin" on public.conta_mensual
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop trigger if exists conta_ventas_updated_at on public.conta_ventas;
create trigger conta_ventas_updated_at before update on public.conta_ventas
  for each row execute function public.tocar_updated_at();
drop trigger if exists conta_mensual_updated_at on public.conta_mensual;
create trigger conta_mensual_updated_at before update on public.conta_mensual
  for each row execute function public.tocar_updated_at();

-- ============================================================
-- 13) OBRAS Y TRABAJADORES (solo administradores)
--     Las listas que comparten el Planeador, las Reclamaciones y
--     el Inventario. Los trabajadores de aquí NO son usuarios del
--     portal: son solo nombres para planear la semana.
-- ============================================================
create table if not exists public.obras (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null check (nombre = btrim(nombre) and char_length(nombre) between 1 and 60),
  torres     smallint not null default 0 check (torres between 0 and 100),  -- 0 = todavía no se sabe
  color      text not null check (color ~ '^#[0-9a-f]{6}$'),                -- lo pone el portal
  activa     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trabajadores (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null check (nombre = btrim(nombre) and char_length(nombre) between 1 and 60),
  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- El mismo nombre no entra dos veces («Cristalina» y «cristalina»).
create unique index if not exists obras_nombre_key        on public.obras (lower(nombre));
create unique index if not exists trabajadores_nombre_key on public.trabajadores (lower(nombre));

alter table public.obras        enable row level security;
alter table public.trabajadores enable row level security;

-- Permisos escritos a mano: sin sesión, nada; con sesión, lo que
-- deje pasar la política (solo administradores). Se quita primero
-- todo porque Supabase da de más por defecto (truncate no pasa por RLS).
revoke all on public.obras, public.trabajadores from anon, authenticated;
grant select, insert, update, delete on public.obras, public.trabajadores to authenticated;

drop policy if exists "obras_admin" on public.obras;
create policy "obras_admin" on public.obras
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "trabajadores_admin" on public.trabajadores;
create policy "trabajadores_admin" on public.trabajadores
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop trigger if exists obras_updated_at on public.obras;
create trigger obras_updated_at before update on public.obras
  for each row execute function public.tocar_updated_at();
drop trigger if exists trabajadores_updated_at on public.trabajadores;
create trigger trabajadores_updated_at before update on public.trabajadores
  for each row execute function public.tocar_updated_at();

-- Las obras de arranque: solo si la lista está vacía, para no
-- revivir una que se borró. Los mismos colores que obras-store.js.
insert into public.obras (nombre, torres, color)
select v.nombre, v.torres, v.color
  from (values ('Cristalina', 17, '#185fa5'), ('El Lago', 0, '#0f6e56'),
               ('Natura', 0, '#993556'), ('Marisma', 0, '#5b4bb5')) as v (nombre, torres, color)
 where not exists (select 1 from public.obras);

-- ============================================================
-- 14) PLAN SEMANAL (solo administradores)
--     Quién va a qué obra, qué días y qué le toca hacer. De aquí
--     salen el PDF de cada trabajador y el informe del jefe.
--     Cada semana se guarda por su lunes y los días van de
--     1 (lunes) a 7 (domingo).
-- ============================================================
create table if not exists public.plan_semanas (
  lunes      date primary key check (extract(isodow from lunes) = 1),
  domingo    boolean not null default false,   -- ¿esa semana se trabaja el domingo?
  aviso      boolean not null default true,    -- «puede haber un cambio de obra» en el PDF
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Una fila por trabajo. Va a una obra O a otro lugar escrito a mano,
-- nunca a los dos. «restrict»: una obra o un trabajador con trabajos no
-- se borra (se desactiva), para no perder la evidencia de lo hecho.
create table if not exists public.plan_trabajos (
  id            uuid primary key default gen_random_uuid(),
  semana        date not null check (extract(isodow from semana) = 1),
  trabajador_id uuid not null references public.trabajadores (id) on delete restrict,
  dias          smallint[] not null
                check (cardinality(dias) between 1 and 7 and dias <@ '{1,2,3,4,5,6,7}'::smallint[]),
  obra_id       uuid references public.obras (id) on delete restrict,
  lugar         text check (lugar = btrim(lugar) and char_length(lugar) between 1 and 80),
  torres        smallint[] not null default '{}' check (cardinality(torres) <= 100),
  tarea         text not null check (tarea = btrim(tarea) and char_length(tarea) between 1 and 500),
  revisar       text[] not null default '{}' check (cardinality(revisar) <= 20),
  materiales    text not null default '' check (char_length(materiales) <= 500),
  notas         text not null default '' check (char_length(notas) <= 500),
  hecho         boolean not null default false,
  falta         text not null default '' check (char_length(falta) <= 300),    -- qué quedó pendiente
  fotos         jsonb not null default '[]'
                check (case when jsonb_typeof(fotos) = 'array' then jsonb_array_length(fotos) <= 4 else false end),
  viene_de      uuid references public.plan_trabajos (id) on delete set null,  -- pendiente de la semana anterior
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check ((obra_id is null) <> (lugar is null))
);

-- El día cuenta completo: un trabajador no se repite el mismo día. Un
-- índice único por día lo asegura aunque dos personas guarden a la vez.
do $$
begin
  for d in 1..7 loop
    execute format('create unique index if not exists plan_trabajos_dia_%s on public.plan_trabajos (trabajador_id, semana) where %s = any (dias)', d, d);
  end loop;
end $$;

-- Un pendiente se pasa una sola vez a la semana siguiente.
create unique index if not exists plan_trabajos_viene_de_key on public.plan_trabajos (viene_de);
create index if not exists plan_trabajos_semana_idx     on public.plan_trabajos (semana);
create index if not exists plan_trabajos_trabajador_idx on public.plan_trabajos (trabajador_id);
create index if not exists plan_trabajos_obra_idx       on public.plan_trabajos (obra_id);

alter table public.plan_semanas  enable row level security;
alter table public.plan_trabajos enable row level security;

revoke all on public.plan_semanas, public.plan_trabajos from anon, authenticated;
grant select, insert, update, delete on public.plan_semanas, public.plan_trabajos to authenticated;

drop policy if exists "plan_semanas_admin" on public.plan_semanas;
create policy "plan_semanas_admin" on public.plan_semanas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "plan_trabajos_admin" on public.plan_trabajos;
create policy "plan_trabajos_admin" on public.plan_trabajos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop trigger if exists plan_semanas_updated_at on public.plan_semanas;
create trigger plan_semanas_updated_at before update on public.plan_semanas
  for each row execute function public.tocar_updated_at();
drop trigger if exists plan_trabajos_updated_at on public.plan_trabajos;
create trigger plan_trabajos_updated_at before update on public.plan_trabajos
  for each row execute function public.tocar_updated_at();

-- ============================================================
-- 15) RECLAMACIONES (solo administradores)
--     La carta formal a la constructora cuando otros contratistas
--     dañan la cubierta. El número (REC-001) lo da
--     siguiente_numero('REC'), igual que en los reportes.
-- ============================================================
-- A quién se le dirigen. Si se borra la obra, el ingeniero queda sin obra.
create table if not exists public.ingenieros (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null check (nombre = btrim(nombre) and char_length(nombre) between 1 and 60),
  obra_id    uuid references public.obras (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ingenieros_nombre_key on public.ingenieros (lower(nombre));
create index if not exists ingenieros_obra_idx on public.ingenieros (obra_id);

-- Lo que dice la carta queda escrito en la fila: si después cambia el
-- ingeniero o un texto del portal, la que ya se mandó no cambia.
-- danos: [{ tipo, titulo, texto, fotos: [{ src, pie }] }], con 12 fotos
-- en total. Por eso el límite se cuenta sobre todos los daños juntos.
create table if not exists public.reclamaciones (
  id           uuid primary key default gen_random_uuid(),
  numero       text not null unique check (numero ~ '^REC-[0-9]{3,}$'),
  fecha        date not null,
  obra_id      uuid references public.obras (id) on delete restrict,
  lugar        text check (lugar = btrim(lugar) and char_length(lugar) between 1 and 80),
  torres       smallint[] not null default '{}' check (cardinality(torres) <= 100),
  sitio        text not null default '' check (char_length(sitio) <= 80),          -- «azotea, costado norte»
  dirigido_a   text not null default '' check (char_length(dirigido_a) <= 60),     -- vacío = residente de obra
  constructora text not null default '' check (char_length(constructora) <= 80),
  contrato     text not null default '' check (char_length(contrato) <= 40),
  intro        text not null check (char_length(intro) between 1 and 600),
  danos        jsonb not null
               check (case when jsonb_typeof(danos) = 'array' then jsonb_array_length(danos) between 1 and 5 else false end),
  horas        numeric(6,1) check (horas > 0),
  personas     smallint     check (personas between 1 and 999),
  area         numeric(8,1) check (area > 0),                                      -- m² por reparar
  valor        bigint       check (valor between 1 and 99999999999),               -- costo de reparar, en pesos
  solicitudes  text[] not null default '{}' check (cardinality(solicitudes) <= 8),
  plazo        smallint not null default 3 check (plazo between 0 and 60),         -- días hábiles; 0 = sin plazo
  estado       text not null default 'por_enviar' check (estado in ('por_enviar', 'enviada', 'respondida', 'resuelta')),
  estado_el    date not null default current_date,                                 -- desde cuándo está así
  respuesta    text not null default '' check (char_length(respuesta) <= 600),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((obra_id is null) <> (lugar is null)),
  check (jsonb_array_length(jsonb_path_query_array(danos, '$[*].fotos[*]')) <= 12)
);
create index if not exists reclamaciones_obra_idx on public.reclamaciones (obra_id);

alter table public.ingenieros    enable row level security;
alter table public.reclamaciones enable row level security;

revoke all on public.ingenieros, public.reclamaciones from anon, authenticated;
grant select, insert, update, delete on public.ingenieros, public.reclamaciones to authenticated;

drop policy if exists "ingenieros_admin" on public.ingenieros;
create policy "ingenieros_admin" on public.ingenieros
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "reclamaciones_admin" on public.reclamaciones;
create policy "reclamaciones_admin" on public.reclamaciones
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop trigger if exists ingenieros_updated_at on public.ingenieros;
create trigger ingenieros_updated_at before update on public.ingenieros
  for each row execute function public.tocar_updated_at();
drop trigger if exists reclamaciones_updated_at on public.reclamaciones;
create trigger reclamaciones_updated_at before update on public.reclamaciones
  for each row execute function public.tocar_updated_at();

-- ============================================================
-- 16) INVENTARIO (solo administradores)
--     Qué hay en cada obra: materiales, herramientas y equipos,
--     con cantidad y unidad. Sin precios. Las cantidades se mueven
--     con las dos funciones de abajo, que cuentan en el servidor:
--     si dos personas guardan a la vez, ningún cambio se pierde.
-- ============================================================
-- Una fila por artículo y sitio. El sitio es una torre (su azotea, o un
-- apartamento si «apto» tiene número) O un lugar escrito a mano
-- («Bodega»). Sin obra es un lugar por fuera de las obras.
create table if not exists public.inventario (
  id         uuid primary key default gen_random_uuid(),
  obra_id    uuid references public.obras (id) on delete restrict,
  torre      smallint check (torre between 1 and 100),
  apto       text check (apto = btrim(apto) and char_length(apto) between 1 and 12),
  lugar      text check (lugar = btrim(lugar) and char_length(lugar) between 1 and 80),
  articulo   text not null check (articulo = btrim(articulo) and char_length(articulo) between 1 and 60),
  tipo       text not null check (tipo in ('material', 'herramienta', 'equipo')),
  unidad     text not null check (unidad = btrim(unidad) and char_length(unidad) between 1 and 20),   -- en singular: «rollo»
  cantidad   numeric(10,2) not null check (cantidad >= 0),
  minimo     numeric(10,2) check (minimo > 0),                         -- avisa cuando queda esto o menos; null = no avisa
  foto       text not null default '' check (char_length(foto) <= 300),
  quien_id   uuid references auth.users (id) on delete set null,       -- el último cambio (lo firma el servidor)
  quien      text not null default '',
  cambio_el  timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check ((torre is null) <> (lugar is null)),
  check (torre is null or obra_id is not null),
  check (apto is null or torre is not null)
);
-- El mismo artículo no se repite en el mismo sitio: se suma.
create unique index if not exists inventario_sitio_key on public.inventario
  (obra_id, torre, lower(apto), lower(lugar), lower(articulo), lower(unidad)) nulls not distinct;

-- La historia. Cada fila guarda los nombres como eran ese día, para que
-- siga diciendo lo mismo si el artículo o la obra cambian o se eliminan.
create table if not exists public.inventario_cambios (
  id         bigint generated always as identity primary key,
  que        text not null check (que in ('entra', 'sale', 'traslada', 'cuenta', 'edita', 'elimina')),
  articulo   text not null,
  unidad     text not null,
  antes      numeric(10,2) not null,             -- cuánto había
  quedan     numeric(10,2) not null,             -- y cuánto quedó
  obra_id    uuid references public.obras (id) on delete set null,
  sitio      text not null,                      -- «Cristalina, torre 3, azotea»
  a_obra_id  uuid references public.obras (id) on delete set null,
  a_sitio    text not null default '',           -- a dónde se llevó
  nota       text not null default '' check (char_length(nota) <= 200),
  quien_id   uuid references auth.users (id) on delete set null,
  quien      text not null default '',
  cambio_el  timestamptz not null default now()
);
create index if not exists inventario_cambios_obra_idx   on public.inventario_cambios (obra_id, id desc);
create index if not exists inventario_cambios_a_obra_idx on public.inventario_cambios (a_obra_id, id desc);

alter table public.inventario         enable row level security;
alter table public.inventario_cambios enable row level security;

-- La historia se escribe y se lee, pero no se cambia ni se borra.
revoke all on public.inventario, public.inventario_cambios from anon, authenticated;
grant select, insert, update, delete on public.inventario to authenticated;
grant select, insert on public.inventario_cambios to authenticated;

drop policy if exists "inventario_admin" on public.inventario;
create policy "inventario_admin" on public.inventario
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "inventario_cambios_admin" on public.inventario_cambios;
create policy "inventario_cambios_admin" on public.inventario_cambios
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- Quién y cuándo lo pone el servidor, igual que en los eventos.
create or replace function public.firmar_inventario()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.quien_id  := auth.uid();
  new.quien     := coalesce(
    (select nullif(raw_user_meta_data->>'full_name', '') from auth.users where id = auth.uid()),
    (select nullif(nombre, '') from public.perfiles where id = auth.uid()),
    '');
  new.cambio_el := now();
  return new;
end;
$$;
revoke all on function public.firmar_inventario() from public, anon, authenticated;

drop trigger if exists inventario_firmar on public.inventario;
create trigger inventario_firmar before insert or update on public.inventario
  for each row execute function public.firmar_inventario();
drop trigger if exists inventario_cambios_firmar on public.inventario_cambios;
create trigger inventario_cambios_firmar before insert on public.inventario_cambios
  for each row execute function public.firmar_inventario();

-- «Cristalina, torre 3, azotea», «Natura, Bodega»
create or replace function public.sitio_inventario(i public.inventario)
returns text
language sql stable set search_path = public
as $$
  select concat_ws(', ',
    (select nombre from public.obras where id = i.obra_id),
    'torre ' || i.torre,
    case when i.torre is not null then coalesce('apartamento ' || i.apto, 'azotea') end,
    i.lugar);
$$;
revoke all on function public.sitio_inventario(public.inventario) from public, anon;
grant execute on function public.sitio_inventario(public.inventario) to authenticated;

-- Cambiar los datos o eliminar también queda en la historia.
create or replace function public.anotar_inventario()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    insert into public.inventario_cambios (que, articulo, unidad, antes, quedan, obra_id, sitio)
    values ('elimina', old.articulo, old.unidad, old.cantidad, 0, old.obra_id, public.sitio_inventario(old));
  else
    insert into public.inventario_cambios (que, articulo, unidad, antes, quedan, obra_id, sitio, nota)
    values ('edita', new.articulo, new.unidad, new.cantidad, new.cantidad, new.obra_id, public.sitio_inventario(new), concat_ws('. ',
      case when old.articulo <> new.articulo then 'Antes se llamaba ' || old.articulo end,
      case when old.unidad <> new.unidad then 'Antes se contaba por ' || old.unidad end,
      case when old.tipo <> new.tipo then 'Antes era ' || old.tipo end,
      case when old.minimo is distinct from new.minimo then
        coalesce('Ahora avisa con ' || replace(trim_scale(new.minimo)::text, '.', ','), 'Ya no avisa') end));
  end if;
  return null;
end;
$$;
revoke all on function public.anotar_inventario() from public, anon, authenticated;

drop trigger if exists inventario_anotar_datos on public.inventario;
create trigger inventario_anotar_datos after update on public.inventario
  for each row when ((old.articulo, old.unidad, old.tipo, old.minimo) is distinct from (new.articulo, new.unidad, new.tipo, new.minimo))
  execute function public.anotar_inventario();
drop trigger if exists inventario_anotar_borrado on public.inventario;
create trigger inventario_anotar_borrado after delete on public.inventario
  for each row execute function public.anotar_inventario();

-- Agrega un artículo. Si ya estaba en ese sitio le suma, y solo completa
-- lo que le faltaba (el mínimo o la foto).
create or replace function public.agregar_inventario(p_articulo jsonb)
returns public.inventario
language plpgsql set search_path = public
as $$
declare
  n public.inventario := jsonb_populate_record(null::public.inventario, p_articulo);
  r public.inventario;
begin
  if coalesce(n.cantidad, 0) <= 0 then
    raise exception 'La cantidad tiene que ser mayor que cero.';
  end if;
  insert into public.inventario as i (obra_id, torre, apto, lugar, articulo, tipo, unidad, cantidad, minimo, foto)
  values (n.obra_id, n.torre, n.apto, n.lugar, n.articulo, n.tipo, n.unidad, n.cantidad, n.minimo, coalesce(n.foto, ''))
  on conflict (obra_id, torre, lower(apto), lower(lugar), lower(articulo), lower(unidad)) do update
    set cantidad = i.cantidad + excluded.cantidad,
        minimo   = coalesce(i.minimo, excluded.minimo),
        foto     = coalesce(nullif(i.foto, ''), excluded.foto)
  returning * into r;
  insert into public.inventario_cambios (que, articulo, unidad, antes, quedan, obra_id, sitio)
  values ('entra', r.articulo, r.unidad, r.cantidad - n.cantidad, r.cantidad, r.obra_id, public.sitio_inventario(r));
  return r;
end;
$$;
revoke all on function public.agregar_inventario(jsonb) from public, anon;
grant execute on function public.agregar_inventario(jsonb) to authenticated;

-- Mueve una cantidad: entra, sale, se traslada a otro sitio o se vuelve a
-- contar (ahí p_cantidad es lo que hay). p_destino: { obra_id, torre, apto, lugar }
create or replace function public.mover_inventario(p_id uuid, p_que text, p_cantidad numeric, p_nota text default '', p_destino jsonb default null)
returns public.inventario
language plpgsql set search_path = public
as $$
declare
  a public.inventario;
  b public.inventario;
  n numeric := round(p_cantidad, 2);
  habia numeric;
  queda numeric;
begin
  if p_que is null or p_que not in ('entra', 'sale', 'traslada', 'cuenta') or n is null or n < 0 or (n = 0 and p_que <> 'cuenta') then
    raise exception 'La cantidad no es válida.';
  end if;
  select * into a from public.inventario where id = p_id for update;
  if not found then
    raise exception 'Ya no existe: alguien lo eliminó.';
  end if;
  habia := a.cantidad;
  queda := case p_que when 'entra' then habia + n when 'cuenta' then n else habia - n end;
  if queda < 0 then
    raise exception 'No alcanza: ahí hay %.', replace(trim_scale(habia)::text, '.', ',');
  end if;

  if p_que = 'traslada' then
    b := jsonb_populate_record(null::public.inventario, p_destino);
    insert into public.inventario as i (obra_id, torre, apto, lugar, articulo, tipo, unidad, cantidad)
    values (b.obra_id, b.torre, b.apto, b.lugar, a.articulo, a.tipo, a.unidad, n)
    on conflict (obra_id, torre, lower(apto), lower(lugar), lower(articulo), lower(unidad)) do update
      set cantidad = i.cantidad + excluded.cantidad
    returning * into b;
    if b.id = a.id then
      raise exception 'Ya está en ese lugar. Escoge otro.';
    end if;
    if queda = 0 and b.foto = '' and a.foto <> '' then   -- se fue todo: la foto se va con él
      update public.inventario set foto = a.foto where id = b.id;
      a.foto := '';
    end if;
  end if;

  update public.inventario set cantidad = queda, foto = a.foto where id = a.id returning * into a;
  insert into public.inventario_cambios (que, articulo, unidad, antes, quedan, obra_id, sitio, a_obra_id, a_sitio, nota)
  values (p_que, a.articulo, a.unidad, habia, queda,
    a.obra_id, public.sitio_inventario(a), b.obra_id, coalesce(public.sitio_inventario(b), ''), coalesce(btrim(p_nota), ''));
  return a;
end;
$$;
revoke all on function public.mover_inventario(uuid, text, numeric, text, jsonb) from public, anon;
grant execute on function public.mover_inventario(uuid, text, numeric, text, jsonb) to authenticated;
