# Déploiement — Correctif import PDF → liste d'élèves (moteur d'extraction v2)

## Le problème corrigé

Écran **« Gestion des fiches » → Liste PDF → Excel** : un PDF de 76 élèves ne donnait
que 48 élèves, la 1ʳᵉ page étant entièrement sautée. En cause, 3 défauts de l'ancien
moteur + 1 bug de build :

1. **Page 1 sautée** : toute ligne précédant la première rangée d'en-têtes reconnue
   était supprimée. Si l'en-tête de la page 1 est décalé/scindé (cas fréquent : titre
   officiel en haut, colonnes sur deux niveaux), la page entière était perdue.
2. **Lignes OCR scindées** : l'OCR regroupait les mots par sommet et non par centre
   vertical → rangées coupées en deux → élèves perdus ou illisibles.
3. **Filtre de confiance OCR trop strict** : les mots des tableaux quadrillés
   (bordures fines) sortaient avec une confiance < 5 et étaient jetés, alors que le
   texte était correct.
4. **OCR cassé en production depuis l'origine** : le module tesseract du bundle
   n'expose que `default` (interop CJS/ESM du build) → l'ancien code plantait
   (LSTM_ONLY undefined) dès qu'une page image était rencontrée.

## Ce que fait le nouveau moteur

- Plus aucune ligne supprimée avant en-tête ; en-têtes scindés sur 2 lignes fusionnés.
- Groupement par page puis par centre vertical (tolérance dynamique) ; dates/lieux/
  observations ignorés ; matricules alphanumériques en tête reconnus.
- Homonymes sans matricule conservés (clé = nom + page) ; continuations de prénoms
  fusionnées avec l'élève précédent.
- OCR réparé (interop défensive), rendu à 216 dpi, mots gardés même à confiance
  faible, relance OCR automatique d'une page « texte fantôme » qui ne donne aucun
  élève (scans avec couche texte illisible).
- Une page illisible n'annule plus l'import : message clair par page ; PDF protégé →
  message explicite ; limite 150 pages ; avertissements lisibles dans l'aperçu.
- ≈ 30 % plus rapide sur les PDF texte.

## Résultats du banc de test (A/B ancien vs nouveau)

| PDF de test | Ancien moteur | Nouveau moteur |
|---|---|---|
| 76 élèves, texte, en-tête p.1 scindé (le cas signalé) | 31 élèves, 6/76 reconnus | **76/76 en 179 ms** |
| 76 élèves 100 % scanné (image) | erreur OCR (plantage) | **61/76 reconnus via OCR** |
| Mixte (1 page scannée + 1 page texte) | erreur OCR (plantage) | **62/76 reconnus** |
| Homonymes sans en-tête | erreur OCR | 7 élèves, doublons conservés |

(L'OCR reste une lecture automatique : l'orthographe se vérifie dans l'aperçu
corrigeable avant export, c'est le principe de l'écran.)

## Fichier à déployer

- **main-XI5CS4SF.js** — 4 736 277 octets — md5 `802134fe26f93e1001aba6ef3984bddc`
- Ce bundle **cumule** le module Personnalisation-PDF (non déployé à ce jour) et le
  nouveau moteur d'extraction : déployer ce seul fichier active les deux.

## Étapes (canal habituel : GitHub assets/ → Vercel)

1. Télécharger `main-XI5CS4SF.js` depuis le lien Drive ci-joint.
2. Vérifier l'empreinte (au besoin) :
   `md5sum main-XI5CS4SF.js` → `802134fe26f93e1001aba6ef3984bddc`
3. Dans le dépôt GitHub du site, remplacer le fichier `assets/main-XI5CS4SF.js`
   par cette version (même nom, même emplacement — l'URL du chunk reste inchangée,
   l'entrée `index.html` pointe déjà dessus).
   ⚠ Ne rien modifier d'autre : pas de src/, pas d'index.html, pas de 404.html.
4. Laisser Vercel reconstruire (ou Redeploy depuis le tableau de bord).
5. Contrôle après mise en ligne, dans « Gestion des fiches → Liste PDF → Excel » :
   - importer le PDF de 76 élèves signalé → les 76 doivent apparaître ;
   - si possible, importer aussi un PDF scanné → l'OCR tourne désormais (message
     « L'OCR est une lecture automatique… ») et non plus une erreur.

Si le moindre PDF particulier pose problème, me renvoyer ce PDF : le banc de test
est en place pour reproduire le cas avant tout nouveau correctif.
