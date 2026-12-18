/* ═══════════════════════════════════════════════════════════════════════
   MASTER SOUTIEN PÉDAGOGIQUE — Section « Statistiques niveau école »
   Synthèse de l'évaluation certificative (modèle officiel, une table par
   classe CI → CM2) : effectifs G/F par épreuve, seuil de réussite,
   pourcentages, à renforcer, observations — puis génération du document
   officiel imprimable (A4 paysage).
   Autonome (DOM pur). Données conservées sur l'appareil (localStorage).
   ═══════════════════════════════════════════════════════════════════════ */
;(function () {
"use strict";
if (window.__MSP_STATS_ECOLE__) { return; }
window.__MSP_STATS_ECOLE__ = true;

/* ─────────── modèle (relevé sur le formulaire officiel) ─────────── */
var EPREUVES_A = ["CE", "CO", "EE", "EST", "ES", "EA/ORAL", "MATHS",
                  "DICTEE", "EA/DESSIN/COUTURE", "EPS"];   /* CI, CP */
var EPREUVES_B = ["CE", "EE", "EST", "ES", "EA/ORAL", "MATHS",
                  "DICTEE", "EA/DESSIN/COUTURE", "EPS"];   /* CE1 → CM2 */
var CLASSES = [
  { id: "CI",  epreuves: EPREUVES_A },
  { id: "CP",  epreuves: EPREUVES_A },
  { id: "CE1", epreuves: EPREUVES_B },
  { id: "CE2", epreuves: EPREUVES_B },
  { id: "CM1", epreuves: EPREUVES_B },
  { id: "CM2", epreuves: EPREUVES_B }
];
var SAVE_KEY = "MSP_STATS_ECOLE_V1";
var CSS_A = "#006b4f", CSS_A2 = "#0d946a";

/* ─────────── état ─────────── */
var ST = { h: {}, c: {}, vue: 1, classe: "CI" };
CLASSES.forEach(function (k) {
  ST.c[k.id] = { rows: {} };
  k.epreuves.forEach(function (e) { ST.c[k.id].rows[e] = blankRow(); });
});
function blankRow() {
  return { gi: "", fi: "", gc: "", fc: "", gn: "", fn: "",
           go: "", fo: "", rm: "", rf: "", obs: "" };
}
function load() {
  try {
    var raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    var d = JSON.parse(raw);
    if (d && d.h) ST.h = d.h;
    if (d && d.c) CLASSES.forEach(function (k) {
      var src = d.c[k.id] && d.c[k.id].rows;
      if (!src) return;
      k.epreuves.forEach(function (e) {
        if (src[e]) ST.c[k.id].rows[e] = Object.assign(blankRow(), src[e]);
      });
    });
  } catch (e) { /* données illisibles : repartir à blanc */ }
}
/* Migration des anciennes saisies : les « ont atteint » étaient saisis à la
   main — on en déduit les « n'ont pas atteint » (composé − atteint) pour
   respecter le nouveau mode de calcul automatique. */
function migrate() {
  CLASSES.forEach(function (k) {
    k.epreuves.forEach(function (e) {
      var r = ST.c[k.id].rows[e];
      if (!has(r.gn) && has(r.go) && has(r.gc)) r.gn = String(Math.max(0, num(r.gc) - num(r.go)));
      if (!has(r.fn) && has(r.fo) && has(r.fc)) r.fn = String(Math.max(0, num(r.fc) - num(r.fo)));
    });
  });
}
load();
migrate();
var saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(function () {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ h: ST.h, c: ST.c })); }
    catch (e) { /* stockage plein : ignoré */ }
  }, 250);
}

/* ─────────── calculs ─────────── */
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

/* ─────────── utilitaires DOM ─────────── */
function E(tag, cls, html) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
var CSS_TXT = [
  ".msse-fab{position:fixed;right:18px;bottom:18px;z-index:60;display:none;align-items:center;gap:8px;",
  "background:#0f4c81;color:#fff;border:none;border-radius:28px;padding:13px 20px;font-size:15px;",
  "font-weight:600;box-shadow:0 6px 20px rgba(4,30,60,.35);cursor:pointer;font-family:inherit;}",
  ".msse-fab:hover{background:#155e9e}",
  ".msse-ov{position:fixed;inset:0;z-index:70;background:rgba(8,20,30,.55);display:flex;align-items:flex-end;justify-content:center;}",
  ".msse-win{background:#f6faf8;width:100%;max-width:1180px;max-height:96vh;display:flex;flex-direction:column;",
  "border-radius:16px 16px 0 0;box-shadow:0 -8px 40px rgba(0,0,0,.4);font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#15201b;}",
  "@media(min-width:800px){.msse-ov{align-items:center}.msse-win{border-radius:16px;max-height:92vh}}",
  ".msse-hd{display:flex;align-items:center;gap:12px;padding:14px 18px;background:#0f4c81;color:#fff;flex-wrap:wrap;}",
  ".msse-hd h2{font-size:17px;margin:0;font-weight:700;flex:1;min-width:220px;}",
  ".msse-steps{display:flex;gap:6px;flex-wrap:wrap}",
  ".msse-step{font-size:11.5px;padding:4px 10px;border-radius:12px;background:rgba(255,255,255,.18);opacity:.6}",
  ".msse-step.on{background:#fff;color:#0f4c81;font-weight:700;opacity:1}",
  ".msse-x{background:rgba(255,255,255,.15);border:none;color:#fff;font-size:18px;width:34px;height:34px;border-radius:50%;cursor:pointer}",
  ".msse-bd{overflow-y:auto;padding:18px;flex:1}",
  ".msse-ft{display:flex;gap:10px;padding:12px 18px;border-top:1px solid #d3e2dc;flex-wrap:wrap;background:#fff}",
  ".msse-bp{background:" + CSS_A + ";color:#fff;border:none;border-radius:10px;padding:11px 18px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit}",
  ".msse-bp:hover{background:" + CSS_A2 + "}",
  ".msse-bs{background:#fff;color:" + CSS_A + ";border:1px solid " + CSS_A + ";border-radius:10px;padding:11px 16px;font-size:13.5px;cursor:pointer;font-family:inherit}",
  ".msse-bs:hover{background:#e8f3ef}",
  ".msse-gr{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px;margin-bottom:8px}",
  ".msse-f label{display:block;font-size:11.5px;font-weight:700;color:#41544c;margin:0 0 4px;text-transform:uppercase;letter-spacing:.02em}",
  ".msse-f input{width:100%;box-sizing:border-box;border:1px solid #c9d6d1;border-radius:8px;padding:9px 10px;font-size:14px;font-family:inherit;background:#fff}",
  ".msse-f input:focus{outline:2px solid " + CSS_A2 + ";border-color:" + CSS_A2 + "}",
  ".msse-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px}",
  ".msse-tab{border:1px solid #c9d6d1;background:#fff;border-radius:9px;padding:8px 14px;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit;color:#41544c}",
  ".msse-tab.on{background:" + CSS_A + ";color:#fff;border-color:" + CSS_A + "}",
  ".msse-tblwrap{overflow-x:auto;border:1px solid #d3e0da;border-radius:10px;background:#fff}",
  "table.msse-t{border-collapse:collapse;width:100%;min-width:880px;font-size:12.5px}",
  "table.msse-t th,table.msse-t td{border:1px solid #d7e2dd;padding:5px 6px;text-align:center;vertical-align:middle}",
  "table.msse-t th{background:#eef5f2;font-weight:700;font-size:10.5px;text-transform:uppercase;letter-spacing:.02em}",
  "table.msse-t td.ep{text-align:left;font-weight:700;white-space:nowrap;background:#f7faf8}",
  "table.msse-t input[type=number]{width:46px;border:1px solid #ccd8d3;border-radius:6px;padding:4px 3px;font-size:12.5px;text-align:center;font-family:inherit}",
  "table.msse-t input[type=text]{width:100%;box-sizing:border-box;border:1px solid #ccd8d3;border-radius:6px;padding:4px 5px;font-size:12px;font-family:inherit}",
  "table.msse-t .auto{background:#f2f7f4;font-weight:700;color:#1d4c3b}",
  "table.msse-t td.att{background:#e9f7ef;color:#14532d}",
  "table.msse-t tr.warn td{background:#fff3f0}",
  ".msse-mini{font-size:11px;color:#5c6f66;margin:8px 2px}",
  ".msse-tools{display:flex;gap:8px;flex-wrap:wrap;margin:10px 2px 0}",
  ".msse-kip{border:1px solid #c9d6d1;background:#fff;border-radius:8px;padding:6px 11px;font-size:12px;cursor:pointer;font-family:inherit;color:#33473e}",
  ".msse-kip:hover{background:#eef5f2}",
  /* ── document officiel (aperçu écran + impression A4 paysage) ── */
  ".msse-doc{background:#fff;margin:0 auto;box-shadow:0 2px 18px rgba(0,0,0,.18);width:1100px;max-width:100%;}",
  ".msse-page{padding:26px 30px;box-sizing:border-box;position:relative;min-height:740px;display:flex;flex-direction:column}",
  ".msse-page+.msse-page{page-break-before:always;border-top:6px solid #e3e9e6;margin-top:14px}",
  ".msse-dh{text-align:center;font-family:'Times New Roman',Georgia,serif;color:#111;line-height:1.35}",
  ".msse-dh .a{font-size:15px;font-weight:700;text-transform:uppercase}",
  ".msse-dh .b{font-size:12px;margin:2px 0}",
  ".msse-dh .c{display:flex;justify-content:space-between;font-size:12.5px;margin:6px 0 2px}",
  ".msse-dh .t{font-size:15px;font-weight:700;margin:10px 0 2px}",
  ".msse-cl{font-family:'Times New Roman',Georgia,serif;font-size:14px;font-weight:700;margin:12px 0 4px}",
  "table.msse-d{border-collapse:collapse;width:100%;font-family:'Times New Roman',Georgia,serif;font-size:11px}",
  "table.msse-d th,table.msse-d td{border:1px solid #222;padding:3px 2px;text-align:center;min-height:16px}",
  "table.msse-d th{font-weight:700;text-transform:uppercase;font-size:9.5px;line-height:1.15}",
  "table.msse-d td.ep{text-align:left;font-weight:700;white-space:nowrap;padding-left:6px}",
  "table.msse-d .v{min-width:26px}",
  "table.msse-d .o{min-width:70px}",
  ".msse-dot{color:#9aa5a0;letter-spacing:1px}",
  ".msse-sign{font-family:'Times New Roman',Georgia,serif;font-size:13px;margin-top:auto;padding-top:26px;display:flex;justify-content:space-between;align-items:flex-end}",
  ".msse-foot{font-family:'Times New Roman',Georgia,serif;font-size:10.5px;color:#555;text-align:center;margin-top:10px}",
  "@media print{",
  "body.msse-printing>*:not(.msse-print){display:none!important}",
  ".msse-print{position:absolute;inset:0;background:#fff}",
  ".msse-print .msse-doc{box-shadow:none;width:100%;margin:0}",
  ".msse-print .msse-page{min-height:0;padding:4mm 3mm}",
  ".msse-print .msse-page+.msse-page{border-top:none;margin-top:0}",
  "}",
  "@page{size:A4 landscape;margin:7mm}"
];
var styleEl = document.createElement("style");
styleEl.textContent = CSS_TXT.join("");
document.head.appendChild(styleEl);

/* ─────────── FAB ─────────── */
var fab = E("button", "msse-fab", "📊 Statistiques école");
fab.addEventListener("click", openOverlay);
document.body.appendChild(fab);
function fabTick() {
  fab.style.display = "flex";
  var cr = document.querySelector(".mspcr-fab");
  var crOn = cr && cr.style.display === "flex";
  fab.style.bottom = crOn ? "82px" : "18px";
}
setInterval(fabTick, 1000);
window.addEventListener("hashchange", fabTick);
fabTick();

/* ─────────── overlay ─────────── */
var ov = null;
function openOverlay() {
  if (ov) return;
  ov = E("div", "msse-ov");
  var win = E("div", "msse-win");
  var hd = E("div", "msse-hd");
  hd.appendChild(E("h2", null, "📊 Statistiques niveau école"));
  hd.appendChild(stepsBar());
  var x = E("button", "msse-x", "✕");
  x.addEventListener("click", closeOverlay);
  hd.appendChild(x);
  var bd = E("div", "msse-bd");
  var ft = E("div", "msse-ft");
  win.append(hd, bd, ft);
  ov.appendChild(win);
  ov.addEventListener("click", function (e) { if (e.target === ov) closeOverlay(); });
  document.body.appendChild(ov);
  render(bd, ft);
}
function closeOverlay() { if (ov) { ov.remove(); ov = null; } }
function stepsBar() {
  var s = E("div", "msse-steps");
  [["1", "Établissement"], ["2", "Classes"], ["3", "Document"]].forEach(function (p) {
    var e = E("span", "msse-step", p[0] + " · " + p[1]);
    e.dataset.vue = p[0];
    s.appendChild(e);
  });
  return s;
}
function markSteps() {
  if (!ov) return;
  ov.querySelectorAll(".msse-step").forEach(function (e) {
    e.classList.toggle("on", e.dataset.vue === String(ST.vue));
  });
}

/* ─────────── rendu des vues ─────────── */
function render(bd, ft) {
  bd.innerHTML = ""; ft.innerHTML = "";
  markSteps();
  if (ST.vue === 1) viewEtab(bd, ft);
  else if (ST.vue === 2) viewClasses(bd, ft);
  else viewDoc(bd, ft);
}
function nav(v) { ST.vue = v; if (ov) render(ov.querySelector(".msse-bd"), ov.querySelector(".msse-ft")); }

var FIELDS = [
  ["ddp",  "Direction départementale (DDENMP du …)"],
  ["circ", "Circonscription scolaire de …"],
  ["epp",  "EPP / CSP"],
  ["an1",  "Année début (ex. 2025)"],
  ["an2",  "Année fin (ex. 2026)"],
  ["etape", "Étape (ex. 1)"],
  ["seuil", "Seuil de réussite en % (défaut 50)"],
  ["lieu", "Fait à …"],
  ["date", "Le …/../20.."],
  ["dir",  "Nom du directeur / directrice"]
];
function viewEtab(bd, ft) {
  var p = E("p", "msse-mini", "Renseignez l’en-tête du document officiel. Ces informations restent sur votre appareil et sont conservées d’une évaluation à l’autre.");
  var gr = E("div", "msse-gr");
  FIELDS.forEach(function (f) {
    var w = E("div", "msse-f");
    w.appendChild(E("label", null, f[1]));
    var i = document.createElement("input");
    i.type = "text";
    i.value = ST.h[f[0]] != null ? ST.h[f[0]] : (f[0] === "seuil" ? 50 : "");
    i.addEventListener("input", function () { ST.h[f[0]] = i.value; save(); });
    w.appendChild(i);
    gr.appendChild(w);
  });
  bd.append(p, gr);
  var b1 = E("button", "msse-bp", "Saisir les classes →");
  b1.addEventListener("click", function () { nav(2); });
  ft.appendChild(b1);
}

function viewClasses(bd, ft) {
  var tabs = E("div", "msse-tabs");
  CLASSES.forEach(function (k) {
    var t = E("button", "msse-tab", k.id);
    t.classList.toggle("on", k.id === ST.classe);
    t.addEventListener("click", function () { ST.classe = k.id; render(bd, ft); });
    tabs.appendChild(t);
  });
  bd.appendChild(tabs);
  bd.appendChild(classTable(ST.classe));
  var tools = E("div", "msse-tools");
  var k1 = E("button", "msse-kip", "Copier « Inscrits » → « Ont composé »");
  k1.addEventListener("click", function () { applyClass(function (r) { r.gc = r.gi; r.fc = r.fi; }); });
  var k3 = E("button", "msse-kip", "Vider cette classe");
  k3.addEventListener("click", function () {
    var k = classeDe(ST.classe);
    k.epreuves.forEach(function (e) { ST.c[ST.classe].rows[e] = blankRow(); });
    save(); render(bd, ft);
  });
  tools.append(k1, k3);
  bd.append(tools);
  var m = E("p", "msse-mini", "« Ont atteint le seuil » : calcul automatique = ayant composé − n’ont pas atteint (saisissez 0 si tous ont atteint le seuil). Colonnes T et % de réussite : automatiques (taux = admis ÷ ayant composé). « À renforcer » : effectifs d’élèves à consolider en Maths et en Français. Rangée rosée : effectif incohérent (non-atteints ou composés supérieurs aux inscrits/composés).");
  bd.appendChild(m);
  var b0 = E("button", "msse-bs", "← En-tête");
  b0.addEventListener("click", function () { nav(1); });
  var b1 = E("button", "msse-bp", "Générer le document →");
  b1.addEventListener("click", function () { nav(3); });
  ft.append(b0, b1);
}
function classeDe(id) { return CLASSES.filter(function (k) { return k.id === id; })[0]; }
function applyClass(fn) {
  var k = classeDe(ST.classe);
  k.epreuves.forEach(function (e) { fn(ST.c[ST.classe].rows[e]); });
  save();
  if (ov) render(ov.querySelector(".msse-bd"), ov.querySelector(".msse-ft"));
}
function classTable(id) {
  var k = classeDe(id);
  var wrap = E("div", "msse-tblwrap");
  var t = E("table", "msse-t");
  var r1 = E("tr");
  r1.innerHTML = "<th rowspan='2'>ÉPREUVES</th><th colspan='3'>INSCRITS</th><th colspan='3'>ONT COMPOSÉ</th>" +
    "<th colspan='3'>N’ONT PAS ATTEINT LE SEUIL</th><th colspan='3'>ONT ATTEINT LE SEUIL</th><th colspan='3'>% RÉUSSITE</th>" +
    "<th colspan='2'>À RENFORCER</th><th rowspan='2'>OBS</th>";
  var r2 = E("tr");
  r2.innerHTML = "<th>G</th><th>F</th><th>T</th>".repeat(5) + "<th>Maths</th><th>Français</th>";
  var thead = E("thead"); thead.append(r1, r2);
  var tbody = E("tbody");
  k.epreuves.forEach(function (ep) {
    var r = ST.c[id].rows[ep];
    var tr = E("tr");
    if (rowWarn(r)) tr.className = "warn";
    tr.appendChild(E("td", "ep", esc(ep)));
    [["gi", "g"], ["fi", "g"]].forEach(function (c) { tr.appendChild(inp(c[0], id, ep)); });
    var c = rowCalc(r);
    tr.appendChild(E("td", "auto", c.ti));
    tr.appendChild(inp("gc", id, ep)); tr.appendChild(inp("fc", id, ep));
    tr.appendChild(E("td", "auto", c.tc));
    tr.appendChild(inp("gn", id, ep)); tr.appendChild(inp("fn", id, ep));
    tr.appendChild(E("td", "auto", c.tn));
    tr.appendChild(E("td", "auto att", c.tg)); tr.appendChild(E("td", "auto att", c.tf)); tr.appendChild(E("td", "auto att", c.ta));
    tr.appendChild(E("td", "auto", c.pg)); tr.appendChild(E("td", "auto", c.pf)); tr.appendChild(E("td", "auto", c.pt));
    tr.appendChild(inp("rm", id, ep)); tr.appendChild(inp("rf", id, ep));
    var oi = inp("obs", id, ep, true);
    tr.appendChild(oi);
    tbody.appendChild(tr);
  });
  t.append(thead, tbody);
  wrap.appendChild(t);
  return wrap;
}
function inp(field, id, ep, text) {
  var td = document.createElement("td");
  var i = document.createElement("input");
  i.type = text ? "text" : "number";
  if (!text) { i.min = "0"; i.max = "999"; }
  i.value = ST.c[id].rows[ep][field] || "";
  i.addEventListener("input", function () {
    ST.c[id].rows[ep][field] = i.value;
    save();
    refreshRow(td, id, ep);
  });
  td.appendChild(i);
  return td;
}
function refreshRow(td, id, ep) {
  var tr = td.closest("tr");
  if (!tr || !ov) return;
  var r = ST.c[id].rows[ep];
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
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
  });
}

/* ─────────── vue 3 : document officiel ─────────── */
function viewDoc(bd, ft) {
  var doc = buildDoc();
  var holder = E("div");
  holder.appendChild(doc);
  bd.appendChild(holder);
  var b0 = E("button", "msse-bs", "← Classes");
  b0.addEventListener("click", function () { nav(2); });
  var bp = E("button", "msse-bp", "🖨️ Imprimer / PDF");
  bp.addEventListener("click", doPrint);
  var bj = E("button", "msse-bs", "⇩ Exporter (JSON)");
  bj.addEventListener("click", exportJson);
  var bi = E("button", "msse-bs", "⇧ Importer");
  bi.addEventListener("click", importJson);
  ft.append(b0, bp, bj, bi);
}
function dashOr(v) { return has(v) ? esc(v) : "<span class='msse-dot'>…....</span>"; }
function dashN(v) { return has(v) ? esc(v) : "<span class='msse-dot'>…</span>"; }
function docHeader() {
  var h = ST.h;
  var an = (has(h.an1) || has(h.an2)) ? esc(h.an1) + " - " + esc(h.an2) : "20.... - 20....";
  var d = E("div", "msse-dh");
  d.innerHTML =
    "<div class='a'>Direction départementale des enseignements maternel et primaire du " +
      dashOr(h.ddp) + "</div>" +
    "<div class='b'>*******-*******</div>" +
    "<div class='c'><span>Circonscription scolaire de " + dashOr(h.circ) + "</span>" +
      "<span>EPP/CSP : " + dashOr(h.epp) + "</span></div>" +
    "<div class='t'>SYNTHÈSE DE L’ÉVALUATION CERTIFICATIVE — ÉTAPE " + dashOr(h.etape) + "</div>" +
    "<div class='b' style='font-size:14px'>" + an + "</div>";
  return d;
}
function docTable(id) {
  var k = classeDe(id);
  var t = E("table", "msse-d");
  var h1 = "<tr><th rowspan='2'>ÉPREUVES</th><th colspan='3'>INSCRITS</th><th colspan='3'>ONT COMPOSÉ</th>" +
    "<th colspan='3'>N’ONT PAS ATTEINT LE SEUIL DE RÉUSSITE</th><th colspan='3'>ONT ATTEINT LE SEUIL DE RÉUSSITE</th>" +
    "<th colspan='3'>POURCENTAGE DE RÉUSSITE</th><th colspan='2'>À RENFORCER</th><th rowspan='2'>OBS</th></tr>" +
    "<tr>" + "<th>G</th><th>F</th><th>T</th>".repeat(5) + "<th>MATHS</th><th>FRANÇAIS</th></tr>";
  var rows = "";
  k.epreuves.forEach(function (ep) {
    var r = ST.c[id].rows[ep];
    var c = rowCalc(r);
    var p = function (x) { return x === "—" ? "—" : (has(x) ? esc(x) : "<span class='msse-dot'>…</span>"); };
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
function buildDoc() {
  var doc = E("div", "msse-doc");
  CLASSES.forEach(function (k, idx) {
    var page = E("div", "msse-page");
    if (idx === 0) page.appendChild(docHeader());
    var cl = E("div", "msse-cl", "CLASSE : " + k.id);
    page.appendChild(cl);
    page.appendChild(docTable(k.id));
    if (idx === 0) {
      var note = E("div", "msse-mini", "Seuil de réussite retenu : " + esc(ST.h.seuil || 50) + "% · admis (ont atteint le seuil) = ayant composé − n’ayant pas atteint le seuil · pourcentage = admis ÷ ayant composé.");
      page.appendChild(note);
    }
    page.appendChild(E("div", "msse-foot", "Master Soutien Pédagogique"));
    doc.appendChild(page);
  });
  var last = E("div", "msse-page");
  var sig = E("div", "msse-sign");
  sig.innerHTML = "<span></span><span style='text-align:center'>FAIT À " + dashOr(ST.h.lieu).toUpperCase() +
    "<br>LE " + dashOr(ST.h.date) + "</span><span style='text-align:center'>LE DIRECTEUR<br><br>" +
    esc(ST.h.dir || "") + "</span>";
  last.appendChild(sig);
  last.appendChild(E("div", "msse-foot", "Master Soutien Pédagogique"));
  doc.appendChild(last);
  return doc;
}
function doPrint() {
  var doc = ov && ov.querySelector(".msse-doc");
  if (!doc) return;
  var holder = E("div", "msse-print");
  holder.appendChild(doc.cloneNode(true));
  document.body.classList.add("msse-printing");
  document.body.appendChild(holder);
  var done = function () {
    document.body.classList.remove("msse-printing");
    holder.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  setTimeout(function () { try { window.print(); } catch (e) {} setTimeout(done, 1500); }, 60);
}
function exportJson() {
  var blob = new Blob([JSON.stringify({ h: ST.h, c: ST.c }, null, 1)], { type: "application/json" });
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "stats-ecole-etape-" + (ST.h.etape || "") + ".json";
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
        if (d && d.c) CLASSES.forEach(function (k) {
          var src = d.c[k.id] && d.c[k.id].rows;
          if (!src) return;
          k.epreuves.forEach(function (e) {
            if (src[e]) ST.c[k.id].rows[e] = Object.assign(blankRow(), src[e]);
          });
        });
        migrate();
        save();
        if (ov) render(ov.querySelector(".msse-bd"), ov.querySelector(".msse-ft"));
      } catch (e) { alert("Fichier illisible : " + e.message); }
    };
    rd.readAsText(f);
  });
  i.click();
}

/* API publique (tests) */
window.MSPStatsEcoleUI = {
  open: openOverlay, close: closeOverlay, nav: nav,
  state: ST, rowCalc: rowCalc, buildDoc: buildDoc
};
})();
