-- WATCHTOWER schema. Run in the Supabase SQL editor (or `supabase db push`).
-- All access is server-side via the service-role key; RLS is enabled with NO policies,
-- so the anon/authenticated roles (public API) cannot read or write anything.
create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists cameras (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,31}$'),
  name text not null,
  model text not null,
  local_ip text not null,
  enabled boolean not null default true,
  stream_type text not null default 'none' check (stream_type in ('none','mjpeg','video')),
  stream_endpoint text,
  description text,
  last_seen timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists agents (
  id text primary key,
  name text not null,
  status text not null default 'offline',
  last_heartbeat timestamptz,
  version text,
  camera_states jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists activities (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  camera_id text references cameras(id) on delete set null,
  description text not null,
  created_at timestamptz not null default now()
);

create table if not exists recordings (
  id uuid primary key default gen_random_uuid(),
  camera_id text references cameras(id) on delete set null,
  file_name text not null,
  file_size bigint,
  duration integer,
  storage_reference text,
  created_at timestamptz not null default now()
);

create table if not exists settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists activities_created_idx on activities (created_at desc);
create index if not exists activities_camera_idx on activities (camera_id, created_at desc);
create index if not exists activities_type_idx on activities (event_type);
create index if not exists recordings_camera_idx on recordings (camera_id, created_at desc);
create index if not exists agents_heartbeat_idx on agents (last_heartbeat desc);

create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists cameras_updated_at on cameras;
create trigger cameras_updated_at before update on cameras for each row execute function set_updated_at();

alter table users enable row level security;
alter table cameras enable row level security;
alter table agents enable row level security;
alter table activities enable row level security;
alter table recordings enable row level security;
alter table settings enable row level security;

insert into cameras (id, name, model, local_ip, enabled) values
  ('v720', 'Home Camera 01', 'V720', '192.168.1.3', true),
  ('v380', 'Home Camera 02', 'V380', '192.168.1.4', true)
on conflict (id) do nothing;
