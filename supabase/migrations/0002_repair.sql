-- Idempotent repair: safe to run on an existing database (no data is dropped).
-- Adds any column the app expects, grants the server role access, and reloads the PostgREST schema cache.
alter table cameras add column if not exists stream_type text not null default 'none';
alter table cameras add column if not exists stream_endpoint text;
alter table cameras add column if not exists description text;
alter table cameras add column if not exists last_seen timestamptz;
alter table cameras add column if not exists updated_at timestamptz not null default now();
alter table agents add column if not exists version text;
alter table agents add column if not exists camera_states jsonb not null default '[]'::jsonb;
alter table agents add column if not exists last_heartbeat timestamptz;
alter table agents add column if not exists status text not null default 'offline';
create table if not exists settings (key text primary key, value jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
alter table settings enable row level security;
insert into cameras (id, name, model, local_ip, enabled) values
  ('v720','Home Camera 01','V720','192.168.1.3',true), ('v380','Home Camera 02','V380','192.168.1.4',true)
on conflict (id) do nothing;
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
notify pgrst, 'reload schema';
