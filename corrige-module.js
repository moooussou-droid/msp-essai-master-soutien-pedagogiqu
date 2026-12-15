/* MSP — Module Correction de copies : câblage OCR + moteur + interface */
import * as __MSP_TESS_NS__ from "./assets/chunk-6ZFDKKMX.js";
window.__MSP_TESS__ = __MSP_TESS_NS__;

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

/* ═══════════════════════════════════════════════════════════════════════
   MASTER SOUTIEN PÉDAGOGIQUE — Correction de copies par photo
   Module additionnel : corrigé photographié + copies photographiées
   → correction automatique (OCR local tesseract) → validation → export.
   Autonome (DOM pur). S'active sur l'écran /liste-pdf-excel via un bouton
   flottant. Les copies ne quittent jamais l'appareil.
   ═══════════════════════════════════════════════════════════════════════ */
;(function () {
"use strict";
if (window.__MSP_CORRIGE__) { return; }
window.__MSP_CORRIGE__ = true;

var EN = window.MSPCorrige;
var ST = {
  step: 1, questions: [], copies: [], busy: false, cancel: false,
  worker: null, lastResults: null
};
var CSS_A = "#006b4f", CSS_A2 = "#0d946a";

/* ─────────── utilitaires DOM ─────────── */
function E(tag, cls, html) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function fmt(n) { return (Math.round((n || 0) * 100) / 100).toString().replace(".", ","); }

/* ─────────── styles ─────────── */
var CSS_TXT = [
  ".mspcr-fab{position:fixed;right:18px;bottom:18px;z-index:60;display:none;align-items:center;gap:8px;",
  "background:" + CSS_A + ";color:#fff;border:none;border-radius:28px;padding:13px 20px;font-size:15px;",
  "font-weight:600;box-shadow:0 6px 20px rgba(0,60,40,.35);cursor:pointer;font-family:inherit;}",
  ".mspcr-fab:hover{background:" + CSS_A2 + "}",
  ".mspcr-ov{position:fixed;inset:0;z-index:70;background:rgba(8,20,16,.55);display:flex;align-items:flex-end;justify-content:center;}",
  ".mspcr-win{background:#f8faf9;width:100%;max-width:1100px;max-height:96vh;display:flex;flex-direction:column;",
  "border-radius:16px 16px 0 0;box-shadow:0 -8px 40px rgba(0,0,0,.4);font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#15201b;}",
  "@media(min-width:800px){.mspcr-ov{align-items:center}.mspcr-win{border-radius:16px;max-height:92vh}}",
  ".mspcr-hd{display:flex;align-items:center;gap:12px;padding:14px 18px;background:" + CSS_A + ";color:#fff;flex-wrap:wrap;}",
  ".mspcr-hd h2{font-size:17px;margin:0;font-weight:700;flex:1;min-width:200px;}",
  ".mspcr-steps{display:flex;gap:6px;flex-wrap:wrap}",
  ".mspcr-step{font-size:11.5px;padding:4px 10px;border-radius:12px;background:rgba(255,255,255,.18);opacity:.6}",
  ".mspcr-step.on{background:#fff;color:" + CSS_A + ";font-weight:700;opacity:1}",
  ".mspcr-x{background:rgba(255,255,255,.15);border:none;color:#fff;font-size:18px;width:34px;height:34px;border-radius:50%;cursor:pointer}",
  ".mspcr-bd{overflow-y:auto;padding:18px;flex:1}",
  ".mspcr-ft{display:flex;gap:10px;padding:12px 18px;border-top:1px solid #dbe5e0;flex-wrap:wrap;background:#fff}",
  ".mspcr-btn{border:none;border-radius:10px;padding:11px 18px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit}",
  ".mspcr-bp{background:" + CSS_A + ";color:#fff}.mspcr-bp:hover{background:" + CSS_A2 + "}",
  ".mspcr-bs{background:#e7efeb;color:" + CSS_A + "}",
  ".mspcr-bd2{background:#f1f5f3;border:1px dashed #b8c9c2;border-radius:10px;padding:22px;text-align:center;font-size:14px;color:#40514a}",
  ".mspcr-finput{display:none}",
  ".mspcr-zone{border:2px dashed #9db8ae;border-radius:12px;padding:26px;text-align:center;background:#eef4f1;cursor:pointer}",
  ".mspcr-zone:hover{background:#e4efe9}",
  ".mspcr-zone b{color:" + CSS_A + "}",
  ".mspcr-tbl{width:100%;border-collapse:collapse;font-size:13px;background:#fff;border-radius:10px;overflow:hidden}",
  ".mspcr-tbl th{background:#e3ebe7;text-align:left;padding:8px 10px;font-size:12px;border-bottom:2px solid #c4d4cd}",
  ".mspcr-tbl td{padding:8px 10px;border-bottom:1px solid #e7eeea;vertical-align:middle}",
  ".mspcr-tbl input[type=text]{width:100%;padding:5px 8px;border:1px solid #c4d4cd;border-radius:6px;font-size:13px;font-family:inherit}",
  ".mspcr-tbl input[type=number]{width:64px;padding:5px 6px;border:1px solid #c4d4cd;border-radius:6px;font-size:13px}",
  ".mspcr-cv{display:inline-block;width:34px;text-align:center;font-weight:700;padding:4px 0;border-radius:7px;cursor:pointer;font-size:12.5px}",
  ".mspcr-ok{background:#d7f2dd;color:#14532d}.mspcr-ko{background:#fde0dd;color:#7f1d1d}",
  ".mspcr-ch{background:#fdeebd;color:#78350f}.mspcr-vd{background:#e5e7eb;color:#6b7280}",
  ".mspcr-note{font-weight:800;font-size:14px}",
  ".mspcr-bar{height:10px;background:#dce8e3;border-radius:6px;overflow:hidden;margin:10px 0}",
  ".mspcr-bar div{height:100%;background:" + CSS_A2 + ";transition:width .3s}",
  ".mspcr-card{display:flex;gap:10px;align-items:center;background:#fff;border:1px solid #d8e4df;border-radius:10px;padding:10px;margin:8px 0}",
  ".mspcr-card img{width:56px;height:74px;object-fit:cover;border-radius:6px;border:1px solid #c4d4cd}",
  ".mspcr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px}",
  ".mspcr-det{position:fixed;inset:0;z-index:80;background:rgba(8,20,16,.6);display:flex;align-items:center;justify-content:center;padding:16px}",
  ".mspcr-dwin{background:#fff;border-radius:14px;max-width:640px;width:100%;max-height:92vh;overflow-y:auto;padding:18px}",
  ".mspcr-crop{width:100%;border:1px solid #d8e4df;border-radius:8px;background:#fff}",
  ".mspcr-tag{display:inline-block;font-size:11px;padding:2px 8px;border-radius:8px;margin-right:6px}",
  ".mspcr-warn{background:#fdeebd;border:1px solid #ecd9a0;color:#6b4b00;border-radius:10px;padding:10px 14px;font-size:13px;margin:10px 0}",
  ".mspcr-mini{font-size:12px;color:#5c6b64}"
].join("");
var styleEl = document.createElement("style");
styleEl.textContent = CSS_TXT;
document.head.appendChild(styleEl);

/* ─────────── OCR (tesseract local, via window.__MSP_TESS__) ─────────── */
function tessMod() {
  var m = window.__MSP_TESS__;
  if (!m) throw new Error("Le moteur OCR local n'est pas disponible dans cette version.");
  var cw = m.createWorker || (m.default && m.default.createWorker);
  var oem = m.OEM || (m.default && m.default.OEM) || { LSTM_ONLY: 1 };
  if (typeof cw !== "function") throw new Error("Le moteur OCR local n'est pas disponible dans cette version.");
  return { createWorker: cw, oem: oem };
}
async function ensureWorker() {
  if (ST.worker) return ST.worker;
  var t = tessMod();
  var A = new URL("./", window.location.href).href;
  ST.worker = await t.createWorker("fra", t.oem.LSTM_ONLY, {
    workerPath: new URL("ocr/worker.min.js", A).href,
    corePath: new URL("ocr/tesseract-core-lstm.wasm.js", A).href,
    langPath: new URL("ocr", A).href,
    gzip: true, workerBlobURL: false, cacheMethod: "readOnly",
    logger: function () {}
  });
  return ST.worker;
}
function parseTsv(tsv) {
  var out = [], rows = String(tsv || "").split(/\r?\n/);
  for (var i = 1; i < rows.length; i++) {
    var n = rows[i].split("\t");
    if (n.length < 12 || n[0] !== "5") continue;
    var t = String(n[11] || "").replace(/^[\s|[\]{}]+/, "").replace(/[\s|[\]{}]+$/, "");
    if (!t.trim()) continue;
    out.push({
      t: t, x: +n[6] || 0, y: +n[7] || 0,
      w: +n[8] || 0, h: +n[9] || 0, conf: +n[10]
    });
  }
  return out;
}
function groupLines(words, W, H) {
  var a = words.slice().sort(function (u, v) { return u.y - v.y || u.x - v.x; });
  var hs = a.map(function (w) { return w.h || 0; }).filter(function (h) { return h > 0; })
            .sort(function (p, q) { return p - q; });
  var med = hs.length ? hs[Math.floor(hs.length / 2)] : 20;
  var tol = Math.max(6, med * 0.4), lines = [];
  a.forEach(function (w) {
    var g = null;
    for (var i = 0; i < lines.length; i++) {
      if (Math.abs(lines[i].y - (w.y + w.h / 2)) <= tol) { g = lines[i]; break; }
    }
    if (!g) { g = { y: w.y + w.h / 2, ws: [] }; lines.push(g); }
    g.ws.push(w);
    g.y = g.ws.reduce(function (s, x) { return s + x.y + x.h / 2; }, 0) / g.ws.length;
  });
  lines.sort(function (p, q) { return p.y - q.y; });
  return lines.map(function (L) {
    L.ws.sort(function (p, q) { return p.x - q.x; });
    return {
      text: L.ws.map(function (w) { return w.t; }).join(" ").replace(/\s+/g, " ").trim(),
      words: L.ws.map(function (w) {
        return { t: w.t, nx: w.x / W, ny: w.y / H, nw: w.w / W, nh: w.h / H };
      })
    };
  }).filter(function (l) { return l.text; });
}
async function ocrImage(file) {
  var bmp = await createImageBitmap(file);
  var W0 = bmp.width, H0 = bmp.height;
  var sc = Math.min(1, 1600 / W0);
  var cw = Math.max(1, Math.round(W0 * sc)), ch = Math.max(1, Math.round(H0 * sc));
  var cv = document.createElement("canvas");
  cv.width = cw; cv.height = ch;
  var ctx = cv.getContext("2d", { willReadFrequently: false });
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(bmp, 0, 0, cw, ch);
  bmp.close();
  var w = await ensureWorker();
  var res = await w.recognize(cv, {}, { text: true, tsv: true });
  cv.width = 1; cv.height = 1;
  var words = parseTsv(res.data && res.data.tsv);
  var lines = groupLines(words, cw, ch);
  return { lines: lines, W0: W0, H0: H0, text: lines.map(function (l) { return l.text; }).join("\n") };
}

/* ─────────── segmentation structurée d'une copie (avec boîtes) ─────────── */
var R_META = /^(nom|prenom|classe|eleve|matricule|date)\b\s*[:.\-]\s*(.+)$/i;
var R_EXO = /^ex(?:ercice)?\.?\s*\d{1,2}\b/i;
var R_Q = /^(?:q(?:uestion)?\s*)?(\d{1,2})\s*[).:\-–—]\s*(.*)$/;

function unionBox(words) {
  var x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  words.forEach(function (w) {
    x1 = Math.min(x1, w.nx); y1 = Math.min(y1, w.ny);
    x2 = Math.max(x2, w.nx + w.nw); y2 = Math.max(y2, w.ny + w.nh);
  });
  return { x: x1, y: y1, w: Math.max(0.02, x2 - x1), h: Math.max(0.015, y2 - y1) };
}
function boxUnion2(a, b) {
  if (!a) return b;
  if (!b) return a;
  var x1 = Math.min(a.x, b.x), y1 = Math.min(a.y, b.y);
  var x2 = Math.max(a.x + a.w, b.x + b.w), y2 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
function segmentLines(lines) {
  var meta = {}, answers = {}, order = [], boxes = {}, cur = null, curWs = [];
  function flush() {
    if (cur == null) { curWs = []; return; }
    var extra = curWs.map(function (w) { return w.t; }).join(" ").replace(/\s+/g, " ").trim();
    if (extra) answers[cur] = answers[cur] ? answers[cur] + " " + extra : extra;
    if (curWs.length) boxes[cur] = boxUnion2(boxes[cur], unionBox(curWs));
    curWs = [];
  }
  lines.forEach(function (L) {
    var t = L.text, m;
    if ((m = t.match(R_META))) {
      var val = m[2].replace(/\b(classe|eleve|matricule|date|n°|no)\b.*$/i, "").replace(/[|,;]+$/, "").trim();
      meta[m[1].toLowerCase()] = val || m[2].trim();
      return;
    }
    if (R_EXO.test(t)) { flush(); cur = null; return; }
    if ((m = t.match(R_Q))) {
      flush();
      cur = m[1];
      var rest = (m[2] || "").trim();
      if (rest && order.indexOf(cur) === -1) {
        answers[cur] = rest;
        boxes[cur] = unionBox(L.words);
        order.push(cur);
      } else if (!rest && order.indexOf(cur) === -1) {
        answers[cur] = ""; boxes[cur] = null; order.push(cur);
      } else if (rest) {
        curWs = curWs.concat(L.words);
      }
      return;
    }
    if (cur != null) {
      if (order.indexOf(cur) === -1) { answers[cur] = ""; boxes[cur] = null; order.push(cur); }
      curWs = curWs.concat(L.words);
    }
  });
  flush();
  return { meta: meta, answers: answers, boxes: boxes, order: order };
}

/* ─────────── pipeline complet (utilisé par l'UI et les tests) ─────────── */
async function analyze(corrigeFiles, copyFiles, onProgress) {
  if (!EN) throw new Error("Moteur de correction absent.");
  var texts = [];
  for (var i = 0; i < corrigeFiles.length; i++) {
    var o = await ocrImage(corrigeFiles[i]);
    texts.push(o.text);
  }
  var questions = EN.parseCorrige(texts.join("\n"));
  if (!questions.length) throw new Error("Aucune question détectée dans le corrigé. Vérifiez la photo ou saisissez le corrigé à la main.");
  var copies = [];
  for (var j = 0; j < copyFiles.length; j++) {
    if (ST.cancel) break;
    if (onProgress) onProgress(j + 1, copyFiles.length, copyFiles[j].name);
    var oc = await ocrImage(copyFiles[j]);
    var seg = segmentLines(oc.lines);
    var grade = EN.gradeCopy(questions, { meta: seg.meta, answers: seg.answers });
    copies.push({
      file: copyFiles[j], name: (seg.meta.nom || seg.meta.eleve || ("Copie " + (j + 1))).trim(),
      W0: oc.W0, H0: oc.H0, boxes: seg.boxes, grade: grade
    });
  }
  try { if (ST.worker) { ST.worker.terminate(); ST.worker = null; } } catch (e) {}
  return { questions: questions, copies: copies };
}

/* ─────────── FAB ─────────── */
var fab = E("button", "mspcr-fab", "📷 Corriger des copies");
fab.addEventListener("click", openOverlay);
document.body.appendChild(fab);
function fabTick() {
  var h = window.location.hash || "";
  var on = /#\/liste-pdf-excel\b/.test(h);
  fab.style.display = on ? "flex" : "none";
}
setInterval(fabTick, 1000);
window.addEventListener("hashchange", fabTick);
fabTick();

/* ─────────── interface ─────────── */
var ov = null, bd = null, ft = null;
function closeOverlay() {
  if (ST.busy) {
    if (!window.confirm("Une correction est en cours. Interrompre ?")) return;
    ST.cancel = true;
  }
  if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
  ov = null;
}
function openOverlay() {
  if (ov) { closeOverlay(); return; }
  ov = E("div", "mspcr-ov");
  var win = E("div", "mspcr-win");
  var hd = E("div", "mspcr-hd");
  hd.appendChild(E("h2", "", "Correction de copies"));
  var steps = E("div", "mspcr-steps");
  ["1 · Corrigé", "2 · Copies", "3 · Correction", "4 · Résultats"].forEach(function (s, i) {
    var sp = E("span", "mspcr-step" + (ST.step === i + 1 ? " on" : ""), s);
    steps.appendChild(sp);
  });
  hd.appendChild(steps);
  var x = E("button", "mspcr-x", "✕");
  x.addEventListener("click", closeOverlay);
  hd.appendChild(x);
  bd = E("div", "mspcr-bd");
  ft = E("div", "mspcr-ft");
  win.appendChild(hd); win.appendChild(bd); win.appendChild(ft);
  ov.appendChild(win);
  ov.addEventListener("click", function (e) { if (e.target === ov) closeOverlay(); });
  document.body.appendChild(ov);
  render();
}
function refreshSteps() {
  var chips = ov.querySelectorAll(".mspcr-step");
  for (var i = 0; i < chips.length; i++) chips[i].classList.toggle("on", ST.step === i + 1);
}
function render() {
  if (!bd) return;
  refreshSteps();
  bd.innerHTML = ""; ft.innerHTML = "";
  if (ST.step === 1) renderCorrige();
  else if (ST.step === 2) renderCopies();
  else if (ST.step === 3) renderRun();
  else renderResults();
}

/* ---- étape 1 : corrigé ---- */
var corrigeFiles = [];
function renderCorrige() {
  var box = E("div");
  box.appendChild(E("p", "mspcr-mini", "Photographiez ou importez le corrigé de l'épreuve. Les questions, réponses attendues et points seront lus automatiquement — vous pourrez tout corriger avant de lancer."));
  var zone = E("div", "mspcr-zone", "📷 <b>Choisir la photo du corrigé</b><br><span class='mspcr-mini'>PNG ou JPG — plusieurs photos possibles</span>");
  var inp = E("input", "mspcr-finput");
  inp.type = "file"; inp.accept = "image/*"; inp.multiple = true; inp.capture = "environment";
  zone.addEventListener("click", function () { inp.click(); });
  inp.addEventListener("change", function () {
    Array.prototype.forEach.call(inp.files, function (f) { corrigeFiles.push(f); });
    inp.value = "";
    renderCorrigeList();
  });
  box.appendChild(zone); box.appendChild(inp);
  var list = E("div", "mspcr-grid");
  list.id = "mspcr-clist";
  box.appendChild(list);
  var or = E("p", "mspcr-mini", "<br>Ou <a href='#' id='mspcr-manual' style='color:" + CSS_A + ";font-weight:600'>saisir le corrigé à la main</a> (une question par ligne, ex. <code>1. b (1 pt)</code>, <code>Exercice 2 : Calcul (2 pts)</code>).");
  box.appendChild(or);
  var ta = E("textarea");
  ta.id = "mspcr-manual-ta";
  ta.style.cssText = "display:none;width:100%;min-height:130px;border:1px solid #c4d4cd;border-radius:10px;padding:10px;font-family:inherit;font-size:13px";
  box.appendChild(ta);
  var resBox = E("div"); resBox.id = "mspcr-cres"; box.appendChild(resBox);
  bd.appendChild(box);
  var bNext = E("button", "mspcr-btn mspcr-bp", "Analyser le corrigé →");
  bNext.addEventListener("click", doCorrige);
  ft.appendChild(bNext);
  renderCorrigeList();
}
function renderCorrigeList() {
  var list = document.getElementById("mspcr-clist");
  if (!list) return;
  list.innerHTML = "";
  corrigeFiles.forEach(function (f, i) {
    var card = E("div", "mspcr-card");
    var img = E("img");
    img.src = URL.createObjectURL(f);
    card.appendChild(img);
    var d = E("div", "", "<b>" + esc(f.name) + "</b><br><span class='mspcr-mini'>" + Math.round(f.size / 1024) + " Ko</span>");
    card.appendChild(d);
    var del = E("button", "mspcr-btn mspcr-bs", "Retirer");
    del.addEventListener("click", function () { corrigeFiles.splice(i, 1); renderCorrigeList(); });
    card.appendChild(del);
    list.appendChild(card);
  });
}
async function doCorrige() {
  var ta = document.getElementById("mspcr-manual-ta");
  var manual = ta && ta.style.display !== "none" && ta.value.trim();
  if (!corrigeFiles.length && !manual) { window.alert("Ajoutez la photo du corrigé ou saisissez-le à la main."); return; }
  bd.innerHTML = "<div class='mspcr-bd2'>Lecture du corrigé en cours (OCR local)…</div>";
  ft.innerHTML = "";
  try {
    var texts = [];
    for (var i = 0; i < corrigeFiles.length; i++) texts.push((await ocrImage(corrigeFiles[i])).text);
    if (manual) texts.push(manual);
    var qs = EN.parseCorrige(texts.join("\n"));
    if (!qs.length) throw new Error("Aucune question détectée. Vérifiez la photo ou saisissez le corrigé à la main.");
    ST.questions = qs;
    try { if (ST.worker) { ST.worker.terminate(); ST.worker = null; } } catch (e) {}
    renderQTable();
  } catch (e) {
    bd.innerHTML = "<div class='mspcr-warn'>⚠ " + esc(e.message || e) + "</div>";
    var b = E("button", "mspcr-btn mspcr-bs", "← Retour");
    b.addEventListener("click", function () { ST.step = 1; render(); });
    ft.appendChild(b);
  }
}
function renderQTable() {
  bd.innerHTML = "";
  bd.appendChild(E("p", "mspcr-mini", "Vérifiez le corrigé lu automatiquement — c'est la référence de toute la correction. Modifiez librement, ajoutez ou retirez des questions."));
  var tbl = E("table", "mspcr-tbl");
  tbl.innerHTML = "<tr><th style='width:44px'>N°</th><th>Réponse attendue</th><th style='width:80px'>Points</th><th style='width:60px'></th></tr>";
  ST.questions.forEach(function (q, i) {
    var tr = E("tr");
    tr.innerHTML = "<td><b>" + esc(q.num) + "</b></td>";
    var tdE = E("td");
    var inp = E("input"); inp.type = "text"; inp.value = q.expected;
    inp.addEventListener("change", function () { q.expected = this.value; });
    tdE.appendChild(inp); tr.appendChild(tdE);
    var tdP = E("td");
    var pn = E("input"); pn.type = "number"; pn.step = "0.5"; pn.min = "0"; pn.value = q.pts;
    pn.addEventListener("change", function () { q.pts = Math.max(0, parseFloat(this.value) || 0); });
    tdP.appendChild(pn); tr.appendChild(tdP);
    var tdD = E("td");
    var del = E("button", "mspcr-btn mspcr-bs", "✕");
    del.addEventListener("click", function () { ST.questions.splice(i, 1); renderQTable(); });
    tdD.appendChild(del); tr.appendChild(tdD);
    tbl.appendChild(tr);
  });
  bd.appendChild(tbl);
  var add = E("button", "mspcr-btn mspcr-bs", "+ Ajouter une question");
  add.style.marginTop = "10px";
  add.addEventListener("click", function () {
    var n = String(ST.questions.length + 1);
    ST.questions.push({ num: n, expected: "", pts: 1, exo: null });
    renderQTable();
  });
  bd.appendChild(add);
  var bGo = E("button", "mspcr-btn mspcr-bp", "Valider le corrigé → charger les copies");
  bGo.addEventListener("click", function () { ST.step = 2; render(); });
  ft.appendChild(bGo);
  var bBack = E("button", "mspcr-btn mspcr-bs", "← Autre corrigé");
  bBack.addEventListener("click", function () { ST.step = 1; render(); });
  ft.appendChild(bBack);
  var tot = ST.questions.reduce(function (s, q) { return s + (q.pts || 0); }, 0);
  ft.appendChild(E("span", "mspcr-mini", "Total : <b>" + fmt(tot) + " pts</b> · " + ST.questions.length + " question(s)"));
}

/* ---- étape 2 : copies ---- */
var copyFiles = [];
function renderCopies() {
  var box = E("div");
  box.appendChild(E("p", "mspcr-mini", "Photographiez les copies des élèves (une photo par copie ; multi-pages bientôt). Le nom sera lu automatiquement sur chaque copie — modifiable ensuite."));
  var zone = E("div", "mspcr-zone", "📷 <b>Choisir les photos des copies</b><br><span class='mspcr-mini'>Sélection multiple possible</span>");
  var inp = E("input", "mspcr-finput");
  inp.type = "file"; inp.accept = "image/*"; inp.multiple = true; inp.capture = "environment";
  zone.addEventListener("click", function () { inp.click(); });
  inp.addEventListener("change", function () {
    Array.prototype.forEach.call(inp.files, function (f) { copyFiles.push(f); });
    inp.value = "";
    renderCopyList();
  });
  box.appendChild(zone); box.appendChild(inp);
  var list = E("div", "mspcr-grid"); list.id = "mspcr-klist";
  box.appendChild(list);
  bd.appendChild(box);
  var bRun = E("button", "mspcr-btn mspcr-bp", "🚀 Lancer la correction (" + copyFiles.length + ")");
  bRun.addEventListener("click", runCorrection);
  ft.appendChild(bRun);
  var bBack = E("button", "mspcr-btn mspcr-bs", "← Corrigé");
  bBack.addEventListener("click", function () { ST.step = 1; render(); });
  ft.appendChild(bBack);
  renderCopyList();
}
function renderCopyList() {
  var list = document.getElementById("mspcr-klist");
  if (!list) return;
  list.innerHTML = "";
  copyFiles.forEach(function (f, i) {
    var card = E("div", "mspcr-card");
    var img = E("img"); img.src = URL.createObjectURL(f);
    card.appendChild(img);
    card.appendChild(E("div", "", "<b>" + esc(f.name) + "</b><br><span class='mspcr-mini'>" + Math.round(f.size / 1024) + " Ko</span>"));
    var del = E("button", "mspcr-btn mspcr-bs", "Retirer");
    del.addEventListener("click", function () { copyFiles.splice(i, 1); renderCopyList(); });
    card.appendChild(del);
    list.appendChild(card);
  });
  var bRun = ov && ov.querySelector(".mspcr-bp");
  if (bRun) bRun.textContent = "🚀 Lancer la correction (" + copyFiles.length + ")";
}

/* ---- étape 3 : exécution ---- */
async function runCorrection() {
  if (!copyFiles.length) { window.alert("Ajoutez au moins une copie."); return; }
  ST.busy = true; ST.cancel = false; ST.step = 3;
  render();
  var bar = document.getElementById("mspcr-bar-fill");
  var lbl = document.getElementById("mspcr-lbl");
  try {
    var res = await analyze(corrigeFiles.length ? corrigeFiles : [], copyFiles, function (i, n, name) {
      if (lbl) lbl.textContent = "Copie " + i + "/" + n + " — " + name;
      if (bar) bar.style.width = Math.round(i / n * 100) + "%";
    });
    ST.lastResults = res;
    ST.copies = res.copies;
    ST.step = 4; ST.busy = false;
    render();
  } catch (e) {
    ST.busy = false;
    bd.innerHTML = "<div class='mspcr-warn'>⚠ " + esc(e.message || e) + "</div>";
    var b = E("button", "mspcr-btn mspcr-bs", "← Retour aux copies");
    b.addEventListener("click", function () { ST.step = 2; render(); });
    ft.appendChild(b);
  }
}
function renderRun() {
  bd.innerHTML = "";
  bd.appendChild(E("h3", "", "Correction en cours…"));
  bd.appendChild(E("p", "mspcr-mini", "Chaque copie est lue et comparée au corrigé, sur cet appareil. Vous pouvez annuler : les copies déjà traitées seront conservées."));
  var bar = E("div", "mspcr-bar"); var fill = E("div"); fill.id = "mspcr-bar-fill"; fill.style.width = "0%";
  bar.appendChild(fill); bd.appendChild(bar);
  var lbl = E("p", "mspcr-mini", "Préparation…"); lbl.id = "mspcr-lbl"; bd.appendChild(lbl);
  var bC = E("button", "mspcr-btn mspcr-bs", "Annuler");
  bC.addEventListener("click", function () { ST.cancel = true; });
  ft.appendChild(bC);
}

/* ---- étape 4 : résultats ---- */
function renderResults() {
  var R = ST.lastResults;
  bd.innerHTML = "";
  var warn = E("div", "mspcr-warn", "🟡 <b>À vérifier</b> : appuyez sur une case jaune pour voir la réponse exacte de l'élève (photo + réponse attendue) et trancher en 2 secondes.");
  bd.appendChild(warn);
  var tbl = E("table", "mspcr-tbl");
  var head = "<tr><th>Élève</th>";
  R.questions.forEach(function (q) { head += "<th>Q" + esc(q.num) + " <span class='mspcr-mini'>(" + fmt(q.pts) + ")</span></th>"; });
  head += "<th>Note</th></tr>";
  tbl.innerHTML = head;
  R.copies.forEach(function (c, ci) {
    var tr = E("tr");
    var tdN = E("td");
    var inp = E("input"); inp.type = "text"; inp.value = c.name;
    inp.addEventListener("change", function () { c.name = this.value; });
    tdN.appendChild(inp); tr.appendChild(tdN);
    c.grade.perQ.forEach(function (r, qi) {
      var td = E("td");
      var cls = { ok: "mspcr-ok", ko: "mspcr-ko", check: "mspcr-ch", vide: "mspcr-vd" }[r.verdict];
      var lbl = { ok: "J", ko: "F", check: "?", vide: "—" }[r.verdict];
      var b = E("span", "mspcr-cv " + cls, lbl);
      b.title = (r.actual || "(absent)") + "  ↔  " + (r.expected || "");
      b.addEventListener("click", function () { showDetail(ci, qi); });
      td.appendChild(b); tr.appendChild(td);
    });
    var tdn = E("td", "", "<span class='mspcr-note'>" + fmt(c.grade.earned) + "</span>/<span class='mspcr-mini'>" + fmt(c.grade.possible) + "</span>" +
      (c.grade.pending ? "<br><span class='mspcr-mini' style='color:#a16207'>" + c.grade.pending + " à vérifier</span>" : ""));
    tr.appendChild(tdn);
    tbl.appendChild(tr);
  });
  bd.appendChild(tbl);
  var bCsv = E("button", "mspcr-btn mspcr-bp", "⬇ Exporter CSV (Excel)");
  bCsv.addEventListener("click", exportCsv);
  ft.appendChild(bCsv);
  var bAgain = E("button", "mspcr-btn mspcr-bs", "↺ Autre lot de copies");
  bAgain.addEventListener("click", function () { copyFiles = []; ST.copies = []; ST.step = 2; render(); });
  ft.appendChild(bAgain);
  var bFull = E("button", "mspcr-btn mspcr-bs", "↺ Tout recommencer");
  bFull.addEventListener("click", function () { corrigeFiles = []; copyFiles = []; ST.questions = []; ST.lastResults = null; ST.step = 1; render(); });
  ft.appendChild(bFull);
}
async function showDetail(ci, qi) {
  var R = ST.lastResults;
  var c = R.copies[ci], q = R.questions[qi], r = c.grade.perQ[qi];
  var det = E("div", "mspcr-det");
  var win = E("div", "mspcr-dwin");
  var tag = { ok: ["mspcr-ok", "Juste"], ko: ["mspcr-ko", "Faux"], check: ["mspcr-ch", "À vérifier"], vide: ["mspcr-vd", "Absent"] }[r.verdict];
  win.appendChild(E("h3", "", "<span class='mspcr-tag " + tag[0] + "'>" + tag[1] + "</span>" + esc(c.name) + " — Question " + esc(q.num) + " (" + fmt(q.pts) + " pts)"));
  var exp = E("p", "", "<b>Attendu :</b> " + esc(q.expected || "—"));
  var act = E("p", "", "<b>Réponse lue :</b> " + esc(r.actual || "(aucune réponse détectée)"));
  act.style.cssText = exp.style.cssText = "font-size:14px;color:#1c2a24";
  win.appendChild(exp); win.appendChild(act);
  var box = c.boxes && c.boxes[q.num];
  if (box && c.file) {
    var cv = E("canvas", "mspcr-crop");
    try {
      var pad = 0.03;
      var sx = Math.max(0, (box.x - pad)) * c.W0;
      var sy = Math.max(0, (box.y - pad * 2)) * c.H0;
      var sw = Math.min(1, box.w + pad * 2) * c.W0;
      var sh = Math.min(1, box.h + pad * 4) * c.H0;
      var bmp = await createImageBitmap(c.file, Math.round(sx), Math.round(sy), Math.max(30, Math.round(sw)), Math.max(24, Math.round(sh)));
      var scale = Math.min(1, 560 / bmp.width);
      cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      bmp.close();
    } catch (e) { cv.remove(); cv = null; }
    if (cv) { win.appendChild(E("p", "mspcr-mini", "Zone exacte de la copie :")); win.appendChild(cv); }
  }
  var row = E("div");
  row.style.cssText = "display:flex;gap:8px;margin-top:14px;flex-wrap:wrap";
  [["ok", "🟢 Juste — " + fmt(q.pts) + " pts"], ["ko", "🔴 Faux — 0 pt"], ["vide", "⬜ Absent — 0 pt"]].forEach(function (v) {
    var b = E("button", "mspcr-btn " + (v[0] === r.verdict ? "mspcr-bp" : "mspcr-bs"), v[1]);
    b.addEventListener("click", function () {
      r.verdict = v[0];
      r.earned = v[0] === "ok" ? q.pts : 0;
      c.grade.earned = Math.round(c.grade.perQ.reduce(function (s, x) { return s + (x.earned || 0); }, 0) * 100) / 100;
      c.grade.pending = c.grade.perQ.filter(function (x) { return x.earned == null; }).length;
      det.remove(); renderResults();
    });
    row.appendChild(b);
  });
  var bClose = E("button", "mspcr-btn mspcr-bs", "Fermer");
  bClose.addEventListener("click", function () { det.remove(); });
  row.appendChild(bClose);
  win.appendChild(row);
  det.appendChild(win);
  det.addEventListener("click", function (e) { if (e.target === det) det.remove(); });
  document.body.appendChild(det);
}
function exportCsv() {
  var R = ST.lastResults;
  var lines = ["\uFEFFÉlève;" + R.questions.map(function (q) { return "Q" + q.num; }).join(";") + ";Note;Total;À vérifier"];
  R.copies.forEach(function (c) {
    var row = [c.name];
    c.grade.perQ.forEach(function (r) {
      row.push({ ok: "J", ko: "F", check: "?", vide: "—" }[r.verdict] + (r.earned != null ? " (" + fmt(r.earned) + ")" : ""));
    });
    row.push(fmt(c.grade.earned), fmt(c.grade.possible), c.grade.pending);
    lines.push(row.join(";"));
  });
  var blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "correction-copies.csv";
  a.click();
}

/* saisie manuelle du corrigé */
document.addEventListener("click", function (e) {
  var a = e.target && e.target.closest && e.target.closest("#mspcr-manual");
  if (!a) return;
  e.preventDefault();
  var ta = document.getElementById("mspcr-manual-ta");
  if (ta) ta.style.display = ta.style.display === "none" ? "block" : "none";
});

/* API publique (UI + tests) */
window.MSPCorrigeUI = {
  open: openOverlay, close: closeOverlay,
  analyze: analyze, segmentLines: segmentLines, ocrImage: ocrImage,
  state: ST
};
})();
