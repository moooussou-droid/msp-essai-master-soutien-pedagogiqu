#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patche le bundle déployé (index.html single-file) pour ajouter la correction de copies.
1. Expose window.__MSP_TESS__ (module tesseract inliné) — insertion chirurgicale dans la
   chaîne de const contenant f9t.
2. Ajoute le module complet (moteur + interface) en <script type="module"> avant </body>.
Usage : python3 apply-corrige-patch.py <index.html source> <index.html destination>
"""
import sys, io

ENGINE = open("/home/user/msp-corrige/corrige-engine.js", encoding="utf-8").read()
UI = open("/home/user/msp-corrige/corrige-ui.js", encoding="utf-8").read()

ANCHOR_OLD = ('f9t=Object.freeze(Object.defineProperty({__proto__:null,default:p9t},'
              'Symbol.toStringTag,{value:"Module"})),m9t=Eb()')
ANCHOR_NEW = ('f9t=Object.freeze(Object.defineProperty({__proto__:null,default:p9t},'
              'Symbol.toStringTag,{value:"Module"}));window.__MSP_TESS__=f9t;const m9t=Eb()')

MODULE = ("\n<script type=\"module\">\n/* ==== MSP : module Correction de copies (moteur + interface) ==== */\n"
          + ENGINE + "\n" + UI + "\n</script>\n")

def main(src, dst):
    h = open(src, encoding="utf-8").read()
    assert h.count(ANCHOR_OLD) == 1, "ancre tesseract introuvable ou multiple (%d)" % h.count(ANCHOR_OLD)
    h = h.replace(ANCHOR_OLD, ANCHOR_NEW)
    # le module va juste avant </body> (après le script de secours)
    i = h.rfind("</body>")
    assert i > 0, "</body> introuvable"
    h = h[:i] + MODULE + h[i:]
    with io.open(dst, "w", encoding="utf-8") as f:
        f.write(h)
    print(f"OK {src} -> {dst} : {len(h)} caractères")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
