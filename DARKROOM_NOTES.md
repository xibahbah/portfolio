# Underwater fabric gallery

The homepage on the `darkroom` branch is a volume of water containing images on translucent fabric. The original LIGHT galleries, photographs, film files, credits and page order are preserved.

## Collection and future photos

| Source on the site | What appears in the field | Count |
| --- | --- | ---: |
| Photo in `gallery-data.js` | Every image, in published order | 23 |
| Editorial in `editorial.html` | Every page of the Selin Magazine series | 5 |
| Commercial in `commercial.html` | One poster per project, with its existing movie and project link | 4 |
| **Total active works** | **One camera stop per work** | **32** |

All 23 items that previously started undeveloped are now visible along with the rest of the collection. Artwork that was photographed in monochrome retains its original tones. The upside-down pose in the opening portrait is in the original. The texture and the original have the same orientation.

**To add a photo**, put the image in `website/` and fill the first available entry under `photoSlots` in `gallery-data.js`. For example, replace `{full: ""}` with `{full: "website/new-photo.jpg", title: "Title"}`. A separate `thumb`, accessible `alt` text, and original `width` and `height` are optional. Enter paths relative to the repository root. With a separate thumbnail, enter the original dimensions for exact proportions. After saving, reload the preview. Filled slots follow the original Photo sequence, before Editorial. The desktop and mobile LIGHT photo galleries read the same list. The 30 empty entries allocate no texture, position, pointer target or keyboard stop.

Commercial uses four 768 px JPEG previews derived from the existing movie posters. They total 287 kB. The original posters and films stay at their original URLs. The title identifies each film as Video. Once open, Play film uses the original source with native controls. View in Commercial opens the corresponding project on desktop or mobile. Video bytes are fetched only on play.

## Material and motion

- **Water volume.** Halved the red contribution to the background and shafts. The upper-right source, depth haze, six bundles of rays and suspended particles establish depth. Panels and particles are composited from back to front. Fog integrates each nearby panel's dominant color along the view ray, inside a two-unit radius.
- **Caustics.** A moving, warped Voronoi pattern projects through world space onto the flexing surfaces. Its strength on fabric is half the previous strength. The light map refreshes at 30 Hz or sooner during camera travel. Far works use coarser mip levels for depth of field.
- **Fabric.** Each uncropped photograph emits its own color. There is no border. The outer 2% fades, and with `ALPHA_FROM_LUMA = true` the alpha also follows `smoothstep(0.02, 0.12, luminance)`. Dark areas in the field show the water behind them. A 16 × 16 color histogram ignores samples at or below 6% luminance and estimates the dominant color. The additive halo uses 2.2 times the panel dimensions and 0.18 peak alpha. The same color reaches nearby particles and haze.
- **Distance.** Beyond four world units, saturation is 40% and intensity is 45%. Both ease to 100% by the 2.1-unit inspection distance. The light intensity is applied in linear RGB. Original palettes are preserved.
- **Weight and motion.** The field uses a 16 × 20 mesh. Slow sway and diagonal twist share a surface with two independently damped lower corners. Larger fabrics respond more slowly to the water current. Pointer picking intersects the deformed triangles and uses a 64 × 64 luminance map to pass through dissolved black areas. Reduced motion holds the surface still and crossfades between positions.

## Opening a work

Scroll or swipe vertically to travel. Click an opaque portion of a fabric or press Enter to approach. During approach the fabric straightens. On arrival it shows the complete image in low-contrast black and white. Click, rub, or press Enter for a central drop. Each stroke runs in the fabric's own coordinates. The liquid carries momentum when the pointer stops. Four octaves of noise feather the advancing edge. There is no bright contour.

An untouched work starts a central drop after 600 ms. The front takes up to 900 ms to travel, followed locally by 320–500 ms before color begins to return. The colors settle over another 230 ms. Only the opened work owns a mask. The shader restores the original RGB in the areas reached by the liquid. After completion, a 150 ms transition hands the view to an unfiltered DOM image. If the original is still downloading, the decoded field preview covers the handoff until the original is ready. The developer clock starts on arrival and pauses while the tab is hidden.

Left and Right travel to the next work in catalog order. Escape, an outside click or scroll returns to the field. A tap on the completed image returns as well. A 500 ms hold on the opened image or the F key gives a local flash and brief photographic solarization. The original colors return as the flash fades. Flash has no effect in the field. Only the travel position persists across reloads. Each inspection starts a new color wash.

## Tuning and local preview

| Setting | File | Controls |
| --- | --- | --- |
| `ALPHA_FROM_LUMA`, `FABRIC` | `darkroom/config.js` | Black-background transparency, edge feather, halo size, strength and tint radius |
| `SPACE.fog`, `SPACE.shafts`, `SPACE.blur` | `darkroom/config.js` | Water density, shafts and depth of field |
| `FIELD`, `DRAPE` | `darkroom/camera.js` | Camera travel, fabric movement and twist |
| `DEVELOPER` | `darkroom/developer.js` | Delay, spread, feather and stroke inertia |

Run `python3 serve.py` in the repository and open [the local darkroom](http://127.0.0.1:8000/?mode=dark). The server sends no-cache headers for HTML, JavaScript and CSS. The entry page versions all darkroom modules together. WebGL2 or floating-point framebuffer failure takes the visitor to the existing LIGHT site. Reduced-motion visitors initially see LIGHT and can choose a still DARK view.

For a production bundle, use Node 22, run `npm ci`, `npm run typecheck`, `npm run lint` and `npm run build`. Publish the contents of `dist/`. All dependencies are development-only. The build checks local media and module references, Editorial JSON and the Commercial posters and film paths before copying files. No remote deployment was performed.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| a. Collection | Pass | 32 distinct IDs and 32 camera stops, matching 23 + 5 + 4. A test-only filled slot produced a 24th Photo, 33 total, with the remaining empty slots absent. |
| b. Image on every active fabric | Pass | Compared frames with and without the image pass at all 32 stops. Every work produced visible image detail. Field initialization waits for decoded thumbnails. |
| c. Self-emission and local color | Pass | For a cyan work the measured RGB contributions were +[2,20,23] from its halo and +[1,13,15] from its haze. Its nearby particles gained about [2,17,19]. |
| d. Dissolved black backgrounds | Pass | For Photo 21 all 493 sampled black points matched the water behind them. Bright subject points differed by about 149 levels on an 8-bit channel. Desktop and emulated touch tests passed through nearly black areas. |
| e. Approach bloom | Pass | At 49 corresponding points on the same work, mean luminance rose from 65 to 91 out of 255 and normalized chroma from 0.34 to 0.51 on approach from 4.25 to 2.57 units. |
| f. Local and automatic development | Pass | A dragged stroke connected its endpoints, left a remote patch dry and continued moving after release. Color followed the wet edge by 0.37–0.47 s at sampled sites. Hands-free development completed across every tested mask texel by 2.27 s. Measured DOM handoff on the first portrait at 2.38–2.39 s after arrival, or 2.39 s with the original request deliberately held back. |
| g. 60 fps target | Pass on tested laptop | Apple M1 Pro, native Metal in headless Chromium, 1440 × 900 CSS px, DPR 1 and 2. About 120 animation callbacks/s idle and 119.7/s traveling through all 32. Travel frame interval median 8.3 ms, 95th percentile 9.1 ms. Full 900 particles. Artificial slowdown triggered a reduction to 450 particles and disabled shafts. |

Also tested all 32 pick targets on desktop and a 390 × 844 emulated phone, playback of all four original movies and their project links, arrows, Escape, local flash and solarization without dismissing, normal reload, missing WebGL and reduced motion. The clean DOM view suspends the render loop. Browser timing measures animation callbacks on the tested hardware. Physical display presentation, Safari and physical phones were not measured.

Installation, TypeScript checkJs, ESLint and the static build passed. The build produced 92 deployable files, checked 206 local references and preserved all 13 HTML pages. A separate HTTP test served the built directory and opened an original at 3659 × 4735 px.
