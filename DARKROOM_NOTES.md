# Darkroom

## Repository survey

The root of this checkout is the static site for keithgong.com. Each HTML file is a route. The former desktop home contains its own hero, navigation and a React/Babel tweak panel loaded from a CDN. Photo, Editorial, Commercial, Profile (cv.html) and Contact are standalone HTML, CSS and browser JavaScript. The pages redirect small screens to corresponding files under mobile-site/. The repository has no package manifest, installer, build tool, typecheck script, lint script or server rendering.

Photo is one ordered collection of 23 pictures. Its lightbox uses the full URL from each PHOTOS entry, including the thumbnail for Moses. Editorial has one project, Selin Magazine, with five images and the credit “September Issue · 2025”. The existing editorial page and thumbs/_selin.json contain the same five originals. Both the desktop editorial gallery and darkroom now read the JSON image list embedded in editorial.html, so the darkroom works on static hosts that omit underscore-prefixed files. Commercial contains film work and remains in the existing site. The original home gives the location as “New York / Shanghai”. The galleries supply empty alt strings and no separate photographer credits for individual pictures.

## Prints under water

### A. Tray floor and paper

The tray is 3 by 2 world units. The orthographic texture is 2048 × 1365. Its RGB channels store the underwater materials. Its alpha stores depth, including edge coverage. Shadows darken earlier layers without altering their depth.

- Sine-profile ribs on the dark plastic repeat every 6% of the tray's long side. Each photograph keeps its original proportions and orientation inside a border 5% of the paper's short side. The tray uses textures up to 512 pixels on the long side. The viewer uses the original.
- Five piles use seeded Gaussian offsets, angles up to 18° in either direction and three sizes in the ratio 1, 0.8, 0.62. Combined paper area is 55% of the floor. Overlaps reduce the covered area to roughly 44%. Soft separation keeps the centers accessible. The walls contain even tilted corners.
- The stacking order sets depth from 0.15 at the surface to 1 on the floor. Raising a print updates its depth and shadow. Shadows spread and soften closer to the surface, falling away from the lamp onto deeper prints. Depth mixes in up to 35% liquid tint. Fiber variation, a slight curl and light on the facing edge give blank sheets texture.
- A 2.5-second diagonal pour starts developing the closest 14 prints. The pointer adds up to 40% light to the 60% ambient level. First contact sets a local origin. Development spreads from there at up to 0.5 per second. Flash adds the remaining undeveloped fraction to solarization. Gallery and keyboard order are independent of stacking order.

### B. Water height

A 384 × 256 height field replaces the screen-space dye solver. Two CPU arrays hold the current and previous heights. The wave equation uses a four-neighbor Laplacian and damps velocity by 0.992 per step at 120 Hz. Pointer speed sets the drop strength. Moving prints leave small wakes. A lift and a landing displace water in opposite directions, including a ring that starts around the paper's perimeter.

The GPU computes the gradient and Laplacian, adding two animated octaves of periodic height noise. Even undisturbed water bends the reflection and casts moving light patterns. Keeping the original heights on the CPU lets the pointer sample the same field without GPU readback.

### C. Camera and water surface

The camera has a 35° vertical field of view and looks down at 58° from horizontal. The near rim spans about 85% of the frame. On wide, short screens the camera backs up to leave room for the header and caption. Portrait screens view the same tray from its short edge. The two offscreen targets transpose, and the photographs stay upright.

Screen rays intersect the water, the sloped inner walls, the rolled rim and the outer wall above a dark bench. The rim and floor are 0.18 units apart. The thin waterline follows the rounded corners.

The water normal offsets the entire underwater image according to depth. The height Laplacian modulates caustic brightness between 0.6 and 1.8. Absorption attenuates RGB by (0.90, 0.80, 0.80). Fresnel reflection shows a dim room and one soft red rectangular light toward the far side. Sharp glints have exponent 200. After exponential tone mapping at exposure 1.4, a display curve raises the pale paper while keeping the darkest tones close to black. A soft vignette and grain finish the image. There is no bloom.

The cursor uses the same ray and a bilinear estimate of the refracted position, then checks the topmost print. Drag distance is measured in CSS pixels. The four projected corners of a lifted print straighten and grow into the viewer over 600 ms. The rest fades to black. The decoded original appears when the lights are on. The print stays developed when it returns.

### Settings for visual review

Edit `WATER` in `darkroom/config.js` and reload. Red is the default. Amber is available through `SAFELIGHT_PRESET` only.

| Setting | Default | Effect of increasing it |
| --- | --- | --- |
| `reflection` | 12 | Brighter reflected panel near the far edge |
| `glint` | 0.32 | Stronger sharp highlights |
| `refract` | 0.13 | More sideways displacement of paper edges and ribs |
| `caustic` | 0.055 | More contrast in the moving underwater light |
| `roughness` | 0.025 | More surface movement and a more fragmented reflection at rest |

The first render had subdued paper and a faint rim. The final tuning brightens both, increases the reflected panel intensity and reduces the idle wave slopes. The paper is red-lit, so its highlights look pale pink.

### Performance and persistence

The screen pixel ratio is capped at 2. If the mean visible frame interval over a rolling two seconds exceeds 20 ms, both offscreen targets halve their long sides, to 1024 and 192. The wave heights and velocities are resampled. This happens at most once per page load. Simulation pauses in a hidden tab and rendering stops while a color original is stationary.

A new tab-scoped storage key isolates tray-space positions from the former screen-space layout. It preserves stacking order, development, solarization and poses on return from a gallery. Individual image titles are absent from the site data. Captions show the series with the available editorial credits or the site owner's name.

## Local preview and controls

Run `python3 serve.py` from this checkout and open [the local darkroom](http://127.0.0.1:8000/?mode=dark). This explicitly selects DARK. Otherwise the saved LIGHT preference or the reduced-motion default can take you to the gallery. Missing WebGL2, unavailable float render targets, context loss or inaccessible textures also fall back to an existing gallery.

The local server binds to loopback. It sends `Cache-Control: no-store, no-cache, must-revalidate` for HTML, CSS and JavaScript and ignores conditional timestamps for those files. The home page versions the stylesheet, entry script and module imports together. No hosting settings changed.

- Move to illuminate and develop. Stir to move nearby prints. Dragging a print more than 6 px raises and moves it. A stationary press on empty liquid flashes after 500 ms.
- F flashes, P repeats the pour from the current positions, and R clears exposure and solarization. Tab lights a print. Enter or Space opens it.
- Click or tap to open. Left, Right or a horizontal swipe follow the original Photo and Editorial order. Escape or a click returns to the tray.

## Verification

Chromium on an Apple M1 Pro with ANGLE/Metal rendered the desktop and emulated touch layouts. Controlled comparisons removed one shader term at a time. The browser also compared all 28 images with the gallery originals. The head-down pose in the first Photo and on the Selin cover matches the sources.

| Check | Result | Observation |
| --- | --- | --- |
| A continuous reflection over floor and paper | Pass | Largest changes in the far quarter, including areas that straddle paper edges |
| Whole edges move under ripples | Pass | A drop displaced the silhouettes in an isolated depth rendering |
| Moving caustics | Pass | Brightness changed across the floor, blank sheets and developed prints |
| Tray construction and perspective | Pass | Ribs, inner wall, waterline and rim visible. Far plane width about 78% of near width at 1440 × 900 |
| Bright paper | Pass | Median brightness 112 on blank paper, 28 on printed areas and 18 on the floor on a 0–255 scale. Specular peaks can be brighter |
| Picking and dragging | Pass | On over 41,000 samples near still and disturbed water, picking agreed with rendered depth within one CSS pixel. All 28 prints were reachable |
| Clean color viewer | Pass | Unfiltered original, arrow keys, touch swipe, Escape, click and both ripples |

The Chromium headless shell averaged 119.6 animation callbacks per second over seven seconds at 1440 × 900 CSS pixels at DPR 1 and 2, including pointer motion. Median interval was 8.3 ms and the 99th percentile was at most 9.3 ms. This measures browser scheduling on one machine. Both targets halved during a forced slowdown. Chromium also passed normal reload, console, flash, storage, reduced motion, graphics fallback and LIGHT/DARK checks. Safari and physical phones remain unverified.

TypeScript `--allowJs --checkJs --noEmit` and ESLint's recommended rules passed on the darkroom modules and shared gallery data. This static repository has no dependencies to install or build script to run. Static checks cover local references on 13 HTML pages, the versioned imports, Python server syntax and the site archive. Cloudflare's hosted email decoder is outside the checkout.
