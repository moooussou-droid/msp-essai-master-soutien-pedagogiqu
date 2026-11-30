# Audit de sécurité — suivi MSP v67

**Date de mise à jour :** 11 octobre 2026  
**Verdict :** **NE PAS PUBLIER** — le registre licences est maintenant cloisonné, mais les sauvegardes restent ouvertes au rôle public et la configuration de production Vercel est incomplète.

## Périmètre et changements distants

Audit statique et tests locaux de `/home/user/msp-v67-refonte`, puis contrôles en lecture seule de Supabase et des variables Vercel du projet de production que vous avez identifié (`msp-essai-master-soutien-pedagogique`). Aucun enregistrement de table Supabase ni aucune valeur de secret Vercel n’ont été lus.

Après votre autorisation précédente, j’ai appliqué au projet Supabase configuré par `src/utils/cloudConfig.ts` uniquement le durcissement de `public.licenses`, via une migration Supabase. **Depuis votre instruction de ne plus modifier Supabase à distance, cette reprise n’a effectué aucune écriture distante.** Aucun changement Vercel n’a été effectué et les policies `backups` n’ont pas été modifiées.

## Supabase — licences corrigées et vérifiées

Avant le changement, `public.licenses` permettait au rôle `anon` de lire, insérer et modifier toutes les lignes (`qual`/`with_check = true`). Les colonnes de la table incluent `code`, `name` et `status`; le registre était donc exposé aux requêtes publiques et son état pouvait être altéré.

Migration appliquée : **`20261122023400_secure_license_access_hardening`**. Le SQL est conservé dans le dépôt sous `supabase/migrations/20261122023400_secure_license_access_hardening.sql` et retire les policies existantes, révoque les privilèges de `PUBLIC`, `anon` et `authenticated`, puis laisse l’accès nécessaire à `service_role`.

Vérification après migration :

- `pg_policies` ne retourne **aucune policy** sur `public.licenses`;
- le rôle `anon` et `authenticated` n’ont aucun privilège effectif parmi `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` et `TRIGGER`;
- `service_role` garde les privilèges serveur;
- l’ancienne vue `licenses_admin_view` n’existe plus;
- Supabase liste la migration `20261122023400` sous le nom `secure_license_access_hardening`.

La table de licences n’a pas été lue; ce constat porte sur les policies, privilèges et métadonnées de schéma, pas sur une enquête d’accès antérieur.

## Supabase — sauvegardes toujours exposées (P1 ouvert)

`public.backups` a RLS activé, mais les policies publiques `backups_anon_select`, `backups_anon_insert` et `backups_anon_update` sont toujours en place avec des conditions `true`. Le client de `src/utils/cloudSync.ts` appelle directement l’API REST Supabase avec la clé `anon` intégrée au navigateur.

Les contenus `data` sont chiffrés côté client (AES-GCM 256 bits, PBKDF2-SHA-256), donc l’observation de la policy ne prouve pas que des textes en clair ont été lus. En revanche, les identifiants de synchronisation et les blobs sont publiquement lisibles, et toute personne peut insérer/modifier une sauvegarde pour un code connu. L’intégrité et la disponibilité des sauvegardes ne sont donc pas protégées.

Je n’ai pas coupé ces accès : cela arrêterait la synchronisation cloud existante. Il faut remplacer l’accès direct par un mécanisme serveur/authentifié, puis retirer les policies publiques; en attendant, ce risque demeure.

## Vercel — cible confirmée, configuration de production incomplète

Le projet confirmé est `msp-essai-master-soutien-pedagogique`. Son inventaire de variables de production contient les noms `SUPABASE_URL`, `SUPABASE_SECRET_KEY` et `MSP_AI_SESSION_SECRET`; aucune valeur n’a été consultée. L’inventaire partagé d’équipe ne contient pas de variables.

Les noms suivants ne figurent pas dans l’inventaire du projet :

- `MSP_ADMIN_PASSWORD` et `MSP_ADMIN_SESSION_SECRET` — nécessaires à la connexion serveur de l’administration;
- `MSP_LICENSE_PRIVATE_KEY` (ou une configuration publique serveur appropriée) — nécessaire à l’émission et à la vérification serveur des licences;
- `VITE_MSP_LICENSE_PUBLIC_KEY` — nécessaire au build client pour la vérification MSP1 hors ligne.

L’absence de ces entrées laisse l’authentification admin, l’émission/vérification serveur des licences et l’activation hors ligne non configurées ou indisponibles. Aucun secret n’a été ajouté/modifié, aucune valeur n’a été lue et aucun déploiement n’a été lancé.

## Durcissements locaux effectués

- `src/utils/safeHtml.ts` retire les commentaires CSS avant vérification, refuse les échappements CSS et rejette les fonctions d’image/réseau (`image`, `image-set`, `cross-fade`) en plus des contrôles existants (`url()`, `@import`, etc.). Les data URLs SVG non fiables sont refusées; les images raster autorisées restent utilisables.
- `src/components/ImageGeneratorScreen.tsx` et `ImageBankScreen.tsx` convertissent les SVG générés par l’application en PNG avant de construire le document imprimable assaini; en cas d’échec de conversion, l’impression est interrompue.
- Traçage des pages de fiches : `AdminPrepFichesScreen.tsx` reçoit des fichiers choisis localement; `prepFiches.ts` les convertit en data URLs et les stocke dans IndexedDB. L’import du ZIP arrive via `PrepFichesScreen.tsx` et `prepFicheTransfer.ts`; la publication/lecture cloud passe par `prepFicheCloudSync.ts`.
- `src/utils/rasterImageSafety.ts` centralise une allowlist raster (JPEG, PNG, WebP, GIF, BMP, AVIF) et la reconnaissance des signatures binaires; `image/svg+xml`, les MIME inconnus et les contenus dont la signature contredit le MIME sont refusés.
- `src/utils/prepFiches.ts` vérifie désormais la signature réelle du fichier d’origine et la cohérence avec son MIME déclaré avant stockage; les images illisibles ne reçoivent plus de dimensions de remplacement.
- `src/utils/prepFicheTransfer.ts` n’exporte ni n’importe de SVG; l’import vérifie le type raster, l’extension, la taille et la signature réelle de chaque page avant toute confirmation ou écriture IndexedDB. Le ZIP est prévalidé par tailles décompressées déclarées afin de rejeter les archives hors limites avant lecture des pages.
- `src/utils/prepFicheCloudSync.ts` vérifie la signature des pages avant publication et après téléchargement; une page cloud au contenu incohérent ne remplace pas la copie locale existante. Le plafond du catalogue cloud des fiches est fixé à 800 MiB dans le client, `server/aiGateway.js`, l’interface et les tests de frontière; le catalogue distinct des ressources orales reste à 850 MiB.
- `src/utils/correspondenceExport.ts` n’intègre que les logos PNG/JPEG base64 de taille limitée dont la signature binaire correspond au type annoncé; les SVG et faux PNG sont ignorés.
- `tests/safeHtml.test.mjs`, `tests/correspondenceExport.test.mjs`, `tests/prepFicheTransfer.test.mjs` et `tests/prepFicheCloudSync.test.mjs` couvrent les SVG/faux MIME rejetés, le PNG valide conservé et l’absence de modification locale lors du rejet d’un ZIP invalide.
- `tests/supabaseLicenseMigration.test.mjs` vérifie statiquement que la migration locale révoque les accès publics et n’accorde les droits qu’à `service_role`.
- Le contrôle de publication détecte les marqueurs de secrets serveur/JWT `service_role` et exige la clé publique MSP1.
- Les tests de ressources couvrent l’ouverture limitée aux types MIME sûrs, les URL HTTP(S) et les domaines YouTube officiels.
- Le scan ciblé d’anciens codes donne zéro occurrence sur les chemins parcourus; ce scan ne prouve pas l’absence de tous les secrets et ne révoque pas d’anciennes copies publiées.

## Validation

| Vérification | Résultat |
|---|---|
| `npx tsc --noEmit` | Réussi |
| `node --test tests/*.test.mjs` | **78/78 réussis** |
| `node --check` sur les scripts modifiés | Réussi |
| `npm run build:lowmem` | Réussi; `dist/` et `deploy/` reconstruits |
| `npm run deploy:check` | **Bloqué** uniquement parce que `VITE_MSP_LICENSE_PUBLIC_KEY` est absente des bundles `dist/` et `deploy/`; tous les autres contrôles affichés passent |
| RLS licences après migration | **Vérifiée** : aucune policy; aucun privilège effectif public sur les rôles `anon`/`authenticated` |
| RLS sauvegardes | **Toujours permissive** : 3 policies anon ouvertes confirmées |

Le build de validation local a bien été reconstruit dans `dist/` et `deploy/`, mais il n’est pas publiable tant que la clé publique Ed25519 correspondant à la clé privée serveur n’est pas configurée au build puis vérifiée par un nouveau `npm run deploy:check`. **Ne générez pas une paire indépendante.**

`tests/audit.ts` n’a pas été exécuté : il importe encore `generateAccessCode` / `verifyAccessCode`, anciennes fonctions incompatibles avec MSP1. Les tests actuels ne remplacent pas un parcours navigateur complet.

## Autres limites qui restent ouvertes

1. **Sauvegardes cloud :** policies anon toujours lisibles/inscriptibles; solution de remplacement nécessaire avant leur retrait sans interruption de service.
2. **Secrets Vercel :** les clés admin/licence nécessaires ne sont pas présentes dans l’inventaire du projet confirmé; leur configuration est à faire côté Vercel, sans les exposer dans le dépôt.
3. **Clé de build MSP1 :** absente localement et des bundles construits; déploiement bloqué.
4. **Identifiant historique exposé :** sa suppression locale ne révoque pas une valeur déjà publiée; vérifier les anciens déploiements/caches et faire tourner tout secret serveur réutilisé.
5. **Abonnement hors ligne et rôles locaux :** stockage et horloge navigateur restent modifiables par son propriétaire; ils ne constituent pas une autorisation serveur.
6. **Limitation des tentatives admin :** compteur actuellement en mémoire par instance serverless, non partagé entre instances.
7. **Révocation hors ligne :** un appareil sans réseau ne peut pas connaître une révocation distante avant sa prochaine vérification.
8. **Anciennes pages IndexedDB :** les données déjà stockées avant le durcissement ne sont pas migrées automatiquement. Les SVG historiques sont refusés à la publication/export ZIP; il faut les remplacer par des fichiers raster valides.

## Actions prioritaires suivantes

1. Configurer dans Vercel les secrets admin/licence requis dans les environnements appropriés et la seule clé publique `VITE_MSP_LICENSE_PUBLIC_KEY` au build; ne jamais exposer une clé privée via `VITE_`.
2. Concevoir puis tester un accès authentifié serveur aux sauvegardes avant de retirer leurs policies publiques.
3. Reconstruire et faire réussir `npm run deploy:check`.
4. Effectuer des tests navigateur et vérifier le déploiement réellement servi.
