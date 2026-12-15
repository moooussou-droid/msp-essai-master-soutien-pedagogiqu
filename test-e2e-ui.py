#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""E2E : correction de copies à travers l'interface, sur le bundle prod patché (:8081)."""
import os, time, base64, json
os.environ.setdefault("LD_LIBRARY_PATH", "/home/user/pwlibs/usr/lib/x86_64-linux-gnu")
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8081"
IMG = "http://localhost:8081/corrige"

GT = {
    "copie-1-adjo": 10, "copie-2-setondji": 8, "copie-3-kossi": 0,
    "copie-4-fanou": 3, "copie-5-hounkpatin": 10, "copie-6-agossou": 8,
}

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_context(viewport={"width": 1280, "height": 900}).new_page()
        pg.set_default_timeout(120000)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(BASE + "/", wait_until="domcontentloaded")
        pg.wait_for_function("!!window.MSPCorrigeUI && document.getElementById('root').childElementCount > 0", timeout=60000)
        print("✔ app prod démarrée + module correction chargé")

        # navigation vers l'écran liste-pdf-excel → FAB visible
        pg.evaluate("window.location.hash = '#/liste-pdf-excel'")
        pg.wait_for_function("document.querySelector('.mspcr-fab') && document.querySelector('.mspcr-fab').style.display !== 'none'", timeout=15000)
        print("✔ FAB « Corriger des copies » visible sur /liste-pdf-excel")

        # ouvrir l'overlay
        pg.click(".mspcr-fab")
        pg.wait_for_selector(".mspcr-ov", timeout=10000)
        print("✔ overlay ouvert (étape 1)")

        # injecter le corrigé via l'input fichier (comme un vrai choix de fichier)
        corrige_bytes = base64.b64encode(open("/home/user/msp-prod-test/corrige/corrige.png", "rb").read()).decode()
        pg.evaluate("""async (b64) => {
          const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
          const f = new File([bytes], 'corrige.png', {type: 'image/png'});
          const dt = new DataTransfer(); dt.items.add(f);
          const inp = document.querySelector('.mspcr-finput'); // input corrigé (étape 1)
          inp.files = dt.files;
          inp.dispatchEvent(new Event('change', {bubbles: true}));
        }""", corrige_bytes)
        pg.wait_for_function("document.querySelectorAll('#mspcr-clist .mspcr-card').length === 1", timeout=10000)
        print("✔ photo du corrigé chargée")

        # Analyser le corrigé → tableau de questions
        pg.click(".mspcr-bp")  # bouton « Analyser le corrigé → »
        pg.wait_for_selector(".mspcr-tbl", timeout=120000)
        nq = pg.evaluate("document.querySelectorAll('.mspcr-tbl tr').length - 1")
        print(f"✔ corrigé OCRisé : {nq} questions détectées")

        # Valider le corrigé → étape 2
        pg.click(".mspcr-bp")
        pg.wait_for_function("document.querySelector('.mspcr-zone') && document.querySelector('.mspcr-zone').textContent.includes('copies')", timeout=10000)
        print("✔ étape 2 (copies)")

        # injecter les 6 copies
        copies = ["copie-1-adjo", "copie-2-setondji", "copie-3-kossi",
                  "copie-4-fanou", "copie-5-hounkpatin", "copie-6-agossou"]
        for name in copies:
            data = base64.b64encode(open(f"/home/user/msp-prod-test/corrige/{name}.png", "rb").read()).decode()
            pg.evaluate("""async ([n, b64]) => {
              const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
              const f = new File([bytes], n + '.png', {type: 'image/png'});
              const dt = new DataTransfer(); dt.items.add(f);
              const inp = document.querySelector('.mspcr-finput');
              inp.files = dt.files;
              inp.dispatchEvent(new Event('change', {bubbles: true}));
            }""", [name, data])
            pg.wait_for_function("document.querySelectorAll('#mspcr-klist .mspcr-card').length === N".replace("N", str(copies.index(name) + 1)), timeout=10000)
        print("✔ 6 copies chargées")

        # Lancer la correction
        pg.click(".mspcr-bp")  # 🚀 Lancer
        pg.wait_for_selector(".mspcr-tbl", timeout=300000)
        print("✔ correction terminée (étape 4)")

        # vérifier les notes
        rows = pg.evaluate("""() => {
          const rows = [...document.querySelectorAll('.mspcr-tbl tr')].slice(1);
          return rows.map(r => {
            const name = r.querySelector('input') ? r.querySelector('input').value : '';
            const note = r.cells[r.cells.length - 1].textContent.trim();
            const cells = [...r.querySelectorAll('.mspcr-cv')].map(c => c.textContent.trim());
            return {name, note, cells};
          });
        }""")
        ok_notes = 0
        for r, expected_name in zip(rows, ["ADJO", "SETONDJI", "KOSSI", "FANOU", "HOUNKPATIN", "AGOSSOU"]):
            gt = GT[[c for c in copies if expected_name.lower() in r["name"].lower() or c.replace("copie-x-", "") == ""][0] if False else [c for c in copies if c.split("-", 2)[2] in r["name"].lower()][0]]
            got = r["note"].split("/")[0].strip().replace(",", ".")
            match = abs(float(got) - gt) < 0.51
            ok_notes += match
            print(f"  {r['name'][:28]:30} note {r['note']:14} (attendu {gt}) {'✓' if match else '✗'}  verdicts: {''.join(r['cells'])}")
        print(f"NOTES CONFORMES : {ok_notes}/6")

        pg.screenshot(path="/home/user/msp-corrige/e2e-results.png", full_page=False)
        print("→ capture e2e-results.png")
        if errors:
            print("ERREURS PAGE :", errors[:5])
        b.close()

if __name__ == "__main__":
    main()
