# SPEC — « Correction intelligente de copies » pour MSP
## Photographier le corrigé + les copies → notes prêtes à valider

## 1. Le parcours enseignant (4 étapes)

1. **Corrigé** : l'enseignant photographie (ou importe) le corrigé de l'épreuve — ou le saisit.
   OCR local → questions, réponses attendues et barème extraits automatiquement → **écran de
   vérification** (édition libre : texte, points). *Le corrigé doit être exact avant de corriger.*
2. **Copies** : photographie en série (caméra ou galerie) ou import multi-fichiers.
   Attribution rapide à chaque élève de la classe (liste existante, issue de l'import PDF).
3. **Correction automatique** : chaque copie est lue (OCR), alignée question par question,
   comparée au corrigé → verdicts 🟢 juste / 🔴 faux / 🟡 à vérifier, points calculés.
4. **Validation & export** : table élève × question colorée ; un appui sur une cellule ⚠
   affiche la **zone exacte de la copie** (image + rectangle OCR) pour trancher en 2 secondes.
   Export : module Notes (devoirs), Excel, bulletins.

## 2. Architecture — deux niveaux complémentaires

### Niveau 1 — LOCAL (par défaut, gratuit, confidentiel, hors ligne)
- **OCR tesseract local** déjà embarqué dans MSP (`chunk-6ZFDKKMX.js` + `ocr/` — réparé
  par le patch extraction v2 : interop + échelle 216 dpi + mots à faible confiance).
- **Moteur textuel** `corrige-engine.js` (ce dépôt) :
  - segmentation en questions (motifs « Exercice N », « 1. », « Q3) », deux documents) ;
  - **QCM** : comparaison exacte des lettres → correction automatique sûre ;
  - **numérique** : comparaison normalisée (espaces milliers, virgules) ;
  - **texte rédigé** : similarité (Levenshtein + recouvrement de mots) → score 0-1,
    verdict ok ≥ 0,78, ko < 0,35, sinon « à vérifier » ;
  - barème : points par question ou par exercice (répartis), total auto.
- Confidentialité totale : **les copies ne quittent jamais l'appareil** (argument fort pour
  les données scolaires des mineurs).

### Niveau 2 — IA EN LIGNE (optionnel, avec consentement)
- Réutilise la **passerelle existante** `/api/ai/*` (multi-fournisseurs, modèles vision,
  confirmation avant chaque envoi externe — le mécanisme de consentement existe déjà
  dans l'assistant IA en ligne).
- Usage : envoyer corrigé + réponse OCR (ou photo) d'une question **rédigée** pour une
  évaluation sémantique fine (partialité, fautes vs fond) → remplace le « à vérifier »
  par une proposition argumentée. L'enseignant garde la décision finale.
- Coûts maîtrisés : uniquement les questions ⚠, jamais tout le paquet.

## 3. Ce qui est déjà dans MSP et sert directement

| Brique existante | Rôle dans la correction |
|---|---|
| OCR tesseract local + `ocr/` (fra) | lecture corrigé & copies |
| Liste d'élèves + import PDF→Excel | choix des élèves, affectation des copies |
| Module Notes / devoirs | destination des notes validées |
| Passerelle `/api/ai/*` + consentements | niveau 2 (IA vision) |
| ExcelGenerator | export des résultats |

## 4. Performance (« très performante »)

- 1 seul worker OCR pour tout le lot (réutilisé — déjà le cas dans extraction v2) ;
- prétraitement : redimensionnement ~1600 px de large, niveaux de gris, contraste auto ;
- file d'attente séquentielle avec progression par copie, annulable ;
- résultats partiels : les copies déjà traitées restent consultables ;
- cible mesurée au banc : **~5-9 s/copie** sur ordinateur, 15-25 s sur téléphone selon
  appareil ; QCM corrigé à ~100 %, réponses courtes ~85-95 %, rédigées → verdicts ⚠.
- 30 copies × 1 page ≈ 3-5 min de traitement sans action enseignant.

## 5. Limites honnêtes (à dire aux enseignants dans l'app)

- L'OCR lit **l'imprimé** très bien, le **manuscrit** correctement (pas parfaitement) :
  c'est exactement pourquoi l'écran de validation existe — la machine prépare, l'homme
  tranche. Photo nette, bien éclairée, à plat = meilleur taux automatique.
- Le corrigé doit être vérifié une fois (écran étape 1) avant de lancer le lot.

## 6. Intégration technique (canal habituel : patch du bundle)

- `corrige-engine.js` est **autonome** (aucune dépendance) → injectable dans le bundle
  compilé comme le module Personnalisation-PDF et le moteur d'extraction v2.
- Nouvel écran route `/correction-copies` (même gabarit que liste-PDF-Excel : D…Screen) :
  étapes 1-4, composants React dans le patch.
- Livraison : même workflow — patch → bundle `main-XI5CS4SF.js` → GitHub assets/ →
  Vercel rebuild → Drive + md5 + instructions.
- **Statut courant** : moteur + banc de test opérationnels (voir `test-run.py`) ;
  l'écran UI + l'injection bundle = prochaine étape après validation du moteur.
