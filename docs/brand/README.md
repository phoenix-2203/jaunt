# Jaunt brand kit

## The mark

A chevron made of two split-flap halves, like a departure board turning over. The top half is the flap before it turns. The bottom half, in green, is the payment arriving: green always means **paid**. The thin gap between them is the board's hinge; keep it visible at every size.

| File | Use |
|---|---|
| `mark.svg` | Ink and green, on light backgrounds |
| `mark-on-dark.svg` | Paper and green, on dark backgrounds |
| `mark-black.svg`, `mark-white.svg`, `mark-green.svg` | One colour, for single-ink printing or overlays |
| `wordmark.svg`, `wordmark-on-dark.svg` (+ `.png`) | Mark and name; the text is converted to outlines, so no font is needed |
| `app-icon.svg`, `app-icon-1024.png`, `app-icon-512.png` | App and store icons, dark tile |
| `app-icon-light.svg` | Light tile variant |
| `apple-touch-icon.png` | 180 px, iOS home screen |
| `avatar-640.png`, `avatar-1024.png` | Profile pictures (X, Telegram, Discord, HackQuest) |
| `favicon.svg`, `favicon.ico` | Browser tab (16, 32, 48 px) |

Rebuild everything with `python3 docs/brand/make_kit.py <path to Instrument Sans 700 .woff2>`.

## Colours

| Name | Hex | Job |
|---|---|---|
| Ink | `#17191D` | Text, the top flap, dark surfaces |
| Paid green | `#1FBF6B` | Only for "paid" and the mark's bottom flap |
| Flap | `#F1EEE4` | The top flap and text on dark |
| Board paper | `#EEF0EC` | Light background |

## Type

Instrument Sans 700 for the name and headlines; Martian Mono for numbers and board text.

## Don't

- Don't colour the top flap green, or both flaps the same colour in two-colour use.
- Don't close the hinge gap or rotate the chevron; it always points right.
- Don't put the mark on yellow: BNB Chain and Zcash both own it.

## Covers

| File | Use |
|---|---|
| `cover-1200x630.png` (also `app/public/og.png`) | Link previews on X, Telegram, Discord; HackQuest cover |
| `youtube-thumbnail.png` | 1280 × 720 video thumbnail |

Both are screenshots of the live board, made with real data. Retake them if the site's look changes.
