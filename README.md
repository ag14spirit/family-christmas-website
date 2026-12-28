# Family Christmas E-Card (Jekyll + GitHub Pages)

A super lightweight setup for publishing an annual family Christmas card website. Write your content in markdown, push to GitHub, and you're done. No build tools, no npm, no fuss.

## Why This Exists

Every year we wanted to share a family Christmas card online without:
- Dealing with bloated blog frameworks
- Running local build scripts
- Managing hosting infrastructure
- Rewriting the entire site from scratch

This uses GitHub Pages' native Jekyll support to convert markdown files into a beautiful single-page site. Update two markdown files each year, change a couple lines in `index.html`, and push. That's it.

## How It Works

The site has three main pieces:

1. **Layout** (`_layouts/default.html`) - Your HTML template with all the styling
2. **Content** (`content/YYYY.md`) - Your Christmas card story for each year
3. **Menu** (`content/menu-YYYY.md`) - Optional holiday menu (or any other recurring content)

Jekyll automatically builds these into a static site when you push to GitHub.

## Quick Start

1. Fork this repo
2. In Settings → Pages, set Source to **GitHub Actions**, then run the **Deploy** workflow
3. Edit `_config.yml`:

   | Key | Used for |
   |---|---|
   | `title`, `family_name` | Headings and link previews |
   | `url` | Your site's address, for link previews |
   | `copyright_name`, `copyright_url` | Footer credit |
   | `og_image` | Link preview picture when a page sets none |
   | `letter_id` | Link anchor for the letter. `letter` if unset |
   | `contact_endpoint` | Where the prayer form sends. Blank shows a demo message and sends nothing |

4. Replace `content/sample.md` with your letter, or add your own file and point `content_file` in `index.html` at it
5. Commit and push

## Keeping Your Family Content Private

You can keep this engine public and put your letters and photos in a second, private repo. At deploy time its files are copied over this one. The published site is still public: only the source repo and its history are private.

The private repo holds your own `_config.yml`, `index.html`, `content/`, `images/`, and `CNAME` if you have a domain.

| Where | Name | Value |
|---|---|---|
| Public repo → variable | `CONTENT_REPO` | `owner/name` of your private repo |
| Public repo → secret | `CONTENT_REPO_TOKEN` | Fine-grained token, read-only **Contents** on the private repo only |
| Private repo → secret | `PUBLIC_REPO_DISPATCH_TOKEN` | Fine-grained token, read and write **Contents** on the public repo only |

Everything on the private repo's main branch gets published, including photos no card links to and draft Markdown files. Keep drafts on another branch. The deploy stops if a photo still has GPS data.

A custom domain must be entered under Settings → Pages; the `CNAME` file alone is ignored when deploying through Actions.

Variables and secrets live under Settings → Secrets and variables → Actions. Without `CONTENT_REPO_TOKEN`, the demo site builds. Fine-grained tokens expire, so note the date.

## Annual Update Process

Each year, just:

1. Copy `index.html` to a page named for the card it shows now (for example `2025.html`), so that card keeps a permanent address. Add `archive_label: "2025"` to its front matter to list it under the card
2. Create `content/2026.md` with your new Christmas card content
3. (Optional) Create `content/menu-2026.md` if you have a menu
4. Update `index.html` front matter:
   ```yaml
   year: 2026
   content_file: content/2026.md
   menu_file: content/menu-2026.md
   ```
5. (Optional) Set `theme`, `theme_title`, `theme_greeting`, and `theme_description` in the front matter to customize the title and color scheme
6. Commit and push

GitHub Pages rebuilds automatically. Done.

## Markdown Tips

- Use regular markdown for paragraphs, headings, links, etc.
- For image positioning, use HTML: `<span class="image right"><img src="..." /></span>`
- Position options: `image left`, `image right`, `image main` (full width)
- For photo grids, use: `<div class="image grid">` with 2–6 `<span class="image">` children inside. They arrange themselves: two per row on phones, up to three on larger screens
- HTML tags work fine in markdown files

## Theme Customization

Each year's entry point (`index.html` or `YYYY.html`) supports optional front matter to override the site's title, meta description, and color theme:

```yaml
---
layout: default
year: 2026
content_file: content/2026.md
theme: christmas           # applies body class "theme-christmas" for CSS targeting
theme_title: "Example Family Christmas"
theme_greeting: "Wishing you a wonderful Christmas!"
theme_description: "A short subtitle shown under the title and in search results."
pdf_file: content/2026.pdf  # optional: adds a Print button that opens this file
---
```

The `theme` value becomes a CSS body class (`theme-christmas`, `theme-baby-girl`, etc.), letting you override CSS variables in `assets/css/main.css` for per-year color palettes without touching the shared layout.

## Customization

- Edit `_layouts/default.html` to change the overall structure
- Edit `assets/css/main.css` for styling changes. There is no build step
- CSS variables at the top of `main.css` control colors. Add a new `body.theme-*` block to create a custom palette for any year
- Update meta tags in the layout for SEO/social sharing
- The snowflakes are CSS-based (inline in `default.html`)

## The Wooden Nativity

`nativity.html` is a hidden page: click the tree emblem at the top of a card to find it (unless that card has its own Easter egg, below). It shows a nativity cut from eight stacked sheets of wood that visitors can turn and take apart.

- `assets/js/nativity/art.js` holds the cutting patterns. Edit points there to change a figure, then rebuild (below).
- `assets/js/nativity/layers.js` holds the merged outlines the page draws. It is generated, so don't edit it.
- `assets/js/nativity/scene.js` holds the wood colors, grain, lighting, and camera. The background is transparent, so the forest from `main.css` shows behind it.
- `nativity.html` takes its type, colors, and buttons from `main.css`, like the cards, and adds only the sliders and the "Make your own" panel.
- `assets/js/nativity/three.min.js` is a trimmed copy of [three.js](https://threejs.org) 0.188.0 (MIT).
- `images/nativity.jpg` is the link preview, and the picture shown when a browser can't draw 3D. Replace it if the scene changes.
- `downloads/` holds what visitors get from "Make your own": an easy PDF for younger children (`nativity-easy.pdf`, eleven big pieces), a detailed PDF for older ones (`nativity-paper.pdf`, with no arch and no inside cuts), STL files for 3D printers, and SVG and DXF files for CNC and laser cutters. The two machine downloads also hold a spacer ring and `LIGHTS.txt`, for adding LED strips.

Only a change to `art.js` needs a build. It merges each sheet into one connected outline, rounds inside corners for a 1/16 in bit, and rewrites the downloads:

```bash
cd tools/nativity
npm install
npm run build
```

To stamp the PDFs with your own name, set `SITE_AUTHOR` and `SITE_LINK` when you build, for example `SITE_AUTHOR="The Smiths" npm run build`.

The build stops with an error if any part of a sheet has come loose from the rest.

The easy PDF has its own drawings, in `tools/nativity/easy.mjs`. Rebuild it with `npm run easy`.

## Easter Eggs

The tree emblem at the top of each card opens something hidden. It is the wooden nativity unless the card's front matter names something else:

```yaml
egg_file: downloads/manger-paper.pdf
egg_label: "make a paper manger"   # read aloud by screen readers
```

- `downloads/star-paper.pdf`, one page with a big star of Bethlehem and two small ones, shaped by creases alone. `tools/nativity/star.mjs` draws it (`npm run star`). The build stops if the paper would have to stretch to fold.
- `downloads/manger-paper.pdf`, one page that cuts and folds into a manger with legs, hay, and a baby to wrap. `tools/nativity/manger.mjs` draws it. To change it, edit the sizes there, then run `npm install` and `npm run manger` in `tools/nativity`. The build stops if the pieces would no longer meet when folded, or if the legs would buckle on copy paper.

## Photo Size

Shrink photos before adding them, so cards open quickly on phones. 1600 pixels on the long side is still sharp when someone taps to enlarge. On a Mac, run this on copies, because it overwrites the files:

```bash
sips -Z 1600 -s format jpeg -s formatOptions 80 images/2027/*.jpg
```

## Photo Privacy

Phone photos often record exactly where they were taken. Run this once in each clone so GPS data is removed whenever you commit a photo:

```bash
brew install exiftool
git config core.hooksPath .githooks
```

A GitHub Action also checks every push and fails if a photo still has coordinates. That is only an alarm: by then the photo is already public. Photos added through github.com skip the hook, so strip those first with `exiftool -gps:all= photo.jpg`.

## Testing Locally (Optional)

```bash
gem install jekyll kramdown-parser-gfm jekyll-relative-links
jekyll serve
```

Visit `http://localhost:4000`

## Credits

Based on **Dimension** by [HTML5 UP](https://html5up.net), free for personal and commercial use under the [CCA 3.0 license](https://html5up.net/license) by [ajlkn](https://github.com/ajlkn/).

Nativity lettering is [Marcellus](https://fonts.google.com/specimen/Marcellus) by Astigmatic, under the SIL Open Font License 1.1.

CSS snowflakes inspired by [CSSnowflakes](https://github.com/pajasevi/CSSnowflakes).

## License

The original code is MIT (see `LICENSE`). The Dimension design it builds on is by HTML5 UP under CCA 3.0, so keep the credit. Your content is yours.
