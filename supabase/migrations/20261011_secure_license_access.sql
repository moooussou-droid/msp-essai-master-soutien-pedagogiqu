-- Codes MSP1 : tout accès au registre des licences passe par l’API serveur.
-- Cette migration conserve les lignes existantes, mais retire les policies et
-- privilèges publics qui permettaient à n’importe quel navigateur de lire,
-- créer ou révoquer des codes.

begin;

alter table public.licenses enable row level security;

do $$
declare
  policy_row record;
begin
  for policy_row in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'licenses'
  loop
    execute format('drop policy if exists %I on public.licenses', policy_row.policyname);
  end loop;
end
$$;

revoke all privileges on table public.licenses from public, anon, authenticated;
grant select, insert, update on table public.licenses to service_role;

-- L’ancienne vue était conçue pour l’application cliente. La liste admin passe
-- maintenant par /api/admin/licenses, après contrôle d’une session HttpOnly.
drop view if exists public.licenses_admin_view;

commit;
