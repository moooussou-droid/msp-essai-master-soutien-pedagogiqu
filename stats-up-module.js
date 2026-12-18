/* ═══════════════════════════════════════════════════════════════════════
   MASTER SOUTIEN PÉDAGOGIQUE — Section « Statistiques niveau Unité
   Pédagogique ». L'unité pédagogique (UP) est un ensemble d'écoles de la
   même zone : plusieurs classes de CI, de CP, de CE1, de CE2, de CM1 et
   de CM2. Même modèle officiel que les statistiques école (une table par
   niveau, CI → CM2) — avec en plus :
   · la gestion des écoles de la zone (ajouter, renommer, retirer) ;
   · plusieurs classes par niveau, rattachées à leur école ;
   · la synthèse automatique par niveau (sommes des classes de l'UP) ;
   · la répartition par école dans le document officiel (A4 paysage).
   Autonome (DOM pur). Données conservées sur l'appareil (localStorage),
   indépendantes des statistiques école.
   ═══════════════════════════════════════════════════════════════════════ */
;(function () {
"use strict";
if (window.__MSP_STATS_UP__) { return; }
window.__MSP_STATS_UP__ = true;

/* ─────────── modèle (relevé sur le formulaire officiel) ─────────── */
var EPREUVES_A = ["CE", "CO", "EE", "EST", "ES", "EA/ORAL", "MATHS",
                  "DICTEE", "EA/DESSIN/COUTURE", "EPS"];   /* CI, CP */
var EPREUVES_B = ["CE", "EE", "EST", "ES", "EA/ORAL", "MATHS",
                  "DICTEE", "EA/DESSIN/COUTURE", "EPS"];   /* CE1 → CM2 */
var NIVEAUX = [
  { id: "CI",  epreuves: EPREUVES_A },
  { id: "CP",  epreuves: EPREUVES_A },
  { id: "CE1", epreuves: EPREUVES_B },
  { id: "CE2", epreuves: EPREUVES_B },
  { id: "CM1", epreuves: EPREUVES_B },
  { id: "CM2", epreuves: EPREUVES_B }
];
var SAVE_KEY = "MSP_STATS_UP_V1";
var CSS_A = "#312e81", CSS_A2 = "#4f46e5";   /* indigo : volet UP */

/* ─────────── état ─────────── */
var ST = { h: {}, ecoles: [], classes: [], seq: 1, vue: 1, niveau: "CI", sel: "SYN" };
function blankRow() {
  return { gi: "", fi: "", gc: "", fc: "", gn: "", fn: "",
           rm: "", rf: "", obs: "" };
}
function newClass(niv, ec, nom) {
  var c = { id: "k" + (ST.seq++), niv: niv, ec: ec, nom: nom, rows: {} };
  niveauDe(niv).epreuves.forEach(function (e) { c.rows[e] = blankRow(); });
  return c;
}
function seed() {
  ST.ecoles = ["EPP …", "EPP …"];
  ST.classes = [];
  NIVEAUX.forEach(function (n) {
    ST.classes.push(newClass(n.id, 0, "A"));
    ST.classes.push(newClass(n.id, 1, "B"));
  });
}
function sanitizeClasses(list) {
  (list || []).forEach(function (c) {
    if (!c || !niveauDe(c.niv)) return;
    c.ec = parseInt(c.ec, 10); if (isNaN(c.ec) || c.ec < -1) c.ec = -1;
    c.nom = String(c.nom == null ? "" : c.nom);
    var rows = {};
    niveauDe(c.niv).epreuves.forEach(function (e) {
      rows[e] = Object.assign(blankRow(), (c.rows && c.rows[e]) || {});
    });
    c.rows = rows;
  });
  return (list || []).filter(function (c) { return c && niveauDe(c.niv); });
}
function load() {
  try {
    var raw = localStorage.getItem(SAVE_KEY);
    if (!raw) { seed(); return; }
    var d = JSON.parse(raw);
    if (d && d.h) ST.h = d.h;
    if (d && Array.isArray(d.ecoles)) ST.ecoles = d.ecoles.map(String);
    if (d && Array.isArray(d.classes)) ST.classes = sanitizeClasses(d.classes);
    ST.seq = num(d && d.seq) || (ST.classes.length + 1);
    if (!ST.classes.length && !ST.ecoles.length) seed();
  } catch (e) { seed(); /* données illisibles : repartir à blanc */ }
}
load();
var saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(function () {
    try {
      localStorage.setItem(SAVE_KEY,
        JSON.stringify({ h: ST.h, ecoles: ST.ecoles, classes: ST.classes, seq: ST.seq }));
    } catch (e) { /* stockage plein : ignoré */ }
  }, 250);
}

/* ─────────── calculs (identiques aux statistiques école) ─────────── */
function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
function has(v) { return String(v || "").trim() !== ""; }
function T(g, f) { return (has(g) || has(f)) ? String(num(g) + num(f)) : ""; }
/* ATTEINTS = ayant composé − n'ont pas atteint le seuil (calcul automatique,
   dès que l'utilisateur renseigne les non-atteints G et F ; saisir 0 si tous
   ont atteint le seuil). */
function A(c, n) { return (has(c) && has(n)) ? String(num(c) - num(n)) : ""; }
function pct(a, c) {
  var n = num(c);
  if (!n) return "—";
  return Math.round(num(a) * 100 / n) + "%";
}
function rowCalc(r) {
  var go = A(r.gc, r.gn), fo = A(r.fc, r.fn);
  return {
    ti: T(r.gi, r.fi), tc: T(r.gc, r.fc), tn: T(r.gn, r.fn),
    tg: go, tf: fo, ta: T(go, fo),
    pg: pct(go, r.gc), pf: pct(fo, r.fc),
    pt: pct(T(go, fo), T(r.gc, r.fc))
  };
}
function rowWarn(r) {
  return num(r.gn) > num(r.gc) || num(r.fn) > num(r.fc) ||
         num(r.gc) > num(r.gi) || num(r.fc) > num(r.fi);
}

/* ─────────── agrégations UP ─────────── */
function niveauDe(id) { return NIVEAUX.filter(function (n) { return n.id === id; })[0]; }
function classesDe(niv) { return ST.classes.filter(function (c) { return c.niv === niv; }); }
function classeDe(id) { return ST.classes.filter(function (c) { return c.id === id; })[0]; }
function ecoleNom(ec) { return (ec >= 0 && ST.ecoles[ec]) ? ST.ecoles[ec] : null; }
function chipLabel(c) {
  var e = ecoleNom(c.ec);
  return (e ? e : "sans école") + " · " + c.niv + " " + c.nom;
}
/* somme d'un champ sur toutes les classes du niveau : vide si aucune
   classe ne l'a renseigné (afin d'afficher les pointillés du modèle). */
function aggRow(niv, ep) {
  var cls = classesDe(niv);
  var sum = function (f) {
    var any = false, tot = 0;
    cls.forEach(function (c) {
      var v = c.rows[ep] && c.rows[ep][f];
      if (has(v)) { any = true; tot += num(v); }
    });
    return any ? String(tot) : "";
  };
  var obs = [];
  cls.forEach(function (c) {
    var o = String((c.rows[ep] && c.rows[ep].obs) || "").trim();
    if (o && obs.indexOf(o) < 0) obs.push(o);
  });
  return { gi: sum("gi"), fi: sum("fi"), gc: sum("gc"), fc: sum("fc"),
           gn: sum("gn"), fn: sum("fn"), rm: sum("rm"), rf: sum("rf"),
           obs: obs.join(" ; ") };
}
function aggRows(niv) {
  var o = {};
  niveauDe(niv).epreuves.forEach(function (e) { o[e] = aggRow(niv, e); });
  return o;
}
/* statistique par école × niveau (pour la répartition du document) :
   inscrits = effectif (max par classe sur les épreuves) ;
   composés / atteints = sommes sur les épreuves ; % = atteints ÷ composés. */
function ecoleNiveauStat(ec, niv) {
  var cls = ST.classes.filter(function (c) { return c.niv === niv && c.ec === ec; });
  var g = 0, f = 0, any = false, comp = 0, adm = 0;
  cls.forEach(function (c) {
    var mg = 0, mf = 0, seen = false;
    niveauDe(niv).epreuves.forEach(function (ep) {
      var r = c.rows[ep] || blankRow();
      if (has(r.gi) || has(r.fi)) { seen = true; mg = Math.max(mg, num(r.gi)); mf = Math.max(mf, num(r.fi)); }
      var cg = has(r.gc) ? num(r.gc) : 0, cf = has(r.fc) ? num(r.fc) : 0;
      var ng = has(r.gn) ? num(r.gn) : 0, nf = has(r.fn) ? num(r.fn) : 0;
      comp += cg + cf;
      adm += (cg + cf) - (ng + nf);
    });
    if (seen) { any = true; g += mg; f += mf; }
  });
  return { g: g, f: f, t: g + f, comp: comp, adm: adm,
           pc: comp ? Math.round(adm * 100 / comp) + "%" : "—", any: any };
}

/* ─────────── utilitaires DOM ─────────── */
function E(tag, cls, html) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
  });
}
var CSS_TXT = [
  ".msup-fab{position:fixed;right:18px;bottom:82px;z-index:60;display:none;align-items:center;gap:8px;",
  "background:#5b21b6;color:#fff;border:none;border-radius:28px;padding:13px 20px;font-size:15px;",
  "font-weight:600;box-shadow:0 6px 20px rgba(46,16,101,.35);cursor:pointer;font-family:inherit;}",
  ".msup-fab:hover{background:#6d28d9}",
  ".msup-ov{position:fixed;inset:0;z-index:80;background:rgba(10,16,32,.55);display:flex;align-items:flex-end;justify-content:center;}",
  ".msup-win{background:#f7f8fc;width:100%;max-width:1180px;max-height:96vh;display:flex;flex-direction:column;",
  "border-radius:16px 16px 0 0;box-shadow:0 -8px 40px rgba(0,0,0,.4);font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#1b1e33;}",
  "@media(min-width:800px){.msup-ov{align-items:center}.msup-win{border-radius:16px;max-height:92vh}}",
  ".msup-hd{display:flex;align-items:center;gap:12px;padding:14px 18px;background:" + CSS_A + ";color:#fff;flex-wrap:wrap;}",
  ".msup-hd h2{font-size:17px;margin:0;font-weight:700;flex:1;min-width:220px;}",
  ".msup-steps{display:flex;gap:6px;flex-wrap:wrap}",
  ".msup-step{font-size:11.5px;padding:4px 10px;border-radius:12px;background:rgba(255,255,255,.18);opacity:.6}",
  ".msup-step.on{background:#fff;color:" + CSS_A + ";font-weight:700;opacity:1}",
  ".msup-x{background:rgba(255,255,255,.15);border:none;color:#fff;font-size:18px;width:34px;height:34px;border-radius:50%;cursor:pointer}",
  ".msup-bd{overflow-y:auto;padding:18px;flex:1}",
  ".msup-ft{display:flex;gap:10px;padding:12px 18px;border-top:1px solid #d8dbe8;flex-wrap:wrap;background:#fff}",
  ".msup-bp{background:" + CSS_A + ";color:#fff;border:none;border-radius:10px;padding:11px 18px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit}",
  ".msup-bp:hover{background:" + CSS_A2 + "}",
  ".msup-bs{background:#fff;color:" + CSS_A + ";border:1px solid " + CSS_A + ";border-radius:10px;padding:11px 16px;font-size:13.5px;cursor:pointer;font-family:inherit}",
  ".msup-bs:hover{background:#eef0fb}",
  ".msup-gr{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px;margin-bottom:8px}",
  ".msup-f label{display:block;font-size:11.5px;font-weight:700;color:#454a63;margin:0 0 4px;text-transform:uppercase;letter-spacing:.02em}",
  ".msup-f input{width:100%;box-sizing:border-box;border:1px solid #c9cce0;border-radius:8px;padding:9px 10px;font-size:14px;font-family:inherit;background:#fff}",
  ".msup-f input:focus{outline:2px solid " + CSS_A2 + ";border-color:" + CSS_A2 + "}",
  ".msup-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}",
  ".msup-tab{border:1px solid #c9cce0;background:#fff;border-radius:9px;padding:8px 14px;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit;color:#454a63}",
  ".msup-tab.on{background:" + CSS_A + ";color:#fff;border-color:" + CSS_A + "}",
  ".msup-chips{display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin:0 0 12px}",
  ".msup-chip{border:1px solid #c9cce0;background:#fff;border-radius:10px;padding:7px 12px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;color:#454a63}",
  ".msup-chip.on{background:" + CSS_A + ";color:#fff;border-color:" + CSS_A + "}",
  ".msup-chip.syn.on{background:#0f766e;border-color:#0f766e}",
  ".msup-chip.add{border-style:dashed;color:" + CSS_A + "}",
  ".msup-eco{border:1px solid #d8dbe8;border-radius:12px;background:#fff;padding:10px 12px;margin:0 0 14px}",
  ".msup-eco summary{font-size:13px;font-weight:700;color:#454a63;cursor:pointer}",
  ".msup-eco .row{display:flex;gap:8px;align-items:center;margin:8px 0 0;flex-wrap:wrap}",
  ".msup-eco input[type=text]{flex:1;min-width:160px;box-sizing:border-box;border:1px solid #c9cce0;border-radius:8px;padding:8px 10px;font-size:13.5px;font-family:inherit}",
  ".msup-del{background:#fff;border:1px solid #d64545;color:#b91c1c;border-radius:8px;padding:7px 11px;font-size:12.5px;cursor:pointer;font-family:inherit}",
  ".msup-del:hover{background:#fef2f2}",
  ".msup-set{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin:0 0 12px}",
  ".msup-set label{display:block;font-size:11px;font-weight:700;color:#454a63;margin:0 0 3px;text-transform:uppercase}",
  ".msup-set select,.msup-set input{border:1px solid #c9cce0;border-radius:8px;padding:8px 10px;font-size:13.5px;font-family:inherit;background:#fff}",
  ".msup-set input{width:130px}",
  ".msup-tblwrap{overflow-x:auto;border:1px solid #d8dbe8;border-radius:10px;background:#fff}",
  "table.msup-t{border-collapse:collapse;width:100%;min-width:880px;font-size:12.5px}",
  "table.msup-t th,table.msup-t td{border:1px solid #d9dcec;padding:5px 6px;text-align:center;vertical-align:middle}",
  "table.msup-t th{background:#eef0fb;font-weight:700;font-size:10.5px;text-transform:uppercase;letter-spacing:.02em}",
  "table.msup-t td.ep{text-align:left;font-weight:700;white-space:nowrap;background:#f8f9fd}",
  "table.msup-t input[type=number]{width:46px;border:1px solid #ccd0e4;border-radius:6px;padding:4px 3px;font-size:12.5px;text-align:center;font-family:inherit}",
  "table.msup-t input[type=text]{width:100%;box-sizing:border-box;border:1px solid #ccd0e4;border-radius:6px;padding:4px 5px;font-size:12px;font-family:inherit}",
  "table.msup-t .auto{background:#f2f3fc;font-weight:700;color:#28307a}",
  "table.msup-t td.att{background:#e9f7ef;color:#14532d}",
  "table.msup-t tr.warn td{background:#fff3f0}",
  ".msup-mini{font-size:11px;color:#5c627a;margin:8px 2px}",
  ".msup-tools{display:flex;gap:8px;flex-wrap:wrap;margin:10px 2px 0}",
  ".msup-kip{border:1px solid #c9cce0;background:#fff;border-radius:8px;padding:6px 11px;font-size:12px;cursor:pointer;font-family:inherit;color:#3a3f58}",
  ".msup-kip:hover{background:#eef0fb}",
  ".msup-empty{border:1px dashed #c9cce0;border-radius:10px;padding:18px;text-align:center;font-size:13px;color:#5c627a;background:#fff}",
  /* ── document officiel (aperçu écran + impression A4 paysage) ── */
  ".msup-doc{background:#fff;margin:0 auto;box-shadow:0 2px 18px rgba(0,0,0,.18);width:1100px;max-width:100%;}",
  ".msup-page{padding:26px 30px;box-sizing:border-box;position:relative;min-height:740px;display:flex;flex-direction:column}",
  ".msup-page+.msup-page{page-break-before:always;border-top:6px solid #e5e7f0;margin-top:14px}",
  ".msup-dh{text-align:center;font-family:'Times New Roman',Georgia,serif;color:#111;line-height:1.35}",
  ".msup-dh .a{font-size:15px;font-weight:700;text-transform:uppercase}",
  ".msup-dh .b{font-size:12px;margin:2px 0}",
  ".msup-dh .c{display:flex;justify-content:space-between;font-size:12.5px;margin:6px 0 2px}",
  ".msup-dh .t{font-size:15px;font-weight:700;margin:10px 0 2px}",
  ".msup-cl{font-family:'Times New Roman',Georgia,serif;font-size:14px;font-weight:700;margin:12px 0 4px}",
  "table.msup-d{border-collapse:collapse;width:100%;font-family:'Times New Roman',Georgia,serif;font-size:11px}",
  "table.msup-d th,table.msup-d td{border:1px solid #222;padding:3px 2px;text-align:center;min-height:16px}",
  "table.msup-d th{font-weight:700;text-transform:uppercase;font-size:9.5px;line-height:1.15}",
  "table.msup-d td.ep{text-align:left;font-weight:700;white-space:nowrap;padding-left:6px}",
  "table.msup-d td.eco{text-align:left;font-weight:700;padding-left:6px}",
  "table.msup-d .v{min-width:26px}",
  "table.msup-d .o{min-width:70px}",
  ".msup-dot{color:#9aa0b5;letter-spacing:1px}",
  ".msup-sign{font-family:'Times New Roman',Georgia,serif;font-size:13px;margin-top:auto;padding-top:26px;display:flex;justify-content:space-between;align-items:flex-end}",
  ".msup-foot{font-family:'Times New Roman',Georgia,serif;font-size:10.5px;color:#555;text-align:center;margin-top:10px}",
  "@media print{",
  "body.msup-printing>*:not(.msup-print){display:none!important}",
  ".msup-print{position:absolute;inset:0;background:#fff}",
  ".msup-print .msup-doc{box-shadow:none;width:100%;margin:0}",
  ".msup-print .msup-page{min-height:0;padding:4mm 3mm}",
  ".msup-print .msup-page+.msup-page{border-top:none;margin-top:0}",
  "}",
  "@page{size:A4 landscape;margin:7mm}"
];
var styleEl = document.createElement("style");
styleEl.textContent = CSS_TXT.join("");
document.head.appendChild(styleEl);

/* ─────────── FAB (empilé au-dessus des FAB existants) ─────────── */
var fab = E("button", "msup-fab", "🏫 Statistiques UP");
fab.addEventListener("click", openOverlay);
document.body.appendChild(fab);
function fabTick() {
  fab.style.display = "flex";
  var n = 0;
  var se = document.querySelector(".msse-fab");
  if (se && se.style.display === "flex") n++;
  var cr = document.querySelector(".mspcr-fab");
  if (cr && cr.style.display === "flex") n++;
  fab.style.bottom = (18 + 64 * n) + "px";
}
setInterval(fabTick, 1000);
window.addEventListener("hashchange", fabTick);
fabTick();

/* ─────────── overlay ─────────── */
var ov = null;
function openOverlay() {
  if (ov) return;
  ov = E("div", "msup-ov");
  var win = E("div", "msup-win");
  var hd = E("div", "msup-hd");
  hd.appendChild(E("h2", null, "🏫 Statistiques — Unité pédagogique"));
  hd.appendChild(stepsBar());
  var x = E("button", "msup-x", "✕");
  x.addEventListener("click", closeOverlay);
  hd.appendChild(x);
  var bd = E("div", "msup-bd");
  var ft = E("div", "msup-ft");
  win.append(hd, bd, ft);
  ov.appendChild(win);
  ov.addEventListener("click", function (e) { if (e.target === ov) closeOverlay(); });
  document.body.appendChild(ov);
  render(bd, ft);
}
function closeOverlay() { if (ov) { ov.remove(); ov = null; } }
function stepsBar() {
  var s = E("div", "msup-steps");
  [["1", "Unité pédagogique"], ["2", "Écoles & classes"], ["3", "Document"]].forEach(function (p) {
    var e = E("span", "msup-step", p[0] + " · " + p[1]);
    e.dataset.vue = p[0];
    s.appendChild(e);
  });
  return s;
}
function markSteps() {
  if (!ov) return;
  ov.querySelectorAll(".msup-step").forEach(function (e) {
    e.classList.toggle("on", e.dataset.vue === String(ST.vue));
  });
}

/* ─────────── rendu des vues ─────────── */
function render(bd, ft) {
  bd.innerHTML = ""; ft.innerHTML = "";
  markSteps();
  if (ST.vue === 1) viewUp(bd, ft);
  else if (ST.vue === 2) viewClasses(bd, ft);
  else viewDoc(bd, ft);
}
function nav(v) { ST.vue = v; if (ov) render(ov.querySelector(".msup-bd"), ov.querySelector(".msup-ft")); }

/* ─── vue 1 : en-tête de l'unité pédagogique ─── */
var FIELDS = [
  ["ddp",  "Direction départementale (DDENMP du …)"],
  ["circ", "Circonscription scolaire de …"],
  ["up",   "Unité pédagogique (zone) de …"],
  ["an1",  "Année début (ex. 2025)"],
  ["an2",  "Année fin (ex. 2026)"],
  ["etape", "Étape (ex. 1)"],
  ["seuil", "Seuil de réussite en % (défaut 50)"],
  ["lieu", "Fait à …"],
  ["date", "Le …/../20.."],
  ["resp", "Nom du coordonnateur de l'UP"]
];
function viewUp(bd, ft) {
  var p = E("p", "msup-mini", "Renseignez l’en-tête du document officiel de l’unité pédagogique. Ces informations restent sur votre appareil et sont conservées d’une évaluation à l’autre.");
  var gr = E("div", "msup-gr");
  FIELDS.forEach(function (f) {
    var w = E("div", "msup-f");
    w.appendChild(E("label", null, f[1]));
    var i = document.createElement("input");
    i.type = "text";
    i.value = ST.h[f[0]] != null ? ST.h[f[0]] : (f[0] === "seuil" ? 50 : "");
    i.addEventListener("input", function () { ST.h[f[0]] = i.value; save(); });
    w.appendChild(i);
    gr.appendChild(w);
  });
  bd.append(p, gr);
  var b1 = E("button", "msup-bp", "Saisir les écoles et classes →");
  b1.addEventListener("click", function () { nav(2); });
  ft.appendChild(b1);
}

/* ─── vue 2 : écoles + classes par niveau ─── */
function viewClasses(bd, ft) {
  bd.appendChild(ecolesPanel());

  var tabs = E("div", "msup-tabs");
  NIVEAUX.forEach(function (n) {
    var t = E("button", "msup-tab", n.id + " (" + classesDe(n.id).length + ")");
    t.classList.toggle("on", n.id === ST.niveau);
    t.addEventListener("click", function () { ST.niveau = n.id; ST.sel = "SYN"; render(bd, ft); });
    tabs.appendChild(t);
  });
  bd.appendChild(tabs);

  /* puces : classes du niveau + synthèse + ajout */
  var chips = E("div", "msup-chips");
  var syn = E("button", "msup-chip syn", "Σ Synthèse " + ST.niveau + " (" + classesDe(ST.niveau).length + " classes)");
  syn.classList.toggle("on", ST.sel === "SYN");
  syn.addEventListener("click", function () { ST.sel = "SYN"; render(bd, ft); });
  chips.appendChild(syn);
  classesDe(ST.niveau).forEach(function (c) {
    var ch = E("button", "msup-chip", esc(chipLabel(c)));
    ch.dataset.id = c.id;
    ch.classList.toggle("on", ST.sel === c.id);
    ch.addEventListener("click", function () { ST.sel = c.id; render(bd, ft); });
    chips.appendChild(ch);
  });
  var add = E("button", "msup-chip add", "＋ Classe");
  add.addEventListener("click", function () {
    var cls = classesDe(ST.niveau);
    var nom = String.fromCharCode(65 + cls.length);
    var ec = ST.ecoles.length ? 0 : -1;
    var c = newClass(ST.niveau, ec, nom);
    ST.classes.push(c);
    ST.sel = c.id;
    save(); render(bd, ft);
  });
  chips.appendChild(add);
  bd.appendChild(chips);

  if (ST.sel === "SYN" || !classeDe(ST.sel)) {
    ST.sel = "SYN";
    synView(bd);
  } else {
    classView(bd, classeDe(ST.sel));
  }

  bd.appendChild(E("p", "msup-mini", "« Ont atteint le seuil » : calcul automatique = ayant composé − n’ont pas atteint (saisissez 0 si tous ont atteint le seuil). La synthèse du niveau additionne automatiquement toutes les classes de l’UP ; le document ajoute la répartition par école. Rangée rosée : effectif incohérent."));

  var b0 = E("button", "msup-bs", "← En-tête");
  b0.addEventListener("click", function () { nav(1); });
  var b1 = E("button", "msup-bp", "Générer le document →");
  b1.addEventListener("click", function () { nav(3); });
  ft.append(b0, b1);
}
function ecolesPanel() {
  var d = E("details", "msup-eco");
  d.open = ST.ecoles.length < 2;
  var s = E("summary", null, "Écoles de l’unité pédagogique (" + ST.ecoles.length + ")");
  d.appendChild(s);
  ST.ecoles.forEach(function (nom, i) {
    var row = E("div", "row");
    var i2 = document.createElement("input");
    i2.type = "text";
    i2.value = nom;
    i2.addEventListener("input", function () { ST.ecoles[i] = i2.value; save(); });
    var del = E("button", "msup-del", "✕ Retirer");
    del.addEventListener("click", function () {
      var used = ST.classes.filter(function (c) { return c.ec === i; }).length;
      if (used && !confirm("Cette école a " + used + " classe(s) rattachée(s). Les détacher (elles resteront « sans école ») ?")) return;
      ST.classes.forEach(function (c) {
        if (c.ec === i) c.ec = -1;
        else if (c.ec > i) c.ec = c.ec - 1;
      });
      ST.ecoles.splice(i, 1);
      save(); if (ov) render(ov.querySelector(".msup-bd"), ov.querySelector(".msup-ft"));
    });
    row.append(i2, del);
    d.appendChild(row);
  });
  var row = E("div", "row");
  var ni = document.createElement("input");
  ni.type = "text";
  ni.placeholder = "Nom de la nouvelle école (ex. EPP Akpakpa)";
  var nb = E("button", "msup-kip", "＋ Ajouter l’école");
  nb.addEventListener("click", function () {
    var v = ni.value.trim() || ("École " + (ST.ecoles.length + 1));
    ST.ecoles.push(v);
    ni.value = "";
    save(); if (ov) render(ov.querySelector(".msup-bd"), ov.querySelector(".msup-ft"));
  });
  row.append(ni, nb);
  d.appendChild(row);
  return d;
}
/* synthèse lecture seule du niveau courant */
function synView(bd) {
  var cls = classesDe(ST.niveau);
  if (!cls.length) {
    bd.appendChild(E("div", "msup-empty", "Aucune classe de " + ST.niveau + " pour l’instant. Cliquez sur « ＋ Classe » pour en créer une (rattachée à une école de l’UP)."));
    return;
  }
  var eco = {};
  cls.forEach(function (c) { eco[c.ec >= 0 ? c.ec : "—"] = 1; });
  bd.appendChild(E("p", "msup-mini", "Synthèse du niveau " + ST.niveau + " : " + cls.length + " classe(s) · " + Object.keys(eco).length + " école(s) représentée(s). Sommes automatiques des relevés de chaque classe — cliquez sur une classe pour la saisir ou la corriger."));
  bd.appendChild(synTable(ST.niveau));
}
function synTable(niv) {
  var k = niveauDe(niv);
  var wrap = E("div", "msup-tblwrap");
  var t = E("table", "msup-t");
  var r1 = E("tr");
  r1.innerHTML = "<th rowspan='2'>ÉPREUVES</th><th colspan='3'>INSCRITS</th><th colspan='3'>ONT COMPOSÉ</th>" +
    "<th colspan='3'>N’ONT PAS ATTEINT LE SEUIL</th><th colspan='3'>ONT ATTEINT LE SEUIL</th><th colspan='3'>% RÉUSSITE</th>" +
    "<th colspan='2'>À RENFORCER</th><th rowspan='2'>OBS</th>";
  var r2 = E("tr");
  r2.innerHTML = "<th>G</th><th>F</th><th>T</th>".repeat(5) + "<th>Maths</th><th>Français</th>";
  var thead = E("thead"); thead.append(r1, r2);
  var tbody = E("tbody");
  k.epreuves.forEach(function (ep) {
    var r = aggRow(niv, ep);
    var c = rowCalc(r);
    var tr = E("tr");
    if (rowWarn(r)) tr.className = "warn";
    tr.appendChild(E("td", "ep", esc(ep)));
    tr.appendChild(E("td", null, r.gi || "·"));
    tr.appendChild(E("td", null, r.fi || "·"));
    tr.appendChild(E("td", "auto", c.ti || "·"));
    tr.appendChild(E("td", null, r.gc || "·"));
    tr.appendChild(E("td", null, r.fc || "·"));
    tr.appendChild(E("td", "auto", c.tc || "·"));
    tr.appendChild(E("td", null, r.gn || "·"));
    tr.appendChild(E("td", null, r.fn || "·"));
    tr.appendChild(E("td", "auto", c.tn || "·"));
    tr.appendChild(E("td", "auto att", c.tg || "·"));
    tr.appendChild(E("td", "auto att", c.tf || "·"));
    tr.appendChild(E("td", "auto att", c.ta || "·"));
    tr.appendChild(E("td", "auto", c.pg || "·"));
    tr.appendChild(E("td", "auto", c.pf || "·"));
    tr.appendChild(E("td", "auto", c.pt || "·"));
    tr.appendChild(E("td", null, r.rm || "·"));
    tr.appendChild(E("td", null, r.rf || "·"));
    tr.appendChild(E("td", null, esc(r.obs) || "·"));
    tbody.appendChild(tr);
  });
  t.append(thead, tbody);
  wrap.appendChild(t);
  return wrap;
}
/* saisie d'une classe */
function classView(bd, cl) {
  var set = E("div", "msup-set");
  var w1 = E("div");
  w1.appendChild(E("label", null, "École"));
  var sel = document.createElement("select");
  ST.ecoles.forEach(function (nom, i) {
    var o = document.createElement("option");
    o.value = i; o.textContent = nom;
    sel.appendChild(o);
  });
  var oSans = document.createElement("option");
  oSans.value = "-1"; oSans.textContent = "— sans école —";
  sel.appendChild(oSans);
  sel.value = String(cl.ec);
  sel.addEventListener("change", function () { cl.ec = parseInt(sel.value, 10); save(); });
  w1.appendChild(sel);
  var w2 = E("div");
  w2.appendChild(E("label", null, "Libellé de la classe"));
  var ni = document.createElement("input");
  ni.type = "text";
  ni.value = cl.nom;
  ni.addEventListener("input", function () { cl.nom = ni.value; save(); });
  w2.appendChild(ni);
  var w3 = E("div");
  var del = E("button", "msup-del", "✕ Supprimer la classe");
  del.addEventListener("click", function () {
    if (!confirm("Supprimer la classe « " + chipLabel(cl) + " » et sa saisie ?")) return;
    ST.classes = ST.classes.filter(function (c) { return c.id !== cl.id; });
    ST.sel = "SYN";
    save(); if (ov) render(ov.querySelector(".msup-bd"), ov.querySelector(".msup-ft"));
  });
  w3.appendChild(del);
  set.append(w1, w2, w3);
  bd.appendChild(set);
  bd.appendChild(classTable(cl));

  var tools = E("div", "msup-tools");
  var k1 = E("button", "msup-kip", "Copier « Inscrits » → « Ont composé »");
  k1.addEventListener("click", function () {
    niveauDe(cl.niv).epreuves.forEach(function (e) { cl.rows[e].gc = cl.rows[e].gi; cl.rows[e].fc = cl.rows[e].fi; });
    save(); if (ov) render(ov.querySelector(".msup-bd"), ov.querySelector(".msup-ft"));
  });
  var k3 = E("button", "msup-kip", "Vider cette classe");
  k3.addEventListener("click", function () {
    niveauDe(cl.niv).epreuves.forEach(function (e) { cl.rows[e] = blankRow(); });
    save(); if (ov) render(ov.querySelector(".msup-bd"), ov.querySelector(".msup-ft"));
  });
  tools.append(k1, k3);
  bd.appendChild(tools);
}
function classTable(cl) {
  var k = niveauDe(cl.niv);
  var wrap = E("div", "msup-tblwrap");
  var t = E("table", "msup-t");
  var r1 = E("tr");
  r1.innerHTML = "<th rowspan='2'>ÉPREUVES</th><th colspan='3'>INSCRITS</th><th colspan='3'>ONT COMPOSÉ</th>" +
    "<th colspan='3'>N’ONT PAS ATTEINT LE SEUIL</th><th colspan='3'>ONT ATTEINT LE SEUIL</th><th colspan='3'>% RÉUSSITE</th>" +
    "<th colspan='2'>À RENFORCER</th><th rowspan='2'>OBS</th>";
  var r2 = E("tr");
  r2.innerHTML = "<th>G</th><th>F</th><th>T</th>".repeat(5) + "<th>Maths</th><th>Français</th>";
  var thead = E("thead"); thead.append(r1, r2);
  var tbody = E("tbody");
  k.epreuves.forEach(function (ep) {
    var r = cl.rows[ep];
    var tr = E("tr");
    if (rowWarn(r)) tr.className = "warn";
    tr.appendChild(E("td", "ep", esc(ep)));
    tr.appendChild(inp("gi", cl, ep)); tr.appendChild(inp("fi", cl, ep));
    tr.appendChild(E("td", "auto", rowCalc(r).ti));
    tr.appendChild(inp("gc", cl, ep)); tr.appendChild(inp("fc", cl, ep));
    var c = rowCalc(r);
    tr.appendChild(E("td", "auto", c.tc));
    tr.appendChild(inp("gn", cl, ep)); tr.appendChild(inp("fn", cl, ep));
    tr.appendChild(E("td", "auto", c.tn));
    tr.appendChild(E("td", "auto att", c.tg));
    tr.appendChild(E("td", "auto att", c.tf));
    tr.appendChild(E("td", "auto att", c.ta));
    tr.appendChild(E("td", "auto", c.pg));
    tr.appendChild(E("td", "auto", c.pf));
    tr.appendChild(E("td", "auto", c.pt));
    tr.appendChild(inp("rm", cl, ep)); tr.appendChild(inp("rf", cl, ep));
    tr.appendChild(inp("obs", cl, ep, true));
    tbody.appendChild(tr);
  });
  t.append(thead, tbody);
  wrap.appendChild(t);
  return wrap;
}
function inp(field, cl, ep, text) {
  var td = document.createElement("td");
  var i = document.createElement("input");
  i.type = text ? "text" : "number";
  if (!text) { i.min = "0"; i.max = "999"; }
  i.value = cl.rows[ep][field] || "";
  i.addEventListener("input", function () {
    cl.rows[ep][field] = i.value;
    save();
    refreshRow(td, cl, ep);
  });
  td.appendChild(i);
  return td;
}
function refreshRow(td, cl, ep) {
  var tr = td.closest("tr");
  if (!tr || !ov) return;
  var r = cl.rows[ep];
  var c = rowCalc(r);
  var autos = tr.querySelectorAll("td.auto");
  if (autos.length >= 9) {
    autos[0].textContent = c.ti; autos[1].textContent = c.tc;
    autos[2].textContent = c.tn;
    autos[3].textContent = c.tg; autos[4].textContent = c.tf; autos[5].textContent = c.ta;
    autos[6].textContent = c.pg; autos[7].textContent = c.pf; autos[8].textContent = c.pt;
  }
  tr.classList.toggle("warn", rowWarn(r));
}

/* ─────────── vue 3 : document officiel ─────────── */
function viewDoc(bd, ft) {
  var doc = buildDoc();
  var holder = E("div");
  holder.appendChild(doc);
  bd.appendChild(holder);
  var b0 = E("button", "msup-bs", "← Classes");
  b0.addEventListener("click", function () { nav(2); });
  var bp = E("button", "msup-bp", "🖨️ Imprimer / PDF");
  bp.addEventListener("click", doPrint);
  var bj = E("button", "msup-bs", "⇩ Exporter (JSON)");
  bj.addEventListener("click", exportJson);
  var bi = E("button", "msup-bs", "⇧ Importer");
  bi.addEventListener("click", importJson);
  ft.append(b0, bp, bj, bi);
}
function dashOr(v) { return has(v) ? esc(v) : "<span class='msup-dot'>…....</span>"; }
function dashN(v) { return has(v) ? esc(v) : "<span class='msup-dot'>…</span>"; }
function docHeader() {
  var h = ST.h;
  var an = (has(h.an1) || has(h.an2)) ? esc(h.an1) + " - " + esc(h.an2) : "20.... - 20....";
  var d = E("div", "msup-dh");
  d.innerHTML =
    "<div class='a'>Direction départementale des enseignements maternel et primaire du " +
      dashOr(h.ddp) + "</div>" +
    "<div class='b'>*******-*******</div>" +
    "<div class='c'><span>Circonscription scolaire de " + dashOr(h.circ) + "</span>" +
      "<span>UNITÉ PÉDAGOGIQUE : " + dashOr(h.up) + "</span></div>" +
    "<div class='t'>SYNTHÈSE DE L’ÉVALUATION CERTIFICATIVE — ÉTAPE " + dashOr(h.etape) + "</div>" +
    "<div class='b' style='font-size:14px'>" + an + "</div>" +
    "<div class='b'>Synthèse des écoles de la zone — " +
      (ST.ecoles.length ? esc(ST.ecoles.length) : "…") + " école(s), " +
      esc(ST.classes.length) + " classe(s)</div>";
  return d;
}
function docTable(niv) {
  var k = niveauDe(niv);
  var t = E("table", "msup-d");
  var h1 = "<tr><th rowspan='2'>ÉPREUVES</th><th colspan='3'>INSCRITS</th><th colspan='3'>ONT COMPOSÉ</th>" +
    "<th colspan='3'>N’ONT PAS ATTEINT LE SEUIL DE RÉUSSITE</th><th colspan='3'>ONT ATTEINT LE SEUIL DE RÉUSSITE</th>" +
    "<th colspan='3'>POURCENTAGE DE RÉUSSITE</th><th colspan='2'>À RENFORCER</th><th rowspan='2'>OBS</th></tr>" +
    "<tr>" + "<th>G</th><th>F</th><th>T</th>".repeat(5) + "<th>MATHS</th><th>FRANÇAIS</th></tr>";
  var rows = "";
  k.epreuves.forEach(function (ep) {
    var r = aggRow(niv, ep);
    var c = rowCalc(r);
    var p = function (x) { return x === "—" ? "—" : (has(x) ? esc(x) : "<span class='msup-dot'>…</span>"); };
    rows += "<tr><td class='ep'>" + esc(ep) + "</td>" +
      "<td class='v'>" + dashN(r.gi) + "</td><td class='v'>" + dashN(r.fi) + "</td><td class='v'>" + dashN(c.ti) + "</td>" +
      "<td class='v'>" + dashN(r.gc) + "</td><td class='v'>" + dashN(r.fc) + "</td><td class='v'>" + dashN(c.tc) + "</td>" +
      "<td class='v'>" + dashN(r.gn) + "</td><td class='v'>" + dashN(r.fn) + "</td><td class='v'>" + dashN(c.tn) + "</td>" +
      "<td class='v'>" + dashN(c.tg) + "</td><td class='v'>" + dashN(c.tf) + "</td><td class='v'>" + dashN(c.ta) + "</td>" +
      "<td class='v'>" + p(c.pg) + "</td><td class='v'>" + p(c.pf) + "</td><td class='v'>" + p(c.pt) + "</td>" +
      "<td class='v'>" + dashN(r.rm) + "</td><td class='v'>" + dashN(r.rf) + "</td>" +
      "<td class='o'>" + dashOr(r.obs) + "</td></tr>";
  });
  t.innerHTML = h1 + rows;
  return t;
}
/* répartition par école (et par niveau) */
function docEcoles() {
  var t = E("table", "msup-d");
  t.innerHTML = "<tr><th rowspan='2'>ÉCOLES DE L’UNITÉ PÉDAGOGIQUE</th><th rowspan='2'>NIVEAU</th>" +
    "<th colspan='3'>INSCRITS</th><th>ONT COMPOSÉ</th><th>ONT ATTEINT LE SEUIL</th><th rowspan='2'>% RÉUSSITE</th></tr>" +
    "<tr><th>G</th><th>F</th><th>T</th><th>T</th><th>T</th></tr>";
  var body = "";
  var rowsTotal = 0;
  ST.ecoles.forEach(function (nom, i) {
    var sub = [];
    NIVEAUX.forEach(function (n) {
      var s = ecoleNiveauStat(i, n.id);
      if (s.any || s.comp) sub.push({ n: n.id, s: s });
    });
    if (!sub.length) return;
    sub.forEach(function (x, j) {
      body += "<tr>" +
        (j === 0 ? "<td class='eco' rowspan='" + sub.length + "'>" + esc(nom) + "</td>" : "") +
        "<td>" + x.n + "</td>" +
        "<td class='v'>" + (x.s.g || "…") + "</td><td class='v'>" + (x.s.f || "…") + "</td><td class='v'>" + (x.s.t || "…") + "</td>" +
        "<td class='v'>" + (x.s.comp || "…") + "</td><td class='v'>" + (x.s.adm || "…") + "</td>" +
        "<td class='v'>" + x.s.pc + "</td></tr>";
      rowsTotal++;
    });
  });
  var sans = ST.classes.filter(function (c) { return c.ec === -1; });
  if (sans.length) {
    var sub2 = [];
    NIVEAUX.forEach(function (n) {
      var s = ecoleNiveauStat(-1, n.id);
      if (s.any || s.comp) sub2.push({ n: n.id, s: s });
    });
    sub2.forEach(function (x, j) {
      body += "<tr>" +
        (j === 0 ? "<td class='eco' rowspan='" + sub2.length + "'>Classes non rattachées</td>" : "") +
        "<td>" + x.n + "</td>" +
        "<td class='v'>" + (x.s.g || "…") + "</td><td class='v'>" + (x.s.f || "…") + "</td><td class='v'>" + (x.s.t || "…") + "</td>" +
        "<td class='v'>" + (x.s.comp || "…") + "</td><td class='v'>" + (x.s.adm || "…") + "</td>" +
        "<td class='v'>" + x.s.pc + "</td></tr>";
      rowsTotal++;
    });
  }
  if (!rowsTotal) {
    body = "<tr><td class='eco' colspan='8'>Aucune saisie pour l’instant — renseignez au moins une classe (étape 2).</td></tr>";
  }
  t.innerHTML += body;
  return t;
}
function buildDoc() {
  var doc = E("div", "msup-doc");
  var first = true;
  NIVEAUX.forEach(function (n) {
    if (!classesDe(n.id).length) return;
    var page = E("div", "msup-page");
    if (first) { page.appendChild(docHeader()); first = false; }
    var eco = {};
    classesDe(n.id).forEach(function (c) { eco[c.ec >= 0 ? c.ec : "—"] = 1; });
    page.appendChild(E("div", "msup-cl",
      "CLASSE : " + n.id + " — SYNTHÈSE DES " + classesDe(n.id).length + " CLASSES DE L’UNITÉ PÉDAGOGIQUE (" +
      Object.keys(eco).length + " école(s))"));
    page.appendChild(docTable(n.id));
    if (!first || classesDe(NIVEAUX[0].id).length === 0) { /* note placée plus bas */ }
    page.appendChild(E("div", "msup-foot", "Master Soutien Pédagogique"));
    doc.appendChild(page);
  });
  /* note de calcul sur la première page rendue */
  var p0 = doc.querySelector(".msup-page");
  if (p0) {
    var note = E("div", "msup-mini",
      "Seuil de réussite retenu : " + esc(ST.h.seuil || 50) + "% · admis (ont atteint le seuil) = ayant composé − n’ayant pas atteint le seuil · pourcentage = admis ÷ ayant composé · synthèse = sommes des relevés de chaque classe de l’UP.");
    p0.insertBefore(note, p0.querySelector(".msup-foot"));
  }
  /* page répartition par école */
  var pe = E("div", "msup-page");
  pe.appendChild(E("div", "msup-cl", "RÉPARTITION PAR ÉCOLE DE L’UNITÉ PÉDAGOGIQUE"));
  pe.appendChild(docEcoles());
  pe.appendChild(E("p", "msup-mini", "Inscrits : effectifs par classe (maximum des épreuves). « Ont composé » et « ont atteint le seuil » : sommes sur les épreuves des classes de l’école ; % de réussite = atteints ÷ composés."));
  pe.appendChild(E("div", "msup-foot", "Master Soutien Pédagogique"));
  doc.appendChild(pe);
  /* signatures */
  var last = E("div", "msup-page");
  var sig = E("div", "msup-sign");
  sig.innerHTML = "<span></span><span style='text-align:center'>FAIT À " + dashOr(ST.h.lieu).toUpperCase() +
    "<br>LE " + dashOr(ST.h.date) + "</span><span style='text-align:center'>LE COORDONNATEUR DE L’UNITÉ PÉDAGOGIQUE<br><br>" +
    esc(ST.h.resp || "") + "</span>";
  last.appendChild(sig);
  last.appendChild(E("div", "msup-foot", "Master Soutien Pédagogique"));
  doc.appendChild(last);
  return doc;
}
function doPrint() {
  var doc = ov && ov.querySelector(".msup-doc");
  if (!doc) return;
  var holder = E("div", "msup-print");
  holder.appendChild(doc.cloneNode(true));
  document.body.classList.add("msup-printing");
  document.body.appendChild(holder);
  var done = function () {
    document.body.classList.remove("msup-printing");
    holder.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  setTimeout(function () { try { window.print(); } catch (e) {} setTimeout(done, 1500); }, 60);
}
function exportJson() {
  var blob = new Blob([JSON.stringify(
    { h: ST.h, ecoles: ST.ecoles, classes: ST.classes, seq: ST.seq }, null, 1)],
    { type: "application/json" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "stats-up-etape-" + (ST.h.etape || "") + ".json";
  a.click();
}
function importJson() {
  var i = document.createElement("input");
  i.type = "file"; i.accept = "application/json,.json";
  i.addEventListener("change", function () {
    var f = i.files && i.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var d = JSON.parse(rd.result);
        if (d && d.h) ST.h = Object.assign({}, ST.h, d.h);
        if (d && Array.isArray(d.ecoles)) ST.ecoles = d.ecoles.map(String);
        if (d && Array.isArray(d.classes)) ST.classes = sanitizeClasses(d.classes);
        if (d && d.seq) ST.seq = num(d.seq) || (ST.classes.length + 1);
        save();
        if (ov) render(ov.querySelector(".msup-bd"), ov.querySelector(".msup-ft"));
      } catch (e) { alert("Fichier illisible : " + e.message); }
    };
    rd.readAsText(f);
  });
  i.click();
}

/* API publique (tests) */
window.MSPStatsUpUI = {
  open: openOverlay, close: closeOverlay, nav: nav,
  state: ST, rowCalc: rowCalc, aggRow: aggRow, aggRows: aggRows,
  ecoleNiveauStat: ecoleNiveauStat, buildDoc: buildDoc
};
})();
