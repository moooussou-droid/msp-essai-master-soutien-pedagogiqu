/* ═══════════════════════════════════════════════════════════════════════
   MSP — MOTEUR DE CORRECTION DE COPIES v1
   Entrée : texte OCR du corrigé + texte OCR de chaque copie
   Sortie : correction question par question (verdicts + points)
   Autonome : aucune dépendance. L'OCR est fourni par l'appelant.
   Verdicts : ok (juste) · ko (faux) · check (à vérifier) · vide (absente)
   ═══════════════════════════════════════════════════════════════════════ */
(function (global) {
"use strict";

/* ── normalisation ── */
function norm(s) {
  s = String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return s.replace(/[\u2019']/g, "'").replace(/[\u00ab\u00bb\u201c\u201d"]/g, " ")
          .replace(/\s+/g, " ").trim();
}
function digits(s) { return String(s == null ? "" : s).replace(/[\s\u00a0.,]/g, ""); }
function tokens(s) { return norm(s).split(/[^a-z0-9']+/).filter(Boolean); }

/* ── similarité texte ── */
function seqRatio(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a.length && !b.length) return 1;
  if (!a.length || !b.length) return 0;
  var m = a.length, n = b.length, prev = new Array(n + 1), cur = new Array(n + 1), i, j, t;
  for (j = 0; j <= n; j++) prev[j] = j;
  for (i = 1; i <= m; i++) {
    cur[0] = i;
    for (j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    t = prev; prev = cur; cur = t;
  }
  return 1 - prev[n] / Math.max(m, n);
}
function jaccard(a, b) {
  var A = tokens(a), B = tokens(b), sA = new Set(A), sB = new Set(B), inter = 0;
  sA.forEach(function (t) { if (sB.has(t)) inter++; });
  var uni = sA.size + sB.size - inter;
  return uni ? inter / uni : 1;
}
function similarity(a, b) { return 0.6 * seqRatio(norm(a), norm(b)) + 0.4 * jaccard(a, b); }
function verdictOf(s) { return s >= 0.78 ? "ok" : (s < 0.35 ? "ko" : "check"); }

/* ── barème ── */
function parsePts(s) {
  var m = String(s || "").match(/(\d+(?:[.,]\d+)?)\s*(?:pts?|points?)\b/i);
  if (m) return parseFloat(m[1].replace(",", "."));
  m = String(s || "").match(/\/\s*(\d+(?:[.,]\d+)?)\s*$/);
  if (m) return parseFloat(m[1].replace(",", "."));
  return null;
}
function stripPts(s) {
  return String(s || "")
    .replace(/\((?:[^()]*?)?\d+(?:[.,]\d+)?\s*(?:pts?|points?)\)?/gi, " ")
    .replace(/\/\s*\d+(?:[.,]\d+)?\s*$/i, " ").replace(/\s+/g, " ").trim();
}

/* ── analyse du corrigé ── */
var RE_EXO = /^ex(?:ercice)?\.?\s*(\d{1,2})\b\s*[:.\-–—]?\s*(.*)$/i;
var RE_Q = /^(?:q(?:uestion)?\s*)?(\d{1,2})\s*[).:\-–—]\s*(.*)$/;

function parseCorrige(text) {
  var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); })
               .filter(Boolean);
  var out = [], cur = null, exo = null, exoPts = null, exoQs = [];
  function closeQ() { if (cur) { out.push(cur); exoQs.push(cur); } cur = null; }
  function spreadPts() {
    if (exoPts != null && exoQs.length) {
      exoQs.forEach(function (q) { if (q.pts == null) q.pts = exoPts / exoQs.length; });
    }
  }
  lines.forEach(function (line) {
    var m;
    if ((m = line.match(RE_EXO))) {
      closeQ(); spreadPts();
      exo = { n: +m[1], title: m[2] || "" };
      exoPts = parsePts(m[2]); exoQs = [];
      return;
    }
    if ((m = line.match(RE_Q))) {
      closeQ();
      cur = { num: m[1], expected: [], pts: parsePts(m[2]), exo: exo ? exo.n : null };
      var rest = stripPts(m[2]);
      if (rest) cur.expected.push(rest);
      return;
    }
    if (cur) {
      if (cur.pts == null) cur.pts = parsePts(line);
      var r2 = stripPts(line);
      if (r2) cur.expected.push(r2);
    }
  });
  closeQ(); spreadPts();
  out.forEach(function (q) {
    q.expected = q.expected.join(" ").replace(/\s+/g, " ").trim();
    if (q.pts == null) q.pts = 1;
  });
  return out;
}

/* ── segmentation d'une copie ── */
var RE_META = /^(nom|prenom|classe|eleve|matricule|date)\b\s*[:.\-]\s*(.+)$/i;

function segmentCopy(text) {
  var lines = String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); })
               .filter(Boolean);
  var meta = {}, answers = {}, order = [], cur = null, m;
  lines.forEach(function (line) {
    if ((m = line.match(RE_META))) { meta[m[1].toLowerCase()] = m[2].trim(); return; }
    if (RE_EXO.test(line)) { cur = null; return; }
    if ((m = line.match(RE_Q))) {
      cur = m[1];
      if (!answers[cur]) { answers[cur] = []; order.push(cur); }
      if (m[2]) answers[cur].push(m[2]);
      return;
    }
    if (cur) answers[cur].push(line);
  });
  var res = { meta: meta, answers: {}, order: order };
  order.forEach(function (n) { res.answers[n] = answers[n].join(" ").replace(/\s+/g, " ").trim(); });
  return res;
}

/* ── comparaison réponse attendue / réponse élève ── */
function lettersOf(s) { var m = norm(s).match(/\b[a-e]\b/g); return m || []; }
function numbersOf(s) {
  /* colle les séparateurs de milliers : « 1 250 » → 1250 */
  var t = norm(s).replace(/(\d)[\s\u00a0]+(?=\d{3}\b)/g, "$1");
  var m = t.match(/-?\d+(?:[.,]\d+)?/g) || [];
  return m.map(function (x) { return parseFloat(x.replace(",", ".")); });
}
function classify(expected) {
  var t = tokens(expected);
  if (!t.length) return "text";
  if (t.length <= 4 && t.every(function (x) { return /^[a-e]$/.test(x); })) return "qcm";
  if (t.every(function (x) { return /^-?\d+([.,]\d+)?$/.test(x); })) return "num";
  return "text";
}
function compareAnswer(q, actual) {
  var expected = q.expected || "";
  var act = String(actual == null ? "" : actual).trim();
  if (!act) return { type: classify(expected), score: 0, verdict: "vide" };
  var type = classify(expected), E, A, hit, s, okN;
  if (type === "qcm") {
    E = new Set(lettersOf(expected)); A = new Set(lettersOf(act));
    hit = 0; E.forEach(function (l) { if (A.has(l)) hit++; });
    var extra = 0; A.forEach(function (l) { if (!E.has(l)) extra++; });
    return { type: type, score: E.size ? hit / E.size : 0,
             verdict: (hit === E.size && !extra) ? "ok" : (hit === 0 ? "ko" : "check") };
  }
  if (type === "num") {
    E = numbersOf(expected); A = numbersOf(act);
    if (!E.length) { s = similarity(expected, act); return { type: "text", score: s, verdict: verdictOf(s) }; }
    okN = E.length === A.length && E.every(function (v, i) { return A[i] === v; });
    return { type: type, score: okN ? 1 : 0, verdict: okN ? "ok" : "ko" };
  }
  s = similarity(expected, act);
  return { type: type, score: Math.round(s * 100) / 100, verdict: verdictOf(s) };
}

/* ── note d'une copie ── */
function gradeCopy(questions, seg) {
  var perQ = questions.map(function (q) {
    var actual = seg && seg.answers ? (seg.answers[q.num] || null) : null;
    var c = compareAnswer(q, actual);
    var earned = c.verdict === "ok" ? q.pts : (c.verdict === "ko" || c.verdict === "vide") ? 0 : null;
    return { num: q.num, expected: q.expected, actual: actual || "", type: c.type,
             score: c.score, verdict: c.verdict, pts: q.pts, earned: earned };
  });
  var possible = questions.reduce(function (s, q) { return s + (q.pts || 0); }, 0);
  var earned = perQ.reduce(function (s, r) { return s + (r.earned || 0); }, 0);
  return {
    name: (seg && seg.meta && (seg.meta.nom || seg.meta.eleve)) || "",
    meta: (seg && seg.meta) || {}, perQ: perQ,
    earned: Math.round(earned * 100) / 100, possible: possible,
    pending: perQ.filter(function (r) { return r.earned === null; }).length
  };
}

global.MSPCorrige = {
  norm: norm, digits: digits, tokens: tokens,
  seqRatio: seqRatio, jaccard: jaccard, similarity: similarity, verdictOf: verdictOf,
  parseCorrige: parseCorrige, segmentCopy: segmentCopy,
  compareAnswer: compareAnswer, classify: classify, gradeCopy: gradeCopy
};
})(typeof window !== "undefined" ? window : globalThis);
