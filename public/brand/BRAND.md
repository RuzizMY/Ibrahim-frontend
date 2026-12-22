# Ibrahim — Logo guidelines

## 1. The logo

**Idea:** the "i" is a socket that every tool plugs into. Its dot is a bloom of six blades, one for each tool
Ibrahim replaces (CI/CD, hosting, workflows, metrics, logs, alerting), spinning as one.

| Version | File | Use it for |
|---|---|---|
| Horizontal (primary) | `svg/ibrahim-horizontal.svg` | Site header, README, docs, slides |
| Horizontal, reversed | `svg/ibrahim-horizontal-reversed.svg` | Dark and navy backgrounds (the app UI) |
| Stacked | `svg/ibrahim-stacked.svg` · `-reversed` | Square spaces: social cards, stickers, swag |
| Symbol | `svg/ibrahim-symbol.svg` | Avatars, app icon, anywhere the name is already shown |
| Symbol, small | `svg/ibrahim-symbol-small.svg` | Same as the symbol (full bloom); kept so existing references resolve |
| Wordmark only | `svg/ibrahim-wordmark-navy.svg` · `-white` | Rare: when the symbol already appears nearby |
| One colour | `*-black.svg` · `*-white.svg` · `ibrahim-symbol-blue.svg` | Single-ink print, embossing, watermarks |
| Web icons | `web/` | favicon.ico/svg, apple-touch-icon, PWA icons, manifest. All follow `web/apple-touch-icon.png`: full bloom on a Night Navy square, at every size (16 px included) |

The wordmark is custom-drawn: it is not a font. **Never type "ibrahim" in a font as a substitute for the logo.**
Edit the geometry in `source/gen.py` and run `python3 source/gen.py <outdir>`.

## 2. Clear space

Keep a clear zone equal to **the width of the slot** (the open stem of the "i") on every side. That is about
one fifth of the symbol's height. The zone scales with the logo.

## 3. Minimum size

| Version | Screen | Print |
|---|---|---|
| Horizontal | 96 px wide | 25 mm wide |
| Stacked | 48 px wide | 15 mm wide |
| Symbol | 16 px | 5 mm |

The full bloom is used at every size, favicons included. Below 32 px it reads as a lime smudge; that is accepted.

## 4. Colour

| Name | Role | HEX | RGB | CMYK (approx.) | Pantone (nearest, verify) |
|---|---|---|---|---|---|
| Electric Blue | Tile, primary | `#2563EB` | 37 99 235 | 84 58 0 8 | 2727 C |
| Volt Lime | Bloom only | `#C8FF2E` | 200 255 46 | 22 0 82 0 | 802 C (neon) · 375 C (non-neon) |
| Night Navy | Wordmark, dark background | `#03061B` | 3 6 27 | 90 80 40 85 | Black 6 C |
| White | Reversed wordmark | `#FFFFFF` | 255 255 255 | 0 0 0 0 | — |

Electric Blue is the app's `--brand` token (light mode). The dark-mode token `#3B82F6` may also be used for the tile.

**Lime belongs to the mark.** Do not use it for UI states, buttons or charts, because it would compete with the
ok/info/warn/error tokens.

**Approved pairs:** full colour on white · full colour with the reversed wordmark on Night Navy · black on white ·
white on Electric Blue or Night Navy (one-colour, bloom cut out).

## 5. Typography

- Logo: the custom wordmark (geometric, 34-unit stems, single-storey "a"). Don't recreate it in type.
- Product UI and marketing text: **Inter** (SIL Open Font License). Code: **JetBrains Mono** (OFL).

## 6. Don'ts

- Don't stretch, squash, rotate or skew the logo.
- Don't recolour outside the palette. In particular, never put a lime tile with a blue bloom.
- Don't close the slot at the base of the tile. The open base is the idea.
- Don't add shadows, outlines, gradients or glows.
- Don't change the spacing or relative size between the symbol and the wordmark.
- Don't place the logo on a busy photo. Use the symbol tile as its own container instead.
- Don't put the navy-tile version on a navy background, where it disappears.

## 7. Motion (optional)

The bloom may spin, as a 360° turn with ease-out over about 600 ms, on load, as a "working" state, or on hover.
The tile and slot never move. Spinning stands for "six tools running as one", so use it for activity and not
for decoration.

## 8. Notes

- Trademark clearance has not been checked. Run a professional search (USPTO/WIPO/MyIPO and a reverse image
  search) before registering.
- Pantone and CMYK values are approximations from screen colour. Proof them on the actual press and stock.
- Neon 802 C needs a spot-colour press. With CMYK only, use 375 C or the CMYK values above.
