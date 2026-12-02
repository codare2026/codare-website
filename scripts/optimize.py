"""Make the built site (_site/) lighter before it goes live.

Runs after Eleventy on every deploy (see .github/workflows/deploy.yml):
  * Every <img> that points at a PNG/JPG on this site gets a resized WebP copy
    (photos up to 1600 px wide, small graphics at their display size × 2),
    and the page is rewritten to use it. The originals stay in place for
    sharing previews (og:image), so nothing in the admin or repo changes.
  * Images get width/height so the page doesn't jump while they load.
  * CSS files are minified.
  * With a font folder (second argument), fonts are cut down to the characters
    the site uses and served from the site instead of Google Fonts (fonts.py).

Never blocks a deploy: any problem is printed as a GitHub warning and skipped.
Usage: python3 scripts/optimize.py [_site] [folder with the original fonts]
"""
import html
import os
import re
import sys
from urllib.parse import unquote, quote

try:
    from PIL import Image
except ImportError:  # no Pillow: keep the site as built
    print("::warning::Pillow is not installed, images were not optimized")
    sys.exit(0)

SITE = sys.argv[1] if len(sys.argv) > 1 else "_site"
PHOTO_MAX = 1600
# small site graphics: the largest size the CSS ever shows them, ×2 for sharp phone screens
GRAPHIC_MAX = {
    "assets/img/logo.png": 420,
    "assets/img/logo-light.png": 400,
    "assets/img/seal.png": 240,
    "assets/img/member1.png": 600,
    "assets/img/member2.png": 600,
    "assets/img/member3.png": 600,
    "assets/img/member4.png": 600,
}
QUALITY = 78
done = {}  # source path -> (new url path, w, h) or None
saved = [0, 0]


def optimize(rel):
    """rel: path inside _site, unquoted, no leading slash. Returns (rel_webp, w, h) or None."""
    if rel in done:
        return done[rel]
    done[rel] = None
    src = os.path.join(SITE, rel)
    if not os.path.isfile(src):
        return None
    try:
        im = Image.open(src)
        im.load()
        max_w = GRAPHIC_MAX.get(rel, PHOTO_MAX)
        w, h = im.size
        if w > max_w:
            h = round(h * max_w / w)
            w = max_w
            im = im.resize((w, h), Image.LANCZOS)
        has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
        im = im.convert("RGBA" if has_alpha else "RGB")
        base, _ = os.path.splitext(rel)
        out_rel = f"{base}.{w}.webp"
        out = os.path.join(SITE, out_rel)
        im.save(out, "WEBP", quality=QUALITY, method=6)
        before, after = os.path.getsize(src), os.path.getsize(out)
        if after >= before:
            os.remove(out)
            done[rel] = ("", *Image.open(src).size)  # keep the original, still add its size
            return done[rel]
        saved[0] += before
        saved[1] += after
        done[rel] = (out_rel, w, h)
    except Exception as e:  # a broken image must not stop the deploy
        print(f"::warning::Could not optimize {rel}: {e}")
    return done[rel]


IMG = re.compile(r"<img\b[^>]*>", re.I)
SRC = re.compile(r'\ssrc="([^"]+)"', re.I)
LOCAL = re.compile(r"^/(assets/[^\"?#]+\.(?:png|jpe?g))$", re.I)


def rewrite_img(m):
    tag = m.group(0)
    s = SRC.search(tag)
    if not s:
        return tag
    url = html.unescape(s.group(1))
    local = LOCAL.match(url)
    if not local:
        return tag
    res = optimize(unquote(local.group(1)))
    if not res:
        return tag
    out_rel, w, h = res
    if out_rel:
        tag = tag.replace(s.group(0), f' src="/{quote(out_rel)}"', 1)
    if not re.search(r"\swidth=", tag, re.I):
        tag = tag[:4] + f' width="{w}" height="{h}"' + tag[4:]
    else:
        # keep the page's shape but match the new file's proportions
        tag = re.sub(r'\swidth="\d+"', f' width="{w}"', tag, count=1)
        tag = re.sub(r'\sheight="\d+"', f' height="{h}"', tag, count=1)
    if not re.search(r"\sdecoding=", tag, re.I):
        tag = tag[:4] + ' decoding="async"' + tag[4:]
    return tag


def minify_css(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"[ \t\r\n]+", " ", css)  # ASCII only: keep the full-width space inside content: "　"
    css = re.sub(r" ?([{};,>]) ?", r"\1", css)  # spaces before ":" can matter (".a :focus"), so leave those
    css = css.replace(";}", "}")
    return css.strip()


pages = 0
for root, _, files in os.walk(SITE):
    for name in files:
        path = os.path.join(root, name)
        try:
            if name.endswith(".html"):
                with open(path, encoding="utf-8") as f:
                    text = f.read()
                new = IMG.sub(rewrite_img, text)
                if new != text:
                    with open(path, "w", encoding="utf-8") as f:
                        f.write(new)
                    pages += 1
            elif name.endswith(".css"):
                with open(path, encoding="utf-8") as f:
                    text = f.read()
                with open(path, "w", encoding="utf-8") as f:
                    f.write(minify_css(text))
        except Exception as e:
            print(f"::warning::Could not optimize {path}: {e}")

count = sum(1 for v in done.values() if v and v[0])
print(f"Optimized {count} images on {pages} pages: {saved[0] / 1048576:.1f} MB -> {saved[1] / 1048576:.1f} MB")

# Fonts: only the characters the site uses, served from here (see fonts.py)
if len(sys.argv) > 2:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    try:
        import fonts
        fonts.build(SITE, sys.argv[2], lambda msg: print(f"::warning::{msg}"))
    except Exception as e:  # keep Google Fonts rather than break the deploy
        print(f"::warning::Fonts were not self-hosted: {e}")
