# CofreTabs website package

Static landing page for CofreTabs. The files are prepared for publication at
`https://madwolfstudios.com/cofretabs`; deployment remains an owner/host action.

## Contents

```text
website/
  index.html         landing page
  cofretabs.html     canonical CofreTabs page at /cofretabs
  cofretabs/index.html  clean-URL redirect for /cofretabs
  privacy.html       standalone policy
  styles.css         all styling, no external CSS
  theme.js           local theme bootstrap and selector
  assets/            logo, favicon and icons
  README.md          this file
```

No web fonts, no analytics, no third-party requests. The pages use one small
local script for the four theme choices (Dark, Light, Blush and Obsidian) and
work from any static host. The theme selector sits in the header next to the
navigation and persists in `localStorage`.

## Preview locally

From the repository root:

```sh
node -e "const http=require('http'),fs=require('fs'),path=require('path');const root='website';http.createServer((req,res)=>{let p=path.join(root,decodeURIComponent(req.url.split('?')[0]));if(req.url==='/'||!path.extname(p))p=path.join(root,'index.html');fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);res.end('Not found');return}res.writeHead(200,{'content-type':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':p.endsWith('.svg')?'image/svg+xml':'image/png'});res.end(b)})}).listen(4173,()=>console.log('http://localhost:4173'))"
```

Or simply open `website/index.html` in a browser. The relative assets work
without a server. For the dedicated page, open `website/cofretabs.html`; the
`website/cofretabs/index.html` fallback supports the clean `/cofretabs` path on
static hosts that serve directory indexes.

## Deploying (owner action, not performed)

Any static host works: GitHub Pages, Netlify, Cloudflare Pages, S3, nginx.

Example with GitHub Pages after the repository is public:

1. Confirm the repository default branch.
2. Copy `website/` to the Pages source (or configure Pages to serve `/website`).
3. Add a `CNAME` only if a custom domain is verified.
4. Publish the CofreTabs page at `https://madwolfstudios.com/cofretabs`
   (`cofretabs.html`, with `cofretabs/index.html` as the clean-URL fallback).
5. Update `manifest.json` `homepage_url`, the README links and the store listing
   to the final URL.
6. Verify `privacy.html` is reachable and link it in the store listing if a
   policy URL is required.

## Before publishing

- [x] Donation URL configured: <https://github.com/sponsors/MadalinWolf>
      (pay what you want; Ko-fi, itch.io and Gumroad still planned).
- [x] Confirm `https://github.com/MadalinWolf/CofreTabs` exists and is public —
      it is published; the release link points at the real v1.2.0 release.
- [ ] Confirm the release status copy is still accurate. If the extension is
      published, update the "not yet" language and install instructions.
- [ ] Capture and add real screenshots if desired; the current page uses a CSS
      mock panel, clearly a stylised preview.
- [ ] Check the page at 360px, 768px and 1440px widths.
- [ ] Run a link check: no dead links, no placeholder donation URL in a public
      deploy unless clearly marked.
- [ ] Confirm no personal data appears in screenshots or assets.

## Design notes

- Palette: the four app themes are mirrored in `styles.css` — terminal Dark,
  paper Light, rose Blush and monochrome Obsidian.
- Type: system stacks only; no webfont downloads. The header selector persists
  the chosen theme and updates `color-scheme`/`theme-color` before paint.
- Reduced-motion media query disables the blinking cursor and scroll animation.
- Skip link, visible focus rings and semantic headings are included.
- The hero panel is CSS/HTML, not a screenshot, so it stays sharp and contains
  no personal browsing data.

## License

Site copy and assets are part of CofreTabs, MIT © 2026 MadalinWolf.
