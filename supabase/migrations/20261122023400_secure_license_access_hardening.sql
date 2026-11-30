-- Réapplique le cloisonnement du registre de licences après détection d'une
-- dérive distante ayant réintroduit des policies anon ouvertes.
-- Toutes les lectures/écritures passent par l'API serveur avec sa clé service_role.

BEGIN;

ALTER TABLE public.licenses ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  policy_row record;
BEGIN
  FOR policy_row IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'licenses'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.licenses', policy_row.policyname);
  END LOOP;
END
$$;

REVOKE ALL PRIVILEGES ON TABLE public.licenses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.licenses TO service_role;

-- L'ancien accès client est remplacé par /api/admin/licenses.
DROP VIEW IF EXISTS public.licenses_admin_view;

COMMIT;
