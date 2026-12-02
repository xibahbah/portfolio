# Darkroom gallery

This revision stays on the local `darkroom` branch. The site is static. The original photographs, films, gallery order, credits, LIGHT pages and hosting configuration are unchanged.

## Color and development

- The field starts at neutral Rec. 709 gray, calculated as `0.2126 R + 0.7152 G + 0.0722 B` with no contrast curve. Pointer proximity eases saturation up to 0.30 and back. The frontmost mesh wins a hit where two works overlap.
- The selected work uses a fresh, empty developer mask from the first frame of the approach. There is no change of treatment at arrival. Click or tap records the contact in the bent panel’s own UV coordinates. The developer clock starts when the camera settles. Rubbing adds strokes with inertia and a feathered noise contour. Color returns behind the advancing liquid, without an outline. A keyboard opening with no contact starts at the center after 600 ms.
- The mask controls only the mix of gray and the source RGB. Opening an already monochrome source preserves its original tones. Other pictures and the lettering recede during inspection. The original is sampled at the physical display size on an sRGB canvas and then shown as an unfiltered DOM image. A cached preview can cover a slow original download.
- `KEEP_COLOR_AFTER_OPEN` in `darkroom/config.js` defaults to `true`. Arrival counts as opening, even if the visitor exits before the wash finishes. Returning to the field restores that work’s original color. Stable work IDs and position are saved in tab-scoped session storage. Reopening starts the reveal again. Set the flag to `false` for an always-monochrome field with hover color. If storage is blocked the current visit still works in memory.

## Composition and type

Works occupy a staggered aisle in catalog order, 1 unit tall and 1.3 units apart in depth. The field camera sits at y = 0.2, tilted down 4°. A shifted lens reserves space for the DOM header, footer and water. Each outgoing work eases sideways while its depth stays bounded. Early works reappear in the background of the last few stops, without duplicate entries. Wheel travel stops at the ends. Left and Right wrap during inspection. Escape returns to the field.

Lower edges stay 0.15–0.40 units above the water, allowing for tilt, twist and corner lag. On narrow screens the foreground sits a little lower than the back row to reduce occlusion by landscape images. Inspection allows extra space for stacked mobile credits and film controls.

The LIGHT site’s Helvetica Neue stack is rasterized to transparent canvas textures, cached ahead of travel and reflected with the panels. Section titles stand at the waterline at 70% white. Their preferred height is 0.90 units, reduced to clear adjacent images and numbers. PHOTO and DITTO are about 0.8 units in the 1440 × 900 view. SELIN MAGAZINE and — SEPTEMBER 2025 share a smaller two-line block. The headings shift toward the center on phones. Camera-facing numbers use a height of 0.05 units.

## Where effects are drawn

- The sky, 400 fine particles, water and lettering draw before the direct photographs. Particles brighten within 1 unit of a panel. Grain at 1.5% is confined to the background behind the water. There is no full-screen filter, panel tint, luma transparency or overlay on the image.
- Opaque panel interiors retain the distance gain from the previous pass, with 1 through 3 units, 0.25 at 9 and black at 14. Depth of field has a 2-unit sharp band and maximum mip bias 3. Whole-mesh picking includes black pixels and the outer edges.
- The main WebGL2 canvas requests MSAA. At the silhouette only, premultiplied coverage transitions over roughly 1.5 physical pixels using `fwidth`. Textures use trilinear mipmaps and the supported maximum anisotropy up to 8×. At steep angles a small footprint-dependent mip correction prevents shimmer during minification. It has no effect on the flat inspection view. Both drawing-buffer dimensions track the CSS size times DPR, capped at 2, including display changes without a resize event.
- If the rolling two-second average frame interval exceeds 20 ms, a stationary mirror can be reused for up to 33 ms. Water continues to animate and the photographs keep their full drawing-buffer resolution.

## Water plane revision

Only the reflection module changed in the running site. The panel shader, layout, typography, camera and input handlers are unchanged. This section supersedes the earlier water settings and measurements.

- Intersect the interpolated eye ray with y = −1.4. Evaluate two swells and four ripples around the +Z wind axis. Swell speeds of 0.058 and 0.062 units/s straddle 0.06 to keep all six speeds distinct. Analytic gradient noise breaks up the crests. A slower 4-unit wind field varies ripple intensity and bends propagation slightly. Subpixel waves fade before aliasing.
- Keep eight world-space ring sources. Radial slopes expand at 0.6 units/s and reach zero at 3 s. Pointer picking retains its existing 10-unit reach. The visible water extends to 14 units, fading from 11.5. Reduced motion freezes the field and clears wakes.
- The half-resolution mirror receives a mip chain on each refresh. Horizontal and vertical lookup offsets use normal slopes scaled by 0.03 and 0.20. Eight jittered Gaussian taps stretch vertically up to 7% of frame height. Mirror alpha records height above the base. Together with plane depth this keeps roughness near 0.1 at each base and raises it toward 1 in the foreground.
- Mix body RGB 0.006 with reflected light by Schlick Fresnel. Use a gamma-2 approximation for linear-light averaging to preserve fine reflected strokes. Empty rays sample a sky from 0.035 to 0.012. Add a 0.25 coarse mip of the same distorted mirror for spill. Retain the faint horizon and footer fade. The previous color pools, grain on the water and horizontal wave offset are gone. Shared legacy brightness, ripple and spill settings are unused by this shader.

### Water checks

Typecheck, lint and build passed. The static build checked 215 references and all 32 works. All eight existing renderer checks passed. Desktop and emulated portrait captures had no WebGL errors.

| Check | Result | Evidence |
| --- | --- | --- |
| a. Irregular reflection | Pass | Gallery captures show broken crests alternating with calm stretches. Switching water off left all 513 interior samples of monochrome panels unchanged. |
| b. Perspective | Pass | Visually confirmed finer waves at the far edge in the gallery and a diagnostic normal view. |
| c. Vertical stretch | Pass | Reflected PHOTO strokes and bright photo detail are sharpest near their bases and soften vertically toward the viewer. |
| d. Fresnel falloff | Pass | A centerline probe measured 0.56 in the far water and 0.075 in the foreground. |
| e. Empty water | Pass | The faint horizon is visible. Empty water measured 7/255 in the distance and 2/255 nearby. |
| f. Pointer rings | Pass | A single pointer wake changed an elliptical area spanning 402 × 137 px at 0.9 s and 715 × 257 px at 2 s. At 3.01 s the difference from still conditions was zero. |
| g. Frame rate | Pass on the tested laptop | M1 Pro, Metal, headless Chromium, 1440 × 900 CSS. Travel averaged 120.0 and 119.7 animation callbacks/s at DPR 1 and 2. With GPU synchronization at DPR 2, the 95th percentile over 787 frames was 9.7 ms, maximum 28.1 ms. Physical display timing was not measured. |

## Collection and navigation

There are **23 Photo images, 5 Editorial pages and 4 Commercial films**. All 32 works can be opened. The four posters lead to inline playback and the corresponding Commercial project links. The first photograph’s head-down pose is in the source. Texture rows are uploaded in source order.

To add a Photo, put the file in `website/` and fill one of the 30 empty `photoSlots` in `gallery-data.js`, for example `{full: "website/new-photo.jpg", title: "Title"}`. Optional keys include `thumb`, `alt`, `width` and `height`. Empty slots are invisible, allocate no texture and take no input.

## Local checks from the previous gallery revision

Start `python3 serve.py` and open [the gallery](http://127.0.0.1:8000/?mode=dark). The server sends no-cache headers. The import map versions the gallery modules. The [local WebGL tests](http://127.0.0.1:8000/scripts/check-render.html) report per-pixel color errors, opacity and rotated texture samples. The test page is excluded from production.

On Node 22, `npm install --offline --no-audit --no-fund`, `npm run typecheck`, `npm run lint` and `npm run build` all passed. The build checked 216 local references and produced 94 files, including 13 HTML pages, in `dist/`. No push or deployment was made.

| Check | Result | Evidence |
| --- | --- | --- |
| a. Field and opening | Pass | On work 11 the pointer reached 0.299 saturation and eased back below 0.001. Both test points stayed gray in flight. At 590 ms after arrival the clicked point was RGB (29, 93, 114) and the far point was still (172, 172, 172). The automatic center wash began at 0.60 s and the DOM original appeared at 2.38 s. Rub, return, reload and both settings of the session flag passed. |
| b. Edges and oblique textures | Pass | 4× MSAA and 8× anisotropy on the test device. Across 24 oblique poses per density, the rotated silhouette had intermediate coverage and a one-texel checker pattern held at 128/255 at DPR 1 and 2. The app also resized correctly at DPR 1.25 and capped an emulated DPR 3 at 2. |
| c. Visible works and UI clearance | Pass | 125 positions across 8 viewport sizes from 320 × 568 to 1920 × 1080. Counting works with at least 12 visible points on a 7 × 6 interior grid gave 5–7 at a time. Outside inspection the tallest measured panel occupied 39% of frame height. Minimum measured clearances were 98 px above and 109 px below, with a conservative depth bound of 2.96 units. |
| d. Water | Pass | At four stops, turning off the mirror, removing light pools or adding wakes left 2,283 interior photo samples unchanged. The sample below work 11 changed from gray (36, 36, 36) to cyan (8, 32, 36) when opened. Wave changes stayed below the horizon. |
| e. Reflected titles | Pass | Separately removing each heading at stops 01, 24 and 29 changed pixels both above and below its base. All three were visible and reflected in desktop and portrait phone captures. |
| f. Completed color | Pass | Compared the completed WebGL image just before the DOM swap with an independently decoded original drawn to the same display size. Twenty points each on works 01, 11, 16, 24 and 32 gave a maximum difference of 2/255 in any channel. Two further originals at native pixel alignment matched exactly, including an ICC-tagged PNG. |
| g. 60 fps | Pass on the tested laptop | Apple M1 Pro and headless Chromium with native Metal, 1440 × 900 CSS pixels, full quality, water enabled. Travel through 32 stops averaged 119.8 animation callbacks/s at DPR 1 and 119.4/s at DPR 2, with a 9.3 ms 95th-percentile frame interval. A separate run waited for GPU completion over 822 frames at DPR 2 and took 7.7 ms at the 95th percentile. |

The four films played and their original links resolved. The built site, touch emulation, orientation changes, LIGHT/DARK, context loss and missing WebGL were checked. Reduced motion defaults to LIGHT and allows a stationary DARK view. Browser timings measure rendering and animation callbacks. Physical display presentation, Safari and real phones were not measured.
