"""Self-hosted fonts holding only the characters this site uses.

Google Fonts sends Chinese fonts in ~100 slices; a phone ended up downloading
about 2 MB of them for the home page. Here, on every deploy, the three fonts
are cut down to the characters that actually appear on the built pages:

  * a "core" file per font: everything on the home page plus what most pages
    share (menus, footer), so the home page needs nothing else;
  * a few small extra files with the rest, grouped by how often they appear.
    Each has a unicode-range, so a browser only fetches one when the page
    shows one of its characters.

Characters added later by the browser (e.g. a member's nickname) and missing
from the files simply show in the phone's own font.

Called from optimize.py with the folder that holds the original fonts
(the deploy downloads them from github.com/google/fonts). If anything is
missing, the pages keep Google Fonts.
"""
import hashlib
import html
import io
import os
import re
from collections import Counter

FONTS = [
    # family, source file, CSS weight, which characters
    ("Huninn", "Huninn-Regular.ttf", "400", "cjk"),
    ("Noto Sans TC", "NotoSansTC[wght].ttf", "100 900", "cjk"),
    ("Quicksand", "Quicksand[wght].ttf", "300 700", "latin"),
]
LATIN = set(chr(c) for c in list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)) + list(range(0x2010, 0x2028)) + [0x2122, 0x20AC])
CHUNK = 200  # characters per extra file
GOOGLE = re.compile(r'\s*<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>', re.I)
EMPTY_NOSCRIPT = re.compile(r'\s*<noscript>\s*</noscript>', re.I)
SCRIPT = re.compile(r'<script\b(?![^>]*application/(?:ld\+)?json)[^>]*>.*?</script>', re.I | re.S)
STYLE = re.compile(r'<style\b[^>]*>.*?</style>', re.I | re.S)


def page_chars(text):
    text = STYLE.sub(" ", SCRIPT.sub(" ", text))
    return set(html.unescape(text))


def ranges(chars):
    cps = sorted(ord(c) for c in chars)
    out, start, prev = [], None, None
    for cp in cps:
        if start is None:
            start = prev = cp
        elif cp == prev + 1:
            prev = cp
        else:
            out.append((start, prev))
            start = prev = cp
    if start is not None:
        out.append((start, prev))
    return ",".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in out)


def build(site, src_dir, warn):
    try:
        from fontTools.ttLib import TTFont
        from fontTools import subset
    except ImportError:
        warn("fonttools is not installed, kept Google Fonts")
        return False
    for _, f, _, _ in FONTS:
        p = os.path.join(src_dir, f)
        if not os.path.isfile(p) or os.path.getsize(p) < 10000:
            warn(f"font {f} is missing, kept Google Fonts")
            return False

    # which characters each public page shows
    pages = {}
    for root, _, files in os.walk(site):
        rel_root = os.path.relpath(root, site)
        if rel_root.split(os.sep)[0] == "admin":
            continue
        for name in files:
            p = os.path.join(root, name)
            if name.endswith(".html"):
                with open(p, encoding="utf-8") as fh:
                    pages[p] = page_chars(fh.read())
            elif name.endswith(".js") and "admin" not in name:
                with open(p, encoding="utf-8") as fh:  # text the scripts put on the page
                    pages[p] = set(fh.read())
    if not pages:
        return False
    home = pages.get(os.path.join(site, "index.html"), set())
    seen = Counter(c for s in pages.values() for c in s)
    html_pages = sum(1 for p in pages if p.endswith(".html"))
    every = {c for c, n in seen.items() if n >= max(2, html_pages * 0.6)}
    used = {c for c in seen if c.isprintable() and not c.isspace() or c == " "}

    cjk_core = (home | every | LATIN) & used | {" "}
    rest = sorted(used - cjk_core, key=lambda c: (-seen[c], ord(c)))
    cjk_groups = [cjk_core] + [set(rest[i:i + CHUNK]) for i in range(0, len(rest), CHUNK)]
    latin_groups = [LATIN & used | {" "}]

    out_dir = os.path.join(site, "assets", "fonts")
    os.makedirs(out_dir, exist_ok=True)
    faces, total = [], 0
    for family, file, weight, kind in FONTS:
        groups = cjk_groups if kind == "cjk" else latin_groups
        for i, chars in enumerate(groups):
            font = TTFont(os.path.join(src_dir, file))
            cmap = font.getBestCmap()
            chars = {c for c in chars if ord(c) in cmap}
            if not chars:
                continue
            opts = subset.Options()
            opts.flavor = "woff2"
            opts.notdef_outline = True
            sub = subset.Subsetter(opts)
            sub.populate(text="".join(chars))
            sub.subset(font)
            buf = io.BytesIO()
            font.flavor = "woff2"
            font.save(buf)
            data = buf.getvalue()
            slug = re.sub(r"[^a-z0-9]+", "-", family.lower()).strip("-")
            name = f"{slug}-{i}.{hashlib.md5(data).hexdigest()[:8]}.woff2"
            with open(os.path.join(out_dir, name), "wb") as fh:
                fh.write(data)
            total += len(data)
            faces.append(
                f'@font-face{{font-family:"{family}";font-style:normal;font-weight:{weight};font-display:swap;'
                f'src:url(/assets/fonts/{name}) format("woff2");unicode-range:{ranges(chars)}}}'
            )
    if not faces:
        return False
    style = "<style>" + "".join(faces) + "</style>"

    changed = 0
    for p in pages:
        if not p.endswith(".html"):
            continue
        with open(p, encoding="utf-8") as fh:
            text = fh.read()
        m = GOOGLE.search(text)
        if not m:
            continue
        text = text[:m.start()] + "\n  " + style + GOOGLE.sub("", text[m.start():])
        text = EMPTY_NOSCRIPT.sub("", text)
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(text)
        changed += 1
    home_kb = sum(os.path.getsize(os.path.join(out_dir, f)) for f in os.listdir(out_dir) if "-0." in f) / 1024
    print(f"Fonts: {len(faces)} files, {total / 1048576:.1f} MB in all; the home page needs {home_kb:.0f} KB; {changed} pages switched")
    return True
