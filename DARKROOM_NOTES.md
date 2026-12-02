# Darkroom

## Repository survey

The root of this checkout is the static site for keithgong.com. Each HTML file is a route. The former desktop home contains its own hero, navigation and a React/Babel tweak panel loaded from a CDN. Photo, Editorial, Commercial, Profile (cv.html) and Contact are standalone HTML, CSS and browser JavaScript. The pages redirect small screens to corresponding files under mobile-site/. The repository has no package manifest, installer, build tool, typecheck script, lint script or server rendering.

Photo is one ordered collection of 23 pictures. Its lightbox uses the full URL from each PHOTOS entry, including the thumbnail for Moses. Editorial has one project, Selin Magazine, with five images and the credit “September Issue · 2025”. The existing editorial page and thumbs/_selin.json contain the same five originals. Both the desktop editorial gallery and darkroom now read the JSON image list embedded in editorial.html, so the darkroom works on static hosts that omit underscore-prefixed files. Commercial contains film work and remains in the existing site. The original home gives the location as “New York / Shanghai”. The galleries supply empty alt strings and no separate photographer credits for individual pictures.

## Contact sheet decisions

- The default sheet shows Photo followed by Selin Magazine. Frame numbers run continuously from 01 through 28. The optional `SORT_BY_TONE` setting merges the two groups into a single sequence sorted by mean luminance, darkest first. Each frame retains its original title and credits.
- The browser composites gallery thumbnails into one atlas, with transparent letterboxing for blank photographic paper. Unsorted rows appear progressively. The atlas targets 512 px per cell and fits within 4096 px and the GPU's texture limit. Three columns at 700 CSS pixels or narrower give the smaller atlas cells more screen space.
- The atlas, frame labels and print coordinates start at the top left. Only screen and fluid sampling convert between top and bottom origins. Photo 01 and the Selin cover share a head-down pose in the original photographs. The cover lettering and the upright portrait in frame 04 were reference points for checking orientation.
- A broad light falloff keeps small prints legible. The paper uses the selected light and ink colors. Frame labels use ink, and navigation uses the preset's UI color. A wider pointer pour and a sweep across the visible rows spread developer over several frames. A dry, unexposed frame remains paper-colored.
- One 2048 px print state stores development and solarization. The viewport clip excludes off-screen rows and the fixed header and footer. Changing columns remaps each exposure by frame ID. The zoom uses the contained photo rectangle and switches to the decoded gallery original. Each visited lit frame becomes fully developed, including frames opened with the arrow keys.
- A single tab-scoped IndexedDB record stores the print channels, cell coordinates and a scroll anchor. A new key isolates the contact sheet from the earlier single-image cache. When storage is blocked, the active page still retains its GPU state. A gallery visit uses the original page URLs. Unsupported WebGL2, missing float targets, CORS failures and the reduced-motion default use the gallery fallback. An import map versions the revised modules together for returning visitors.

## Local preview and controls

Run `python3 -m http.server 8000 --bind 127.0.0.1` from this worktree and open `http://127.0.0.1:8000/`. Use `?mode=dark` to explicitly choose DARK after choosing LIGHT or when reduced motion is enabled.

The Amber and Red buttons switch the lamp immediately. `SAFELIGHT_PRESET` in `darkroom/config.js` defaults to `amber`. The query parameters `?safelight=red` and `?sort=tone` also work without editing files. They can be combined.

Move across the sheet to pour, hold still or press F to flash, and scroll to reach lower rows. On touch screens, drag horizontally to pour and vertically to scroll. P repeats the automatic pour over the current viewport. R clears the sheet.

Click a frame or focus it and press Enter or Space to open the original. Left and Right or a horizontal swipe change photographs. Escape or a click returns to the same scroll position.

## Verification

- Chromium compared the orientations of all 28 atlas images to their sources. The upright portrait and readable Selin lettering matched in the developed print and full-color view. All 23 Photo and five Selin frames appeared in gallery order. The tone-sorted version passed an independent luminance check.
- The desktop atlas measured 2793 × 3488 pixels. The three-column atlas measured 869 × 4096 pixels. Both layouts use 4:5 cells. A single sweep developed six frames on desktop and three on emulated touch.
- GPU readback confirmed visible-only development and flash, preserved state after responsive reflow and full development of visited frames. Browser tests covered scrolling, keyboard and touch navigation, gallery round trips, blocked storage, reduced motion, denied cross-origin textures and graphics fallbacks.
- The in-app preview and headless Chromium rendered the sheet. Touch tests used emulation. TypeScript checkJs and ESLint's recommended rules passed on the darkroom and shared data scripts. This static repository has no package manifest, install step or build command. The site runs directly from its tracked source.
