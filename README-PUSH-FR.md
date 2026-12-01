Correctif — diagnostic de configuration serveur

Ce ZIP contient les quatre fichiers modifiés pour ajouter à Administration > Données un diagnostic serveur en lecture seule. Les valeurs des secrets ne sont pas affichées ni enregistrées.

Intégration au dépôt GitHub relié à Vercel
1. Téléchargez puis extrayez le ZIP à la racine du dépôt source (le dossier contenant package.json).
2. Autorisez le remplacement des fichiers existants et l’ajout de api/admin/config-status.js.
3. Depuis cette racine, vérifiez avec :
   npx tsc --noEmit
   node --test tests/*.test.mjs
   npm run build:lowmem
4. Ajoutez les quatre fichiers au commit et poussez-le sur la branche main. Vercel pourra alors construire et publier la nouvelle version.

Important : ne téléversez pas le ZIP comme un fichier isolé dans le dépôt; il faut d’abord l’extraire pour conserver les chemins. Ce correctif ne contient ni .env ni aucune clé ou valeur de secret et ne modifie aucune variable de production.
