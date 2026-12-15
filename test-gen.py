#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Génère les images de test : 1 corrigé + 6 copies d'élèves (profils variés)."""
import os
from playwright.sync_api import sync_playwright

OUT = "/home/user/msp-build-test/corrige"
os.makedirs(OUT, exist_ok=True)

STYLE = """<style>
@page { size: A4; margin: 0; }
* { margin:0; padding:0; box-sizing:border-box; }
body { width:900px; height:1273px; background:#fff; color:#111;
       font-family:'DejaVu Sans',Arial,sans-serif; font-size:27px; line-height:2.1; padding:60px 70px; }
h1 { font-size:30px; text-align:center; margin-bottom:30px; line-height:1.4; }
.meta { margin-bottom:26px; font-weight:bold; }
h2 { font-size:27px; margin-top:34px; font-weight:bold; }
.q { margin-left:30px; }
.rot { transform: rotate(-0.8deg); color:#2b2b2b; font-size:25px; }
</style>"""

def doc(title, body, rot=False):
    inner = body if not rot else f'<div class="rot">{body}</div>'
    return f"<!doctype html><html><head><meta charset='utf-8'>{STYLE}</head><body>{inner}</body></html>"

CORRIGE_BODY = """
<h1>CORRIGÉ — ÉVALUATION N°3 — CM2 A<br>ÉCOLE PRIMAIRE SAINT-JOSEPH DE CALAVI</h1>
<h2>Exercice 1 : QCM (3 points)</h2>
<div class="q">1. b</div>
<div class="q">2. a</div>
<div class="q">3. c</div>
<h2>Exercice 2 : Calcul (2 points)</h2>
<div class="q">4. 48</div>
<div class="q">5. 1 250</div>
<h2>Exercice 3 : Français (5 points)</h2>
<div class="q">6. Les enfants jouent dans la cour de l'école.</div>
<div class="q">7. Le participe passé s'accorde avec le sujet du verbe.</div>
"""

def copie(nom, reponses, exo_titles=True, rot=False):
    parts = [f"<h1>ÉVALUATION N°3 — CM2 A</h1>",
             f"<div class='meta'>NOM : {nom} &nbsp;&nbsp; CLASSE : CM2 A</div>"]
    t = exo_titles
    for r in reponses:
        if r == "EXO1": parts.append("<h2>Exercice 1 : QCM</h2>"); t = None; continue
        if r == "EXO2": parts.append("<h2>Exercice 2 : Calcul</h2>"); t = None; continue
        if r == "EXO3": parts.append("<h2>Exercice 3 : Français</h2>"); t = None; continue
        parts.append(f"<div class='q'>{r}</div>")
    return doc("", "".join(parts), rot=rot)

COPIES = [
    ("corrige", doc("", CORRIGE_BODY), 2),
    ("copie-1-adjo", copie("ADJO MARIUS", [
        "EXO1", "1. b", "2. a", "3. c",
        "EXO2", "4. 48", "5. 1250",
        "EXO3", "6. Les enfants jouent dans la cour de l'école.",
        "7. Le participe passé s'accorde avec le sujet du verbe."]), 2),
    ("copie-2-setondji", copie("SETONDJI Alphonse", [
        "EXO1", "1. b", "2. c", "3. c",
        "EXO2", "4. 46", "5. 1250",
        "EXO3", "6. Les enfants jouent dans la cour de l'école.",
        "7. Le participe passé s'accorde avec le sujet du verbe."]), 2),
    ("copie-3-kossi", copie("KOSSI Rachelle", [
        "EXO1", "1. a", "2. b", "3. a",
        "EXO2", "4. 12", "5. 350",
        "EXO3", "6. Les enfants dorment à la maison.",
        "7. Le participe passé ne s'accorde jamais avec le sujet."]), 2),
    ("copie-4-fanou", copie("FANOU Espoir", [
        "EXO1", "1. b", "2. a", "3. d",
        "EXO2", "4. 48", "5. 900",
        "EXO3", "6. Les enfants jouent dans la cour",
        "7. participe passé s'accorde"]), 2),
    # copie 5 : présentation tordue + grise (simule photo de qualité moyenne), fond juste
    ("copie-5-hounkpatin", copie("HOUNKPATIN Grâce", [
        "EXO1", "1. b", "2. a", "3. c",
        "EXO2", "4. 48", "5. 1250",
        "EXO3", "6. Les enfants jouent dans la cour de l'école.",
        "7. Le participe passé s'accorde avec le sujet du verbe."], rot=True), 2),
    # copie 6 : exercice 2 entièrement absent
    ("copie-6-agossou", copie("AGOSSOU Damien", [
        "EXO1", "1. b", "2. a", "3. c",
        "EXO3", "6. Les enfants jouent dans la cour de l'école.",
        "7. Le participe passé s'accorde avec le sujet du verbe."]), 2),
]

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, html, scale in COPIES:
        ctx = b.new_context(viewport={"width": 900, "height": 1273}, device_scale_factor=scale)
        pg = ctx.new_page()
        pg.set_content(html, wait_until="networkidle")
        pg.locator("body").screenshot(path=f"{OUT}/{name}.png")
        ctx.close()
    b.close()

print("images générées :", sorted(os.listdir(OUT)))
