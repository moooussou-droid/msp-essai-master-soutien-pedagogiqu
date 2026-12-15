# Déploiement — « Correction de copies par photo » (MSP)

## Ce que ce correctif ajoute

Sur l'écran **« Créer une liste Excel depuis un PDF »** (`/liste-pdf-excel`), un bouton
flottant vert **« 📷 Corriger des copies »** ouvre un assistant en 4 étapes :

1. **Corrigé** : photo (ou saisie manuelle) → lecture automatique des questions, réponses
   attendues et points → écran de vérification/édition.
2. **Copies** : photos des copies des élèves (sélection multiple, nom de l'élève lu
   automatiquement sur chaque copie, modifiable).
3. **Correction** : chaque copie est lue et comparée au corrigé **sur l'appareil**
   (OCR local tesseract) — barre de progression, annulable.
4. **Résultats** : tableau coloré élève × question (🟢 juste · 🔴 faux · 🟡 à vérifier ·
   ⬜ absent) ; un appui sur une case affiche **la zone exacte de la copie** + la réponse
   attendue pour trancher ; notes calculées ; **export CSV** pour Excel.

Banc de test : 7 documents, 6 copies aux profils variés (tout juste, fautes, tout faux,
réponses partielles, photo tordue/grise, exercice absent) → **6/6 notes conformes**,
noms lus automatiquement.

**Confidentialité** : les photos des copies ne quittent jamais l'appareil (OCR 100 % local,
aucun envoi réseau).

## Fichier à déployer

- **index-correction-copies.html** — 7 075 574 octets — md5 `0e6bc17f82e39ffb14c7873cfc7f35ed`
- C'est le fichier **index.html unique** actuellement en production, auquel seul le module
  de correction a été ajouté (testé sur copie exacte de la prod en ligne).

## ⚠️ Constat important avant de déployer

La production actuelle (vercel.app) est déjà **à jour côté moteur d'extraction PDF**
(l'import des listes d'élèves v2 avec OCR réparé — constaté en ligne ce jour) et intègre
le module Personnalisation-PDF. **Le correctif « extraction v2 » livré précédemment est
donc déjà en service — ne pas le redéployer.** Le présent fichier repart de la prod
exacte et n'ajoute que la correction de copies.

## Étapes

1. Télécharger `index-correction-copies.html` depuis le lien Drive.
2. Vérifier (au besoin) : md5 = `0e6bc17f82e39ffb14c7873cfc7f35ed`.
3. Dans le dépôt GitHub du site, remplacer **le fichier index.html qui sert l'application**
   (le « single-file » — selon votre organisation : `deploy/index.html`, et son jumeau
   `deploy/404.html` s'il existe) par ce fichier, **renommé exactement comme l'original**.
   ⚠ Ne rien modifier d'autre (ni src/, ni les autres fichiers).
4. Laisser Vercel servir la nouvelle version (redeploy si nécessaire).
5. Contrôle après mise en ligne : ouvrir **« Créer une liste Excel depuis un PDF »** →
   le bouton vert « 📷 Corriger des copies » doit apparaître en bas à droite → essayer
   avec une photo de corrigé + une copie.

## ⚠️ Si vous reconstruisez l'application depuis la source plus tard

Un rebuild depuis `src/` régénère un index.html neuf **sans ce module**. Deux options :
- redéployer simplement le fichier ci-joint après chaque build (il suffit de refaire le
  remplacement) ;
- ou intégrer le module dans la source une fois pour toutes : les fichiers prêts sont
  dans `CORRECTION-SOURCES.zip` (`corrige-engine.js` + `corrige-ui.js` — code autonome,
  plus la procédure d'assemblage et les bancs de test).

## Mode d'emploi express (à partager avec les enseignants)

> 1. Photographiez le corrigé de l'épreuve (net, à plat, bien éclairé).
> 2. Ouvrez « Liste PDF → Excel » → touchez « 📷 Corriger des copies ».
> 3. Chargez la photo du corrigé → vérifiez les questions et les points → validez.
> 4. Photographiez (ou sélectionnez) les copies des élèves.
> 5. Lancez : la correction se fait sur votre téléphone, copie par copie.
> 6. Touchez les cases jaunes « ? » pour voir la réponse exacte de l'élève et décider.
> 7. Exportez le tableau en CSV (Excel) ou recopiez les notes dans le module Notes.

Conseils pour un meilleur taux de correction automatique : photo nette, copie bien à
plat, éviter les ombres ; écriture lisible pour l'élève ; le corrigé doit être vérifié
une fois avant de lancer le lot.
