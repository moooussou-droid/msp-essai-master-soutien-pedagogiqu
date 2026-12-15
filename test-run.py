#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Banc de test du moteur de correction : OCR (tesseract local) + moteur + vérité terrain."""
import os, json, time
os.environ.setdefault("LD_LIBRARY_PATH", "/home/user/pwlibs/usr/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8080/corrige"

# ── vérité terrain ──
GT = {
    "corrige": {"nq": 7, "pts": [1, 1, 1, 1, 1, 2.5, 2.5], "total": 10},
    "copies": {
        "copie-1-adjo":       {"verdicts": ["ok"]*7,             "earned": 10, "pending": 0},
        "copie-2-setondji":   {"verdicts": ["ok","ko","ok","ko","ok","ok","ok"], "earned": 8, "pending": 0},
        "copie-3-kossi":      {"verdicts": ["ko","ko","ko","ko","ko","check","check"], "earned": 0, "pending": 2},
        "copie-4-fanou":      {"verdicts": ["ok","ok","ko","ok","ko","check","check"], "earned": 3, "pending": 2},
        "copie-5-hounkpatin": {"verdicts": ["ok"]*7,             "earned": 10, "pending": 0},
        "copie-6-agossou":    {"verdicts": ["ok","ok","ok","vide","vide","ok","ok"], "earned": 8, "pending": 0},
    },
}

RUNNER = """async (base) => {
  const mod = await import("/assets/chunk-6ZFDKKMX.js");
  const T = mod.default || mod;
  const w = await T.createWorker("fra", T.OEM.LSTM_ONLY, {
    workerPath: new URL("/ocr/worker.min.js", location.origin).href,
    corePath: new URL("/ocr/tesseract-core-lstm.wasm.js", location.origin).href,
    langPath: new URL("/ocr", location.origin).href,
    gzip: true, workerBlobURL: false, cacheMethod: "readOnly", logger: () => {}
  });
  async function ocr(url) {
    const t0 = performance.now();
    const blob = await (await fetch(url)).blob();
    const bmp = await createImageBitmap(blob);
    const cv = document.createElement("canvas");
    cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext("2d", {willReadFrequently: false});
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, 0, 0);
    const res = await w.recognize(cv, {}, {text: true});
    bmp.close(); cv.width = 1; cv.height = 1;
    return {text: String(res.data.text || ""), ms: Math.round(performance.now() - t0)};
  }
  // 1) corrigé
  const kc = await ocr(base + "/corrige.png");
  const questions = window.MSPCorrige.parseCorrige(kc.text);
  // 2) copies
  const copies = [];
  for (const name of ["copie-1-adjo","copie-2-setondji","copie-3-kossi",
                      "copie-4-fanou","copie-5-hounkpatin","copie-6-agossou"]) {
    const k = await ocr(base + "/" + name + ".png");
    const seg = window.MSPCorrige.segmentCopy(k.text);
    const grade = window.MSPCorrige.gradeCopy(questions, seg);
    copies.push({name, ms: k.ms, ocrSample: k.text.split("\\n").filter(Boolean).slice(0, 4),
                 grade});
  }
  await w.terminate();
  return {questions, copies, corrigeMs: kc.ms, corrigeSample: kc.text.split("\\n").filter(Boolean).slice(0, 12)};
}"""

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.goto("http://localhost:8080", wait_until="domcontentloaded")
        pg.wait_for_timeout(1500)
        pg.add_script_tag(url=f"{BASE}/corrige-engine.js")
        assert pg.evaluate("!!window.MSPCorrige"), "moteur non chargé"
        t0 = time.time()
        r = pg.evaluate(RUNNER, BASE)
        b.close()
        wall = time.time() - t0

    # ── rapport ──
    print(f"═══ CORRIGÉ (OCR {r['corrigeMs']} ms) : {len(r['questions'])} questions (attendu {GT['corrige']['nq']}) ═══")
    for q in r["questions"]:
        print(f"   Q{q['num']} pts={q['pts']} exo={q['exo']}  attendu = {q['expected'][:60]!r}")
    ok_pts = [q["pts"] for q in r["questions"]]
    print(f"   total barème = {sum(ok_pts):.1f} (attendu {GT['corrige']['total']})")

    strict = soft = total_v = 0
    notes_ok = True
    for c in r["copies"]:
        gt = GT["copies"][c["name"]]
        g = c["grade"]
        v = [q["verdict"] for q in g["perQ"]]
        s_exact = sum(1 for a, e in zip(v, gt["verdicts"]) if a == e)
        s_soft = sum(1 for a, e in zip(v, gt["verdicts"])
                     if a == e or (a in ("ok", "check") and e in ("ok", "check")))
        total_v += len(gt["verdicts"])
        strict += s_exact; soft += s_soft
        gap = abs(g["earned"] - gt["earned"])
        if gap > 0.51 or g["pending"] != gt["pending"]:
            notes_ok = False
        print(f"═══ {c['name']} (OCR {c['ms']} ms) — {g['name'] or '?'} ═══")
        for q in g["perQ"]:
            mark = {"ok": "🟢", "ko": "🔴", "check": "🟡", "vide": "⬜"}[q["verdict"]]
            print(f"   {mark} Q{q['num']} [{q['type']}] {q['earned'] if q['earned'] is not None else '—'}/{q['pts']}"
                  f"  (sim {q['score']})  élève = {q['actual'][:45]!r}")
        print(f"   → note {g['earned']}/{g['possible']} (attendu {gt['earned']}), à vérifier : {g['pending']}")

    n = total_v
    print("═" * 60)
    print(f"VERDICTS — exactitude stricte : {strict}/{n} ({100*strict/n:.0f} %)")
    print(f"           exactitude tolérante (ok↔check) : {soft}/{n} ({100*soft/n:.0f} %)")
    print(f"NOTES — conformes aux attendus : {'OUI' if notes_ok else 'à ajuster (seuils)'}")
    tot_ocr = r["corrigeMs"] + sum(c["ms"] for c in r["copies"])
    print(f"PERF — OCR : {tot_ocr} ms pour 7 pages ({tot_ocr/7:.0f} ms/page en moyenne), "
          f"traitement complet {wall:.1f} s")

    json.dump(r, open("/home/user/msp-corrige/bench-results.json", "w"), ensure_ascii=False, indent=1)
    print("→ bench-results.json")

if __name__ == "__main__":
    main()
