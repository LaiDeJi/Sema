# Sema — Logo guidelines (compact)

## 1. The logo

**Idea.** Two quotation forms turn toward each other. The space between them is an S. It reads as language, reply, and revision — a mark for a writing coach, not a chatbot.

**Versions.** Horizontal (primary), stacked, symbol-only, wordmark-only, app icon, favicon.
**Masters.** `svg/`; rasters in `png/`; web icons in `web/`; platform icons in `app-icons/`.

## 2. Clear space

Keep a clear zone of **0.25 × symbol height** on every side of the visible mark. Symbol height is the tallest part of the quote pair, not the height of the SVG artboard. Keep text, rules, and other marks outside this zone. The artboards include part of the clear zone; when in doubt, add more.

## 3. Minimum size

| Version    | Screen     | Print      |
| ---------- | ---------- | ---------- |
| Horizontal | 96 px wide | 30 mm wide |
| Stacked    | 96 px wide | 30 mm wide |
| Wordmark   | 88 px wide | 28 mm wide |
| Symbol     | 16 px      | 5 mm       |
| App icon   | 32 px      | —          |

Use `svg/sema-favicon.svg` for browser and app-icon contexts below 32 px; the standalone symbol remains legible to 16 px on a solid ground. Do not use the full horizontal lockup below 96 px; switch to the symbol or app icon.

## 4. Colour

| Name       | HEX       | RGB         | CMYK       | Pantone (approx.) | Use                         |
| ---------- | --------- | ----------- | ---------- | ----------------- | --------------------------- |
| Sema Ink   | `#20272C` | 32 39 44    | 27 11 0 83 | Black 7 C         | Mark, wordmark, dark tile   |
| Sema Paper | `#F7F9F4` | 247 249 244 | 1 0 2 2    | Warm Gray 1 C     | Light ground, reversed mark |

Ink on Paper measures **14.27 : 1** contrast. Pantone matches are approximations; proof against a physical guide before print.

**Approved pairs**

- Ink on Paper `#F7F9F4`, white, or the Paper surface family (`--surface-desk`, `--surface-bar`, `--surface-panel`, `--surface-card`)
- Paper or white on Ink `#20272C`
- White on calm photography, or on a solid container
- Not Ink on a mid-tone photo or busy pattern without a container

The app's feedback red `#A63D30` and improvement green `#2F6B4F` are semantic UI colours, not brand colours. Never use them in the logo.

No gradients, shadows, glows, outlines, or extra colours.

## 5. Typography

- **Wordmark:** Newsreader 500, outlined in the SVG. Do not retype it or set it in another face.
- **UI:** Inter, as already used by the app.
- Both families are under the SIL Open Font License. The Newsreader licence is in `LICENSE-FONTS.txt`.

## 6. Don'ts

- Don't fill the negative space or close the gap between the two quotation forms.
- Don't stretch, squash, rotate, skew, or rearrange the mark or lockup.
- Don't add a third colour, gradient, shadow, outline, or glow.
- Don't place the wordmark in another typeface.
- Don't use the semantic red or green.
- Don't crop closer than the clear zone.
- Don't use the horizontal or stacked lockup below its minimum size.
- Don't put the Ink mark on a dark background; use the white version.

## 7. File guide

| File                             | Use                                                   |
| -------------------------------- | ----------------------------------------------------- |
| `svg/sema-horizontal.svg`        | Primary lockup on Paper or white                      |
| `svg/sema-horizontal-white.svg`  | Primary lockup on Ink or dark grounds                 |
| `svg/sema-horizontal-black.svg`  | One-colour black printing                             |
| `svg/sema-stacked.svg`           | Square formats, social profiles, badges               |
| `svg/sema-stacked-white.svg`     | Stacked lockup on Ink                                 |
| `svg/sema-symbol.svg`            | Symbol on Paper or white                              |
| `svg/sema-symbol-white.svg`      | Symbol on Ink                                         |
| `svg/sema-wordmark.svg`          | Wordmark only                                         |
| `svg/sema-app-icon.svg`          | Rounded app tile, 1024 / 512 / 256 px                 |
| `svg/sema-favicon.svg`           | Simplified small-size tile, 16–48 px                  |
| `svg/sema-app-icon-square.svg`   | Full-bleed tile for PWA / Apple touch                 |
| `svg/sema-app-icon-maskable.svg` | Android maskable safe-zone tile                       |
| `app-icons/Sema.icns`            | macOS app icon                                        |
| `app-icons/Sema.ico`             | Windows app icon                                      |
| `web/`                           | favicon.ico, PNG icons, webmanifest, `<head>` snippet |
| `png/`                           | Transparent raster previews                           |
| `presentation/board.html`        | Final identity board and mockups                      |
| `presentation/slides/`           | PNG slide exports                                     |
| `presentation/spec.json`         | Source for regenerating the board                     |

## 8. Handover notes

- The SVGs use filled outlined paths. There is no live text, no strokes, no filters, and no raster content.
- The wordmark began as Newsreader 500 and was converted to outlines. The font is not required to use the files.
- The font contours produce a few near-miss angles that are normal for type; do not "snap" them as if they were geometry errors.
- The symbol's two quotation forms are separate shapes. Keep them separate.
- Trademark clearance was not performed. Run a trademark search and reverse-image search before launch.
- Pantone values are approximate; proof before print.
- For print, place the SVG in the layout application and convert to PDF/X at the printer's requested profile. The CMYK values above are the starting point.
- `app-icons/Sema.icns` is the macOS app icon and `Sema.ico` is the Windows equivalent; the packaged app copies them from `packages/app/build/`.
- Dev builds use `build/icon.png` for the macOS dock or the Windows/Linux window; packaged builds use the platform icons from `packages/app/build/`.

## 9. Presentation

Open `presentation/board.html` for the final identity board: brief, mark, size tests, reversed version, and six app-context mockups. Individual slides are in `presentation/slides/`.
