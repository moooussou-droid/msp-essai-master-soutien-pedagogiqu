-- Registre privé de transition pour les anciens codes clients à six chiffres.
-- Le serveur ne stocke que code_hash (HMAC-SHA-256); les codes bruts ne sont
-- ni répliqués ni exposés par une vue publique. Cette migration est locale et
-- ne doit pas être appliquée sans autorisation explicite.

begin;

create table if not exists public.legacy_licenses (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  name text not null check (char_length(name) between 2 and 120),
  plan text not null check (plan in (
    'essentiel', 'complet', 'pro', 'ecole-primaire', 'ecole-complete'
  )),
  status text not null default 'active' check (status in ('active', 'revoked')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.legacy_licenses enable row level security;
revoke all privileges on table public.legacy_licenses from public, anon, authenticated;
grant select, insert, update on table public.legacy_licenses to service_role;

commit;
