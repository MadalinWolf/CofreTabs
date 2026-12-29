# CofreTabs website package

Static landing page for CofreTabs. The files are prepared for publication at
`https://madwolfstudios.com/projects/cofretabs`; deployment remains an owner/host
action.

## Contents

```text
website/
  index.html              root redirect stub → /projects/cofretabs
  cofretabs.html          legacy /cofretabs redirect stub → /projects/cofretabs
  cofretabs/index.html    clean-URL legacy redirect → /projects/cofretabs
  projects/cofretabs/
    index.html            the canonical CofreTabs product page
    assets/               page-local screenshot gallery (15 PNG captures)
  privacy.html            standalone policy
  styles.css              all styling, no external CSS (seven theme blocks)
  theme.js                local theme bootstrap and selector (7 themes)
  assets/                 logo, favicon, icons
  README.md               this file
```

No web fonts, no analytics, no third-party requests. The pages use one small
local script for the **seven** theme choices (Dark, Light, Blush, Obsidian,
Porcelain, Lavender and Midnight — mirroring the extension) and work from any
static host. The theme selector sits in the header next to the navigation and
persists in `localStorage`.

The canonical page covers: hero + Save & Close preview, What's new in v1.4.0,
the full feature set, a varied screenshot gallery (different features in
different themes, plus v1.4.0 productivity captures), the theme legend, the
dev log from v1.0.0 to v1.4.0, how it works, privacy (including the optional
`tabs`/`bookmarks` permissions), install instructions with every release
download, release status and an FAQ.

## Preview locally

From the repository root:

```sh
node -e "const http=require('http'),fs=require('fs'),path=require('path');const root='website';http.createServer((req,res)=>{let p=path.join(root,decodeURIComponent(req.url.split('?')[0]));if(req.url==='/'||!path.extname(p))p=path.join(root,'index.html');fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);res.end('not found');return;}res.writeHead(200);res.end(b);});}).listen(8080,()=>console.log('http://localhost:8080'))"
```

Then open `http://localhost:8080/projects/cofretabs/`.

## Tests

`npm test` includes `tests/website.test.mjs`, which asserts the canonical
URL, the seven themes in HTML/CSS/JS, the redirect stubs, every release
download link, that all gallery images exist locally, and that no remote
scripts, fonts or analytics are referenced.
