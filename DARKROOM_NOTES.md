# Darkroom

## Repository survey

The root of this checkout is the static site for keithgong.com. Each HTML file is a route. The former desktop home contains its own hero, navigation and a React/Babel tweak panel loaded from a CDN. Photo, Editorial, Commercial, Profile (cv.html) and Contact are standalone HTML, CSS and browser JavaScript. The pages redirect small screens to corresponding files under mobile-site/. The repository has no package manifest, installer, build tool, typecheck script, lint script or server rendering.

Photo is one ordered collection of 23 pictures. Its lightbox uses the full URL from each PHOTOS entry, including the thumbnail for Moses. Editorial has one project, Selin Magazine, with five images and the credit “September Issue · 2025”. The existing editorial page and thumbs/_selin.json contain the same five originals. Both the desktop editorial gallery and darkroom now read the JSON image list embedded in editorial.html, so the darkroom works on static hosts that omit underscore-prefixed files. Commercial contains film work and remains in the existing site. The original home gives the location as “New York / Shanghai”. The galleries supply empty alt strings and no separate photographer credits for individual pictures.

## Underwater space

The new home uses native WebGL2 with custom shaders and no new dependencies. The earlier tray, liquid height field, shadows, floating stacks and light pool are gone. The original gallery routes and photographs are unchanged.

### Camera and paper

The camera looks along −Z. Each of the 28 sheets has its own position in gallery order, spaced 1.8 units apart with up to 0.4 units of jitter. The positions alternate across the path. Portrait screens use a more vertical arrangement. Five photographs start developed, sampled randomly from five stretches of the collection. One of the first two is always developed, so both states appear on entry.

Travel uses an exponential response of 6 per second. Focus, current, parallax and return use critically damped springs. Left and Right add a slight vertical arc between photographs. The lens has a 38° field of view across the shorter screen dimension. In the field, each sheet is 1.5 units high. During approach it turns toward the camera and adjusts size to fit within 78% of the screen height and 92% of its width at a distance of 2.1 units. Passing sheets fade out before crossing the camera. A dark gradient keeps navigation and captions legible as paper passes behind them. Picking intersects the same moving 16 × 20 surface that the GPU draws, including the bend. It ignores papers lost in fog.

The field uses mipmapped textures up to 768 px on the long side. Only a focused photograph requests a texture up to 2048 px. The browser releases that texture on departure. Each image keeps its orientation and proportions inside a border measuring 5% of the shorter paper side. The first portrait's head-down pose is in the source.

### Light and depth

A red vertical gradient, exponential depth fog and six gently varying shafts fill the space. A small light texture also carries an animated caustic pattern. The pattern projects down onto world XZ with a slight bend through the liquid so upright sheets receive curved lines. Nine hundred instanced particles circulate around the viewer. Sheets away from the focal plane use coarser mip levels and softer edges. Distant particles become faint discs. A tone curve lifts the paper highlights while keeping ink and deep water dark.

### Development and color

Each open latent print has a 512 × 512 half-float state texture containing wetness, development, solarization and revealed image fraction. A click adds a Gaussian drop. A stroke joins successive pointer coordinates so it stays continuous at speed. The advancing edge follows the gradient and curl of two moving fields. Wet paper darkens by 4%, with refraction and a highlight along the front. Latent image visibility starts at 7%.

At intervals of 0.1 s, the GPU averages the four channels down to one pixel. A fence and a pixel pack buffer let the browser read those 16 bytes asynchronously. Spread speeds up fourfold above 60% average wetness. At 95% mean image formation the last wet edges clear, with a 400 ms pause before a 900 ms shift to white light and true color. The browser then places the unfiltered original image over the projected inner corners. The print returns to red-lit monochrome in the field.

A 12-print memory cache retains partial exposure while the page is open. Inactive prints pause. Evicting an unfinished print discards its wet pattern. Completed prints stay developed. Session storage also saves their IDs, average solarization and travel position across reloads and gallery visits. Partial masks stay in GPU memory and do not survive reloads. Storage failure only affects persistence.

## Local preview and controls

Run `python3 serve.py` in this checkout and open [the darkroom](http://127.0.0.1:8000/?mode=dark). The server binds to loopback and sends no-cache headers for HTML, CSS and JavaScript. The import map versions all home modules together.

- Scroll or swipe vertically to travel. Click, tap or press Enter to approach.
- Rub with the button or finger down. A single click or tap on the focused print starts a drop. Enter drops developer at the center.
- Hold empty water for 500 ms or press F to flash. Each unfinished pixel gains 0.15 development and solarization proportional to 80% of its remaining undeveloped fraction.
- Left and Right move in gallery order. Scroll, Escape or a click outside the sheet returns to the field. In full color, click anywhere to return or swipe sideways to navigate.
- LIGHT opens the corresponding gallery. Reduced motion defaults to the existing gallery. Explicit DARK uses stationary poses and fades between them. Missing WebGL2, unsupported floating-point targets, inaccessible textures or context loss return to the existing gallery.

## Settings for review

| File | Setting | Default | Effect of increasing it |
| --- | --- | --- | --- |
| `darkroom/config.js` | `SPACE.fog` | 0.22 | Hides distant papers sooner |
| `darkroom/config.js` | `SPACE.blur` | 5 | Softens image detail farther from focus |
| `darkroom/config.js` | `SPACE.shafts` | 0.14 | Brightens the six light shafts |
| `darkroom/developer.js` | `DEVELOPER.spread` | 0.06 | Moves the wet edge faster, in paper widths per second |
| `darkroom/developer.js` | `DEVELOPER.accelerateAt` | 0.6 | Delays the faster spread |
| `darkroom/config.js` | `PRINT.developmentRate` | 0.6 | Reveals the image more quickly after wetting |

## Verification

| Check | Result | Observation |
| --- | --- | --- |
| Underwater light and depth | Pass | Red fog, moving shafts, caustics, suspended particles and soft distant sheets |
| Travel | Pass | All 28 stops and projected centers reachable on desktop and emulated portrait phone |
| Approach and focus pull | Pass | Approach settled in 1.09–1.10 s in 30, 60 and 120 Hz simulations, next print in 1.06–1.07 s |
| Local development and single drop | Pass | Distant pixels stayed dry during a stroke. One central drop reached the color original in about 11 s. A corner drop on a narrow sheet took about 24 s to develop |
| Color reveal | Pass | Original URL, correct aspect ratio, no CSS filter |
| Persistence | Pass | Partial stroke resumed after switching away. Finished image survived return and reload |
| 60 fps target and console | Pass | M1 Pro, Chromium headless shell with Metal, 1440 × 900 CSS pixels, DPR 1 and 2. About 120 animation callbacks/s during travel and rubbing, no console errors |

The performance test measures browser animation timing over seven seconds per task. During forced slowdown, a rolling two-second mean above 20 ms cut particles from 900 to 450 and disabled shafts. Pixel ratio is capped at 2. The stationary DOM original and hidden tabs suspend animation. Additional checks covered phone gestures, flash, eviction, rapid navigation, normal reload, graphics fallback, reduced motion and LIGHT/DARK. Safari and physical phones remain unverified.

TypeScript checkJs and ESLint recommended rules passed. No dependency manifest or build script exists. Static validation covers references in 13 HTML pages, the versioned module graph, Python preview server syntax and the Git archive. Cloudflare's hosted email decoder is outside this checkout.
