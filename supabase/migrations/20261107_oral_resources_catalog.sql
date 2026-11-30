-- Catalogue public des poésies, chants, contes et comptines publiés par MSP.
-- Les utilisateurs ne peuvent que lire le catalogue et les fichiers. Seule
-- l’API Vercel, avec le secret Supabase conservé côté serveur, peut publier.

create table if not exists public.msp_oral_resources_catalog (
  catalog_id text primary key check (catalog_id = 'current'),
  version text not null check (char_length(version) between 8 and 80),
  manifest jsonb not null check (jsonb_typeof(manifest) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.msp_oral_resources_catalog enable row level security;
revoke all on table public.msp_oral_resources_catalog from anon, authenticated;
grant select on table public.msp_oral_resources_catalog to anon, authenticated;
grant all on table public.msp_oral_resources_catalog to service_role;

-- Une ligne initiale permet aux publications simultanées de se fusionner avec
-- un compare-and-swap sur la version courante, sans écrasement silencieux.
insert into public.msp_oral_resources_catalog (catalog_id, version, manifest)
values (
  'current',
  'initial000',
  jsonb_build_object(
    'format', 'msp-oral-resources-cloud',
    'schemaVersion', 1,
    'publisherId', 'master-soutien-pedagogique',
    'version', 'initial000',
    'publishedAt', '2026-01-01T00:00:00.000Z',
    'resources', '[]'::jsonb
  )
)
on conflict (catalog_id) do nothing;

drop policy if exists "Public may read published oral resources catalog"
  on public.msp_oral_resources_catalog;
create policy "Public may read published oral resources catalog"
  on public.msp_oral_resources_catalog
  for select
  to anon, authenticated
  using (true);

create or replace function public.touch_msp_oral_resources_catalog_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists msp_oral_resources_catalog_updated_at
  on public.msp_oral_resources_catalog;
create trigger msp_oral_resources_catalog_updated_at
  before update on public.msp_oral_resources_catalog
  for each row execute function public.touch_msp_oral_resources_catalog_updated_at();

-- Les formats de lecture demandés : audio MP3, vidéo MP4, texte TXT,
-- document Word DOC/DOCX et document PDF. La limite par fichier est de 45 Mo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'msp-arts-oraux',
  'msp-arts-oraux',
  true,
  45000000,
  array[
    'audio/mpeg',
    'video/mp4',
    'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/pdf'
  ]::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Aucune politique d’écriture publique n’est créée. L’API serveur authentifiée
-- crée des URL temporaires d’envoi pour les seuls administrateurs habilités.
