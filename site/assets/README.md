# Art

`art/` holds the cape and title art by [ishdaj](https://ishdaj.carrd.co/), commissioned for Wormdle.
ishdaj keeps all rights: see [ART-NOTICE.md](../../ART-NOTICE.md) before copying anything.

| File | What it is |
|---|---|
| `city.webp` | The city (wide screens) |
| `starburst.webp` | The starburst behind the cape (wide screens) |
| `title.webp` | "Who's that cape?" (wide screens) |
| `<cape>.webp` | One cape on its own (wide screens) |
| `<cape>-banner.webp` | The finished piece with that cape (phones and tablets) |

To add a cape: put its two files here, then add a line to `ART` in `js/app.js` with where it stands in the
1920 x 960 piece. The site shows one cape a day and never one that is an answer that day.

Notes from ishdaj (30 December 2026):

- The lettering in "Who's that cape?" is **Bowlby One SC**, which is free on Google Fonts under the SIL Open
  Font License. The Wormdle logo and the link preview use it too. Its files are in `site/fonts/`.
- The starburst file is oversized. To match her banners, scale it up: they show it 2400 px wide on a
  1920 x 960 piece. Wide screens use it smaller on purpose, so the city shows (`--burst` in `css/style.css`).

`og-image.jpg` is the preview picture shown when the link is shared. It's 1200 x 630; replace it at the same size.
