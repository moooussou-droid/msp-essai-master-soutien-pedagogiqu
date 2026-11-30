# Codes d’accès MSP1 : configuration sécurisée

Les codes clients sont maintenant des jetons `MSP1` signés Ed25519. La clé privée reste sur le serveur; l’application n’embarque que la clé publique, ce qui lui permet de vérifier le nom, la formule et l’échéance hors connexion.

## À préparer avant un déploiement

1. **Générer une paire de clés une seule fois**, sur un poste de confiance :

   ```sh
   node scripts/generate-license-keypair.mjs
   ```

   Conserver la clé privée dans un gestionnaire sûr. Ne pas la committer, l’envoyer dans le chat, l’ajouter à un fichier `VITE_*`, ni la partager avec les enseignants. La clé publique n’est pas secrète. Garder cette paire stable : changer de clé sans mécanisme de rotation rendrait les codes déjà émis impossibles à vérifier dans les versions suivantes.

2. **Configurer les variables Vercel** pour l’environnement de déploiement concerné :

   - `MSP_ADMIN_PASSWORD` : nouveau mot de passe principal aléatoire d’au moins 16 caractères. L’ancien mot de passe présent dans les versions client doit être considéré comme compromis et remplacé.
   - `MSP_ADMIN_SESSION_SECRET` : secret aléatoire distinct d’au moins 32 octets. Exemple de génération : `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
   - `MSP_LICENSE_PRIVATE_KEY` : clé privée Ed25519 PEM, serveur uniquement.
   - `MSP_LICENSE_PUBLIC_KEY` : clé publique SPKI DER encodée en base64.
   - `VITE_MSP_LICENSE_PUBLIC_KEY` : la même clé publique SPKI DER en base64; elle sera intégrée au build client.
   - `SUPABASE_URL` et `SUPABASE_SECRET_KEY` (ou l’ancienne `SUPABASE_SERVICE_ROLE_KEY`) : accès serveur privé au registre. Ne jamais mettre une clé Supabase secrète dans une variable `VITE_*`.

   Le service de licences est implémenté comme fonctions Vercel (`/api/admin/session`, `/api/admin/licenses`, `/api/licenses/verify`). Un hébergement statique sans fonctions serveur ne peut pas ouvrir l’administration ni émettre des codes; les codes MSP1 déjà obtenus restent vérifiables hors connexion.

3. **Protéger le registre Supabase** : exécuter `supabase/migrations/20261011_secure_license_access.sql` dans le SQL Editor du projet avant le déploiement. La migration retire les accès et policies `anon`/`authenticated` sur `licenses`, supprime l’ancienne vue publique, et conserve les accès serveur nécessaires. Elle ne supprime pas les lignes de codes. Elle ne nécessite pas de passer au forfait Pro; le quota gratuit de la base reste applicable.

4. Faire un build puis vérifier sur l’URL de préproduction : connexion principale, émission d’un code, activation en ligne, activation d’un autre appareil hors connexion et révocation en ligne. **Aucun déploiement n’a été exécuté dans le cadre de l’audit.**

## Migration des codes existants

- Un abonnement déjà enregistré dans `msp_activation` reste conservé et continue de fonctionner jusqu’à son échéance; aucune donnée locale n’est effacée.
- Les codes clients non encore activés de l’ancien format (6 chiffres/Luhn ou HMAC hexadécimal) ne sont plus acceptés lors d’une nouvelle activation : ils n’offrent pas de vérification hors ligne fiable. Les réémettre sous forme MSP1 est nécessaire. Il n’existe pas de migration automatique sûre pour les codes 6 chiffres générés uniquement dans le navigateur.
- Les anciennes lignes Supabase restent visibles comme « ancien format » dans l’administration pour aider à les repérer. La migration SQL ne les convertit pas et ne les efface pas.

## Fonctionnement et limites de révocation

- Le code MSP1 est lié au nom normalisé et à la formule signés. Son authentification et son échéance de saisie se vérifient localement; l’application n’a pas besoin d’Internet pour cette signature.
- Après activation, le chrono d’un an de l’abonnement commence sur l’appareil, comme auparavant. Le code signé lui-même doit être saisi avant sa date limite.
- Si le service de registre est joignable au moment de l’activation, une révocation ou une absence du registre est refusée. Si le réseau/service est inaccessible, la vérification de signature continue hors ligne. Une révocation ne peut donc pas atteindre instantanément un appareil hors connexion ni révoquer à distance une activation locale déjà effectuée.
- Le service limite la génération à cinq codes par requête et protège la connexion principale par un cookie `HttpOnly`, `SameSite=Strict`, une signature HMAC côté serveur et une limitation de tentatives en mémoire. Cette dernière est une défense complémentaire, pas un quota global distribué.
