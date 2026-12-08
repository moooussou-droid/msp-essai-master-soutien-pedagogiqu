# v95 — Les demandes de déverrouillage arrivent enfin au tableau de bord

## Le problème constaté

Un utilisateur a payé le téléchargement d'un bulletin. Sa demande n'est jamais
apparue dans l'administration.

**Cause exacte.** `recordPaymentRequest()` écrivait la demande dans le
`localStorage` **de l'appareil de l'utilisateur**. Le panneau Paiements de
l'administrateur lisait `loadPaymentRequests()`, c'est-à-dire le `localStorage`
**de son propre appareil**. Les deux ne communiquaient pas : la demande restait
sur le téléphone du payeur, invisible pour le principal. Le message affiché
(« Le Super Administrateur la voit dans son tableau de bord ») était donc faux.

## Ce qui change en v95

### 1. Les demandes passent par le serveur

- Nouvelle table Supabase `msp_payment_requests` (RLS activée, **aucune policy** :
  seuls les appels serveur avec la clé secrète y accèdent).
- Nouvelle route `api/payments/requests.js` :

| Méthode | Accès | Rôle |
|---|---|---|
| `POST` | public, même origine | l'utilisateur dépose sa demande |
| `GET` | session administrateur (cookie signé) | lister les demandes |
| `PATCH` | session administrateur | marquer payée / traitée |

  Limite de 30 dépôts par heure et par adresse IP ; champs bornés et validés
  (type de contenu, identifiant d'appareil `MSP-XXXXX-XXXXX`) ; une nouvelle
  demande pour le même contenu rafraîchit la précédente au lieu de créer un doublon.

### 2. « Notifications de demande » dans l'administration

Nouvelle section en tête de l'onglet **Paiements** :

- compteur rouge « N nouvelle(s) » ;
- liste des demandes non lues : titre, type, prix, identifiant de l'appareil,
  nom du payeur, ancienneté (« il y a 3 min ») ;
- code de déverrouillage calculé immédiatement, avec copie ;
- boutons **Envoyer le code** (WhatsApp) et **Déverrouiller** ;
- « Tout marquer comme lu » ;
- rafraîchissement automatique toutes les 30 s, au retour sur l'onglet et à la
  remise au premier plan de l'application.

L'onglet **Paiements** porte en plus une pastille rouge avec le nombre de
demandes non consultées (vérifié toutes les 60 s).

### 3. Côté utilisateur : message honnête

Le bouton s'appelle désormais **« J'ai déjà payé »** et un champ facultatif
« Votre nom » aide l'administrateur à identifier le paiement. Après le clic :

- succès : « Demande envoyée au Super Administrateur. Elle apparaît dans ses
  notifications de demande… » ;
- échec (hors connexion, service absent) : la demande est **mise en file locale**,
  renvoyée automatiquement plus tard, et l'utilisateur est invité à passer aussi
  par WhatsApp.

## Vérifications exécutées

`node tests/paymentRequests.test.mjs` — dépôt (201), doublon (200, une seule
ligne), appareil invalide (400 `DEVICE_INVALID`), lecture sans session (401),
lecture avec session (200), changement de statut (200).

`node scripts/smoke-paiements-v95.mjs` — 15/15 :
dépôt HTTP 201 · section « Notifications de demande » · compteur « 1 nouvelle »
· titre, identifiant et nom affichés · code `17KL-N26K` · pastille sur l'onglet
· statut `traite` côté serveur · compteur effacé après lecture · bouton
« J'ai déjà payé » · confirmation affichée · demande reçue par le serveur ·
nom du payeur transmis · aucune erreur JavaScript.

## Déploiement

1. La table Supabase est déjà créée sur le projet `master-soutien-pedagogique`
   (migration `create_msp_payment_requests`).
2. Publier le code : `MSP-v95-correctif-demandes.patch` (ou le ZIP pour un
   hébergement statique).
3. Les variables d'environnement existantes suffisent
   (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `MSP_ADMIN_SESSION_SECRET`,
   `MSP_ADMIN_PASSWORD`).

> Sur un hébergement **statique** (sans `/api`), les demandes restent locales et
> l'interface l'indique clairement : la synchronisation entre appareils exige le
> déploiement avec fonctions serveur (Vercel).
