"""Builds Jaunt's brand kit from the mark's geometry. Run: python3 docs/brand/make_kit.py <instrument-sans-700.woff2>
Needs: pip install fonttools brotli uharfbuzz cairosvg pillow"""
import io, sys, os
import cairosvg, uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from PIL import Image

OUT = os.path.dirname(os.path.abspath(__file__))
INK, GREEN, FLAP, PAPER, WHITE = "#17191D", "#1FBF6B", "#F1EEE4", "#EEF0EC", "#FFFFFF"
# The mark on a 48 grid: the top flap (before it turns) and the bottom flap (paid), split by a hinge.
TOP = "M7 5 H23 L40 23 H24 Z"
BOTTOM = "M24 25 H40 L23 43 H7 Z"
VB = (7, 5, 33, 38)  # tight bounds of the mark

def mark_paths(top, bottom):
    return f'<path d="{TOP}" fill="{top}"/><path d="{BOTTOM}" fill="{bottom}"/>'

def mark_svg(top, bottom):
    x, y, w, h = VB
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}">{mark_paths(top, bottom)}</svg>'

def icon_svg(bg, top, bottom, radius=0.225, scale=0.62, size=1024):
    # App icon: the mark centred on a square, optically nudged right because the chevron points right.
    s = size * scale / VB[3]
    w, h = VB[2] * s, VB[3] * s
    tx = (size - w) / 2 + size * 0.02 - VB[0] * s
    ty = (size - h) / 2 - VB[1] * s
    r = size * radius
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">'
            f'<rect width="{size}" height="{size}" rx="{r}" fill="{bg}"/>'
            f'<g transform="translate({tx:.2f} {ty:.2f}) scale({s:.4f})">{mark_paths(top, bottom)}</g></svg>')

def text_path(font_path, text, size):
    font = TTFont(font_path)
    blob = hb.Blob.from_file_path(font_path) if not font_path.endswith("woff2") else None
    data = io.BytesIO(); font.flavor = None; font.save(data); raw = data.getvalue()
    face = hb.Face(raw); hf = hb.Font(face)
    buf = hb.Buffer(); buf.add_str(text); buf.guess_segment_properties(); hb.shape(hf, buf, {"kern": True, "liga": True})
    upem = face.upem; gs = font.getGlyphSet(); order = font.getGlyphOrder()
    k = size / upem; x = 0; d = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        pen = SVGPathPen(gs)
        gs[order[info.codepoint]].draw(TransformPen(pen, (k, 0, 0, -k, x + pos.x_offset * k, -pos.y_offset * k)))
        d.append(pen.getCommands()); x += pos.x_advance * k
    asc = font["hhea"].ascent * k
    xh = font["OS/2"].sxHeight * k
    return " ".join(d), x, xh

def lockup_svg(font_path, ink, top, bottom):
    size = 100
    d, tw, xh = text_path(font_path, "jaunt", size)
    mh = xh * 1.45                     # mark a little taller than the x-height
    s = mh / VB[3]; mw = VB[2] * s; gap = size * 0.18
    W = mw + gap + tw; H = size * 1.0
    base = H * 0.74                    # text baseline
    my = base - mh + xh * 0.22
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.1f} {H:.1f}">'
            f'<g transform="translate({-VB[0]*s:.2f} {my - VB[1]*s:.2f}) scale({s:.4f})">{mark_paths(top, bottom)}</g>'
            f'<path transform="translate({mw + gap:.2f} {base:.2f})" d="{d}" fill="{ink}"/></svg>')

def png(svg, path, w, h=None, bg=None):
    out = cairosvg.svg2png(bytestring=svg.encode(), output_width=w, output_height=h or w, background_color=bg)
    open(path, "wb").write(out)

def write(name, svg):
    open(os.path.join(OUT, name), "w").write(svg)

font = sys.argv[1]
# Marks
write("mark.svg", mark_svg(INK, GREEN))
write("mark-on-dark.svg", mark_svg(FLAP, GREEN))
write("mark-black.svg", mark_svg("#000000", "#000000"))
write("mark-white.svg", mark_svg(WHITE, WHITE))
write("mark-green.svg", mark_svg(GREEN, GREEN))
# Lockups, text converted to outlines
write("wordmark.svg", lockup_svg(font, INK, INK, GREEN))
write("wordmark-on-dark.svg", lockup_svg(font, FLAP, FLAP, GREEN))
# App icons and avatars
dark_icon = icon_svg(INK, FLAP, GREEN)
light_icon = icon_svg(PAPER, INK, GREEN)
write("app-icon.svg", dark_icon)
write("app-icon-light.svg", light_icon)
png(dark_icon, os.path.join(OUT, "app-icon-1024.png"), 1024)
png(dark_icon, os.path.join(OUT, "app-icon-512.png"), 512)
png(icon_svg(INK, FLAP, GREEN, radius=0), os.path.join(OUT, "apple-touch-icon.png"), 180)
png(icon_svg(INK, FLAP, GREEN, radius=0, scale=0.56), os.path.join(OUT, "avatar-640.png"), 640)
png(icon_svg(INK, FLAP, GREEN, radius=0, scale=0.56), os.path.join(OUT, "avatar-1024.png"), 1024)
# Favicon: the mark alone reads best at 16 px; a rounded dark tile keeps it visible on any tab colour.
fav = icon_svg(INK, FLAP, GREEN, radius=0.22, scale=0.66, size=64)
write("favicon.svg", fav)
sizes = []
for s in (16, 32, 48):
    b = io.BytesIO(cairosvg.svg2png(bytestring=fav.encode(), output_width=s, output_height=s)); sizes.append(Image.open(b).convert("RGBA"))
sizes[-1].save(os.path.join(OUT, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
png(lockup_svg(font, INK, INK, GREEN), os.path.join(OUT, "wordmark.png"), 1300, 400)
png(lockup_svg(font, FLAP, FLAP, GREEN), os.path.join(OUT, "wordmark-on-dark.png"), 1300, 400)
print("kit written to", OUT)
