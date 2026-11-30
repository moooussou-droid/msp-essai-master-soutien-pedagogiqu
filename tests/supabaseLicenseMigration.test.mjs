import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL('../supabase/migrations/20261122023400_secure_license_access_hardening.sql', import.meta.url);
const migration = await readFile(migrationPath, 'utf8');
const legacyMigrationPath = new URL('../supabase/migrations/20261123000000_legacy_license_registry.sql', import.meta.url);
const legacyMigration = await readFile(legacyMigrationPath, 'utf8');

test('la migration de registre de licences retire les policies et droits publics', () => {
  assert.match(migration, /ALTER TABLE public\.licenses ENABLE ROW LEVEL SECURITY/i);
  assert.match(migration, /DROP POLICY IF EXISTS %I ON public\.licenses/i);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE public\.licenses FROM PUBLIC, anon, authenticated/i);
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.licenses TO service_role/i);
  assert.doesNotMatch(migration, /GRANT\b[^;]*\bTO\s+(?:PUBLIC|anon|authenticated)\b/i);
});

test('le nouveau registre legacy ne garde que des empreintes et n’affaiblit pas la table licenses', () => {
  assert.match(legacyMigration, /CREATE TABLE IF NOT EXISTS public\.legacy_licenses/i);
  assert.match(legacyMigration, /code_hash text primary key/i);
  assert.match(legacyMigration, /name text not null/i);
  assert.match(legacyMigration, /plan text not null/i);
  assert.match(legacyMigration, /expires_at timestamptz not null/i);
  assert.match(legacyMigration, /ALTER TABLE public\.legacy_licenses ENABLE ROW LEVEL SECURITY/i);
  assert.match(legacyMigration, /REVOKE ALL PRIVILEGES ON TABLE public\.legacy_licenses FROM PUBLIC, anon, authenticated/i);
  assert.match(legacyMigration, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.legacy_licenses TO service_role/i);
  assert.doesNotMatch(legacyMigration, /GRANT\b[^;]*\bTO\s+(?:PUBLIC|anon|authenticated)\b/i);
  assert.doesNotMatch(legacyMigration, /ALTER TABLE public\.licenses|DROP TABLE|public\.backups/i);
});
