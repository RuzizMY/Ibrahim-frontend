"""Ibrahim logo kit generator — Electric direction (Socket x Bloom)."""
import math, os, sys

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

BLUE, LIME, NAVY, WHITE = "#2563EB", "#C8FF2E", "#03061B", "#FFFFFF"

def f(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s == "-0" else s

# ---------- symbol ----------
# Tile 16..240, corner r56. Slot 48 wide, open at the base, round top (cap centre y164).
TILE = ("M152 240H184A56 56 0 0 0 240 184V72A56 56 0 0 0 184 16H72A56 56 0 0 0 16 72V184"
        "A56 56 0 0 0 72 240H104V164A24 24 0 0 1 152 164Z")

def bloom(cx=128, cy=82, tip=46, ar=27):
    d = ""
    for k in range(6):
        a = math.radians(k * 60)
        tx, ty = cx + tip * math.sin(a), cy - tip * math.cos(a)
        d += f"M{cx} {cy}L{f(tx)} {f(ty)}A{ar} {ar} 0 0 1 {cx} {cy}Z"
    return d

BLOOM = bloom()
# Small-size cut: wider slot, a plain round dot (the bloom closes up below ~32 px).
TILE_SM = ("M158 240H184A56 56 0 0 0 240 184V72A56 56 0 0 0 184 16H72A56 56 0 0 0 16 72V184"
           "A56 56 0 0 0 72 240H98V160A30 30 0 0 1 158 160Z")
DOT_SM = "M128 50A34 34 0 1 1 128 118A34 34 0 1 1 128 50Z"

def symbol_paths(tile=BLUE, mark=LIME, small=False, cut=False):
    t, m = (TILE_SM, DOT_SM) if small else (TILE, BLOOM)
    if cut:  # one-colour: bloom is a real hole
        return f'<path fill="{tile}" fill-rule="evenodd" d="{t}{m}"/>'
    return f'<path fill="{tile}" d="{t}"/><path fill="{mark}" d="{m}"/>'

# ---------- wordmark (constructed, no font) ----------
# Units: stem 34, baseline 216, x-height top 96, ascender top 36. Round bowls overshoot 2.
SW, BL, XH, AS = 34, 216, 96, 36

class W:
    def __init__(s, sc=1.0, ox=0.0, oy=0.0):
        s.sc, s.ox, s.oy, s.solid, s.holes = sc, ox, oy, [], []
    def X(s, x): return f(s.ox + x * s.sc)
    def Y(s, y): return f(s.oy + y * s.sc)
    def R(s, r): return f(r * s.sc)
    def rect(s, x0, y0, x1, y1):
        s.solid.append(f"M{s.X(x0)} {s.Y(y0)}H{s.X(x1)}V{s.Y(y1)}H{s.X(x0)}Z")
    def circle(s, cx, cy, r):
        s.solid.append(f"M{s.X(cx)} {s.Y(cy-r)}A{s.R(r)} {s.R(r)} 0 1 1 {s.X(cx)} {s.Y(cy+r)}"
                       f"A{s.R(r)} {s.R(r)} 0 1 1 {s.X(cx)} {s.Y(cy-r)}Z")
    def ring(s, cx, cy, R, r):
        o = (f"M{s.X(cx)} {s.Y(cy-R)}A{s.R(R)} {s.R(R)} 0 1 1 {s.X(cx)} {s.Y(cy+R)}"
             f"A{s.R(R)} {s.R(R)} 0 1 1 {s.X(cx)} {s.Y(cy-R)}Z"
             f"M{s.X(cx)} {s.Y(cy-r)}A{s.R(r)} {s.R(r)} 0 1 0 {s.X(cx)} {s.Y(cy+r)}"
             f"A{s.R(r)} {s.R(r)} 0 1 0 {s.X(cx)} {s.Y(cy-r)}Z")
        s.holes.append(o)
    def arch(s, cx, cy, R, r):  # top half annulus
        s.solid.append(f"M{s.X(cx-R)} {s.Y(cy)}A{s.R(R)} {s.R(R)} 0 0 1 {s.X(cx+R)} {s.Y(cy)}"
                       f"H{s.X(cx+r)}A{s.R(r)} {s.R(r)} 0 0 0 {s.X(cx-r)} {s.Y(cy)}Z")
    def shoulder(s, cx, cy, R, r):  # top-left quarter annulus, flat terminal at top
        s.solid.append(f"M{s.X(cx-R)} {s.Y(cy)}A{s.R(R)} {s.R(R)} 0 0 1 {s.X(cx)} {s.Y(cy-R)}"
                       f"V{s.Y(cy-r)}A{s.R(r)} {s.R(r)} 0 0 0 {s.X(cx-r)} {s.Y(cy)}Z")
    def svg(s, fill):
        out = ""
        if s.solid: out += f'<path fill="{fill}" d="{"".join(s.solid)}"/>'
        for h in s.holes: out += f'<path fill="{fill}" fill-rule="evenodd" d="{h}"/>'
        return out

WORD_W = 832  # ink width in units

def wordmark(w, dot_fill=None):
    """Draws 'ibrahim'. Returns list of (cx, cy, r) for i-dots so callers may colour them."""
    dots = []
    def i(x):
        w.rect(x, XH, x + SW, BL); dots.append((x + SW / 2, 58, 19))
    R2, r2, cyb = 62, 28, 156            # bowls (b, a) with overshoot
    i(0)
    # b
    x = 62; w.rect(x, AS, x + SW, BL); w.ring(x + R2, cyb, R2, r2)
    # r
    x = 210; w.rect(x, XH, x + SW, BL); w.shoulder(x + 60, 156, 60, 26)
    # a
    cx = 350; w.ring(cx, cyb, R2, r2); w.rect(cx + r2, XH, cx + R2, BL)
    # h
    x = 440; w.rect(x, AS, x + SW, BL); w.arch(x + 60, 156, 60, 26); w.rect(x + 86, 156, x + 120, BL)
    i(588)
    # m
    x = 650; w.rect(x, XH, x + SW, BL); c = 150
    w.arch(x + 54, c, 54, 20); w.rect(x + 74, c, x + 108, BL)
    w.arch(x + 128, c, 54, 20); w.rect(x + 148, c, x + 182, BL)
    return dots

def wordmark_svg(sc, ox, oy, fill, dot_fill=None):
    w = W(sc, ox, oy)
    dots = wordmark(w)
    body = w.svg(fill)
    dw = W(sc, ox, oy)
    for cx, cy, r in dots: dw.circle(cx, cy, r)
    body += f'<path fill="{dot_fill or fill}" d="{"".join(dw.solid)}"/>'
    return body

def doc(body, vb, title="Ibrahim logo"):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">'
            f'<title>{title}</title>{body}</svg>\n')

def write(name, content):
    with open(os.path.join(OUT, name), "w") as fh: fh.write(content)

# ---------- files ----------
# symbol
write("ibrahim-symbol.svg", doc(symbol_paths(), "0 0 256 256"))
write("ibrahim-symbol-black.svg", doc(symbol_paths("#000000", cut=True), "0 0 256 256"))
write("ibrahim-symbol-white.svg", doc(symbol_paths(WHITE, cut=True), "0 0 256 256"))
write("ibrahim-symbol-blue.svg", doc(symbol_paths(BLUE, cut=True), "0 0 256 256"))
# Small cut now uses the full bloom too (matches web/apple-touch-icon.png at every size).
write("ibrahim-symbol-small.svg", doc(symbol_paths(), "0 0 256 256"))

# wordmark alone (ink box 0..822 x 36..216 -> pad 0)
for name, fill in [("navy", NAVY), ("white", WHITE), ("black", "#000000")]:
    write(f"ibrahim-wordmark-{name}.svg",
          doc(wordmark_svg(1, 0, -36, fill), f"0 0 {WORD_W} 180"))

# horizontal lockup: symbol ink 16..240 (224). wordmark height 180*s, centred on 128.
S_H = 0.84
wm_h = 180 * S_H
gap = 60
def horizontal(fill, tile=BLUE, mark=LIME, cut=False):
    ox = 240 + gap
    oy = 128 - (126 * S_H)          # wordmark vertical centre (36..216 -> 126) on symbol centre
    sym = symbol_paths(tile, mark, cut=cut)
    wm = wordmark_svg(S_H, ox, oy, fill)
    width = ox + WORD_W * S_H
    return doc(sym + wm, f"16 16 {f(width - 16)} 224")
write("ibrahim-horizontal.svg", horizontal(NAVY))
write("ibrahim-horizontal-reversed.svg", horizontal(WHITE))
write("ibrahim-horizontal-black.svg", horizontal("#000000", "#000000", cut=True))
write("ibrahim-horizontal-white.svg", horizontal(WHITE, WHITE, cut=True))

# stacked: symbol on top, wordmark below, centred
S_S = 0.34
def stacked(fill, tile=BLUE, mark=LIME, cut=False):
    wm_w = WORD_W * S_S
    width = max(224, wm_w)
    sx = (width - 224) / 2 - 16          # shift symbol so its ink centres
    top = 284                            # wordmark top (ascender) below symbol + gap
    sym = f'<g transform="translate({f(sx)} 0)">{symbol_paths(tile, mark, cut=cut)}</g>'
    wm = wordmark_svg(S_S, (width - wm_w) / 2, top - 36 * S_S, fill)
    h = top + 180 * S_S
    return doc(sym + wm, f"0 16 {f(width)} {f(h - 16)}")
write("ibrahim-stacked.svg", stacked(NAVY))
write("ibrahim-stacked-reversed.svg", stacked(WHITE))
write("ibrahim-stacked-black.svg", stacked("#000000", "#000000", cut=True))
print("ok")
