# Déployer « Master Soutien Pédagogique » sur Vercel

## Deux modes différents

- **Publication du dossier `deploy/`** : site statique, moteur IA local, téléchargement du catalogue public des fiches et exports hors ligne. Elle n’inclut pas les fonctions `/api/ai/*` et ne peut donc pas publier les fiches ni activer l’IA centralisée.
- **Publication du projet source** : Vercel peut construire le site et découvrir les fonctions Node.js dans `api/`. C’est le mode requis pour la publication des fiches par l’administration et l’IA en ligne.

La navigation de l’application utilise `HashRouter`; il n’est donc pas nécessaire d’ajouter une réécriture SPA pour les routes internes. La configuration racine `vercel.json` fixe `npm run build:lowmem` et `dist`. Les fonctions sont dans `api/ai/` et s’adaptent aux mêmes origines `/api/ai/*`.

## Envoyer les changements avec GitHub Desktop

Le dossier de travail livré ici n’inclut pas les métadonnées `.git`. Pour conserver l’historique du dépôt MSP-67, faites d’abord un clone depuis GitHub Desktop, puis copiez les fichiers source mis à jour dans ce clone.

1. Ouvrez GitHub Desktop et connectez-vous à votre compte GitHub.
2. Choisissez **File → Clone repository → URL**, collez `https://github.com/moooussou-droid/MSP-67`, choisissez un dossier local, puis cliquez **Clone**. Si vous n’avez pas les droits d’écriture sur ce dépôt, créez d’abord un fork privé/public autorisé et clonez votre fork.
3. Copiez les fichiers et dossiers source du projet mis à jour dans le dossier cloné, en conservant leur structure et en remplaçant les anciens fichiers. Ne copiez pas `.git/`, `node_modules/`, `dist/`, `deploy/`, `.vercel/` ni les secrets `.env`; le fichier `.env.example` peut être conservé.
4. Dans GitHub Desktop, vérifiez l’onglet **Changes** et assurez-vous qu’aucune clé, aucun code d’accès et aucun fichier `.env` n’est inclus. Saisissez un résumé, par exemple « Ajout bibliothèque cloud des ressources orales », puis cliquez **Commit to main** (ou la branche affichée).
5. Cliquez **Push origin** pour envoyer la branche sur GitHub. Ensuite, importez ce dépôt dans Vercel ou attendez son redéploiement automatique s’il est déjà relié.

## Publier le projet source (IA en ligne)

1. Importez le dépôt source privé dans [Vercel](https://vercel.com/new) ou déployez depuis la racine du projet avec la CLI Vercel. Ne choisissez pas le dossier généré `deploy/` comme projet.
2. Vérifiez les paramètres : **Build Command** `npm run build:lowmem`, **Output Directory** `dist`, **Framework** `Other`.
3. Appliquez dans le SQL Editor Supabase `supabase/migrations/20261104_ai_gateway.sql`, `supabase/migrations/20261106_prep_fiches_catalog.sql` (fiches publiées) et `supabase/migrations/20261107_oral_resources_catalog.sql` (poésies, chants, contes et comptines publiés). Les catalogues sont publics en lecture seule; les publications passent par les fonctions Vercel.
4. Dans **Vercel → Settings → Environment Variables**, définissez les variables serveur décrites dans `.env.example` et `AI_GATEWAY_SETUP.md`. Configurez uniquement les fournisseurs et modèles autorisés. Les clés ne doivent jamais porter un préfixe `VITE_` ou `NEXT_PUBLIC_`.
5. Créez `MSP_AI_SESSION_SECRET` avec au moins 32 octets aléatoires. Dans **Settings → API Keys** de Supabase, utilisez la Secret key `sb_secret_...` sous `SUPABASE_SECRET_KEY` (ou la clé legacy `service_role` sous `SUPABASE_SERVICE_ROLE_KEY`). Gardez-la et toutes les clés fournisseur dans les secrets du serveur seulement.
6. Redéployez, puis créez les codes IA distincts avec `npm run ai:access`. Les anciens codes à 6 chiffres servent toujours hors ligne, pas à l’authentification IA.
7. Émettez un code IA `principal` et, si nécessaire, des codes `team` pour les administrateurs habilités (par exemple `npm run ai:access -- issue 'Nom du principal' principal 365 30`). Transmettez chaque code uniquement à son destinataire.
8. Dans l’écran d’administration des fiches, ouvrez une session `principal` puis synchronisez le catalogue. Les ajouts, retraits et suppressions de fiches publiées déclenchent ensuite la mise à jour cloud; les brouillons sont exclus. Les pages dépassant 6 MiB utilisent TUS reprenable, avec un maximum de 45 MB par page et 200 MB par publication.
9. Dans « Poésies, chants, comptines et contes », le principal ou le responsable des ressources ouvre la publication avec un code IA `principal` ou `team`, puis choisit un MP3, MP4, TXT, DOC/DOCX ou PDF (45 Mo maximum). Les utilisateurs lisent en ligne ou téléchargent les fichiers pour le hors-ligne.
10. Testez d’abord les API et les deux publications avec des documents sans données personnelles d’élèves. Confirmez qu’une révocation bloque l’accès et configurez les plafonds/alertes de dépenses chez le fournisseur.

Consultez **`AI_GATEWAY_SETUP.md`** pour les noms d’environnement, les commandes, le rôle Supabase et les vérifications. Aucun secret, code IA ni fournisseur réel n’est fourni dans le dépôt; l’application en ligne n’est pas activée tant que le propriétaire n’a pas terminé cette configuration.

## Publier une version statique hors ligne

Pour Netlify Drop ou une publication statique Vercel :

```sh
npm install
npm run build:lowmem
```

Publiez le contenu du dossier `deploy/`. Le moteur local et les exports restent disponibles. Si les migrations Supabase sont appliquées, le site statique peut lire les catalogues déjà publiés de fiches et de ressources orales; les administrateurs ne peuvent toutefois pas publier depuis le site statique, car les fonctions serveur Vercel sont absentes.

## Vérifications

- `npm run deploy:check` vérifie les artefacts statiques et la présence des sources de fonctions IA.
- `npm run test:ai-gateway` vérifie le catalogue, le consentement, les origines et les chemins de session sans appeler de fournisseur payant.
- `npm run test:prep-fiche-cloud` vérifie la session `principal`, les URL d’envoi signées et la préservation des fiches/brouillons locaux.
- `node --test tests/oralResourcesCloud.test.mjs tests/oralResourcesClient.test.mjs` vérifie les rôles admin, formats, envoi signé, fusion concurrente et cache hors connexion des ressources orales.
- Après la configuration, testez les API sur le déploiement Vercel. La prévisualisation statique locale ne simule pas les fonctions Vercel.
- Si le site conserve une ancienne version, désinscrivez le service worker dans les outils développeur puis rechargez la page.
