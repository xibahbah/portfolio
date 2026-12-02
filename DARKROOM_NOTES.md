# Darkroom

## Repository survey

The root of this checkout is the static site for keithgong.com. Each HTML file is a route. The former desktop home contains its own hero, navigation and a React/Babel tweak panel loaded from a CDN. Photo, Editorial, Commercial, Profile (cv.html) and Contact are standalone HTML, CSS and browser JavaScript. The pages redirect small screens to corresponding files under mobile-site/. The repository has no package manifest, installer, build tool, typecheck script, lint script or server rendering.

Photo is one ordered collection of 23 pictures. Its lightbox uses the full URL from each PHOTOS entry, including the thumbnail for Moses. Editorial has one project, Selin Magazine, with five images and the credit “September Issue · 2025”. The existing editorial page and thumbs/_selin.json contain the same five originals. Both the desktop editorial gallery and darkroom now read the JSON image list embedded in editorial.html, so the darkroom works on static hosts that omit underscore-prefixed files. Commercial contains film work and remains in the existing site. The original home gives the location as “New York / Shanghai”. The galleries supply empty alt strings and no separate photographer credits for individual pictures.

## Floating prints

- The full viewport is a tray of liquid. Red is the default. Set `SAFELIGHT_PRESET` in `darkroom/config.js` to `amber` to change the safelight. The light at (0.85, 0.15) uses WebGL screen coordinates, measured from the lower left. Surface waves, the fluid gradient and a ripple on landing break up the reflections against the #060101 base. A soft vignette darkens the edges.
- Each photograph has its own texture, paper border and soft shadow. The border is 5% of the shorter outside dimension. Source dimensions determine the inner rectangle. Photo heights were read from the originals and added alongside the existing widths to avoid rounding errors from thumbnails. Selin uses the decoded gallery images. Textures have a maximum long side of 512 pixels. Photo coordinates start at the top left. Only the whole print tilts.
- A repeatable random scatter and relaxation leave space for the header and caption. The prints share a long side calculated for 40% combined area and clamped to 12–26vh. The lower bound takes priority on narrow screens, where prints overlap more. Damped translation and rotation, drift, soft separation and walls keep them moving and reachable. Drawing order can change independently of gallery order.
- A fresh tray sweeps a diagonal over 2.5 seconds. The 14 prints closest to that path receive varying exposure. The light settles on one of them. Other prints remain blank until pointer or keyboard input. The pool radius is 24vh and paper illumination ranges from 30% to 100%. On touch screens the light stays where the finger lifts.
- Each print stores development, the nearest point of first contact in local UV coordinates, and solarization on the CPU. Exposure increases by up to 0.5 per second. The shader spreads the image from that origin with a noisy edge. At full exposure it reveals the entire image, including distant corners. Flash adds the remaining undeveloped fraction to solarization, capped at one. Fluid refraction and grain disappear in the lights-on view.
- The selected print rises and straightens over 600 ms. The surrounding tray fades out. After the light comes on, the decoded original replaces the shader image. The resting pose is preserved until the print lands and sends out a ripple. Every photograph visited stays developed.
- Only the hovered or keyboard-focused print has a caption. The site supplies series and editorial credits but no individual titles. The Photo credit uses the site owner's name. The control hint returns when no print is selected.
- Tab-scoped session storage preserves stacking order and exposure across gallery visits and reloads. Positions are restored at the same viewport size. The layout adapts when the dimensions change. This requires no GPU readback. Blocked storage affects persistence only.

## Local preview and controls

Run `python3 serve.py` from this checkout and open [the local darkroom](http://127.0.0.1:8000/?mode=dark). This explicitly selects DARK. Otherwise the saved LIGHT preference or the reduced-motion default can take you to the gallery. Missing WebGL2, unavailable float render targets, context loss or inaccessible textures also fall back to an existing gallery.

The local server binds to loopback. It sends `Cache-Control: no-store, no-cache, must-revalidate` for HTML, CSS and JavaScript and ignores conditional timestamps for those files. The home page versions the stylesheet, entry script and module imports together. No hosting settings changed.

- Move to illuminate and develop. Stir to move nearby prints. Dragging a print more than 6 px raises and moves it. A stationary press on empty liquid flashes after 500 ms.
- F flashes, P repeats the pour from the current positions, and R clears exposure and solarization. Tab lights a print. Enter or Space opens it.
- Click or tap to open. Left, Right or a horizontal swipe follow the original Photo and Editorial order. Escape or a click returns to the tray.

## Verification

Chromium with SwiftShader rendered the home page on desktop and emulated touch. Browser checks compared all 28 prints with the originals, including the readable Selin cover and an upright portrait. The first Photo and the cover include a deliberately head-down pose in the originals. No source photographs changed.

| Check | Result |
| --- | --- |
| Mostly dark frame without a sheet, grid, cell outlines or lamp controls | Pass |
| 28 individual, uncropped photographs in view | Pass |
| Light pool brightens prints and develops from first contact | Pass |
| Stirring, dragging and the click threshold | Pass |
| Visible liquid highlights and ripples | Pass |
| Clean color original, arrow navigation and Escape return | Pass |
| Normal reload of a tab that cached the old grid | Pass |

Visible paper occupied about 39% of the desktop viewport and 62% at 390 × 844. All 28 prints could be selected. Additional checks covered a 320 × 568 viewport, touch gestures, flash, early dismissal, gallery round trips, reduced motion, denied texture access, unavailable graphics features and blocked storage. Physical phones and Safari were not tested.

TypeScript `--allowJs --checkJs --noEmit` and ESLint recommended rules checked the darkroom modules and shared gallery data. The repository has no dependencies to install or build script to run. Static checks covered local references in 13 HTML pages, the versioned imports, Python server syntax and the Git archive. Cloudflare's hosted email decoder is outside the local checkout.
