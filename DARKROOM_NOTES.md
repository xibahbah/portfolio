# Darkroom gallery

The homepage presents opaque photographs above a black reflecting plane. The original images, films, credits, gallery order, LIGHT routes and 30 future-photo slots are unchanged.

## Photographs

- The direct panel pass writes opaque RGB and depth across the whole rectangle. Picking intersects the complete mesh, including pure black pixels, edges and corners. `ALPHA_FROM_LUMA` is set to false. The luminance mask, histogram, tint, halo and edge feather were removed entirely.
- Each panel uses one brightness multiplier for all three channels, based on the distance from the eye to its center. Its value is 1 through 3 units, 0.25 at 9 units and 0 at 14 units. The intervals use smoothstep interpolation. Distant black panels continue to occlude the scene.
- Depth of field uses `clamp((abs(distance - focus) - 2) / 6, 0, 1)` times a maximum mip bias of 3. The two-unit band around focus has no extra blur. Direct panel samples bypass atmospheric color, vignetting, tone mapping and water displacement.
- The camera retains inertial travel and approach. In the field its height is 0.2 and its downward pitch is 4°. The 16 × 20 mesh stays between y = −0.9 and 1.1, including its corners. Sway is half the previous amplitude and twist is capped at 3°. During inspection the panel faces the camera and settles flat.
- The header and captions use the LIGHT gallery’s Helvetica Neue stack and white/gray palette. The screen gradients, red UI, flash and solarization were removed. Film playback controls are offered in the caption, clear of the poster.

## Space and water

The background is #050505 with a 3% vignette confined to the background shader. The renderer draws 400 neutral gray-white specks, each 1–2 physical pixels wide and at most 0.25 alpha. Specks are depth-tested before opaque water and panels are drawn, so a foreground speck cannot brighten a photograph.

`REFLECTION` in `darkroom/config.js` enables the plane at y = −1.4. The reflected view uses the real camera matrix mirrored about the water and an RGBA8 target with its own depth buffer, at half the drawing buffer width and height. A separate channel in this target stores distance up the panel from its base and controls blur. The real panel always writes opaque alpha.

Only the polygon representing the water samples this texture. Reflection brightness is 0.35 multiplied by the Fresnel response and distance attenuation. It fades to black by 10 world units. Two scrolling noise octaves distort the lookup at amplitude 0.012. A ray intersecting the water places the pointer wake in world coordinates. Camera speed sends out its own waves. There are no shafts, sparkles, fog or caustics. With reflections disabled the app allocates no mirror target. If the rolling two-second frame average exceeds 20 ms, a stationary camera can reuse the mirror for up to 33 ms. The plane and its ripples still draw every frame, and the real photographs keep their full resolution.

Perspective determines how much of each reflection is visible. In the measured resting views, the water occupies about 37% of a desktop frame and 32% of a portrait phone frame, with the far edge fading out. A close panel’s mirrored image can extend below the viewport.

## Inspection and navigation

Scroll or swipe to travel. Click any part of an image, or press Enter, to approach. The opened image starts in normal-contrast black and white. Clicking or rubbing applies its local developer mask. Enter drops developer at the center. With no input the drop starts after 600 ms and the clean color image appears about 2.4 seconds after arrival. Left and Right open adjacent works. Escape or click returns to the field. Commercial posters have a Play film control and a link to their original project.

The original is resampled once at the physical inspection size using a high-quality sRGB 2D canvas. A fractional UV window accounts for subpixel placement. This avoids discrepancies between WebGL mipmap minification and a display-size reference, particularly at hairlines and other high-contrast detail. Resizing refreshes the inspection texture. The finished viewer uses the unfiltered original DOM image. If the original request is still pending, the cached preview covers the transition. No photo was re-encoded or replaced in this pass.

## Adding work

There are **23 Photo images, 5 Editorial pages and 4 Commercial items**, giving **32 active works**. For a new Photo, place the image in `website/` and fill an empty `photoSlots` entry in `gallery-data.js`, for example `{full: "website/new-photo.jpg", title: "Title"}`. Optional keys are `thumb`, `alt`, `width` and `height`. Empty slots do not allocate textures, appear in the count, or take pointer or keyboard input.

## Running and testing

Run `python3 serve.py` and open [the darkroom](http://127.0.0.1:8000/?mode=dark). The preview server sends no-cache headers and the import map versions all scene modules, including reflection. Reduced-motion visitors initially see LIGHT and can choose stationary, directly selectable DARK poses. WebGL capability failure or context loss returns to the existing site.

With Node 22, run `npm install`, `npm run typecheck`, `npm run lint` and `npm run build`. The static deployable site is written to `dist/` and requires no runtime packages. All four commands passed. The build contains 93 files with 13 HTML routes and validates 210 local references. This change was not deployed.

[Run the local renderer checks](http://127.0.0.1:8000/scripts/check-render.html) while the preview server is running. The checks use independent original-image samples, show individual RGB values and report unavailable WebGL as unverified. These files are excluded from the production build.

| Requested check | Result | Measurement |
| --- | --- | --- |
| a. Color fidelity at inspection | Pass | Five works including a film poster were sampled at the centers of a fixed 5 × 4 grid. The completed WebGL framebuffer was read before the DOM swap, against an independently decoded and resampled original at its displayed size. The largest difference across 100 points was 2/255 in any RGB channel. At native pixel registration, two further originals, one ICC-tagged, matched at all 40 points with 0/255 error. Their black-and-white values also matched normal Rec. 709 grayscale. |
| b. Opaque panels | Pass | All 409,600 pixels in a black test panel covered a green panel behind it. Real black corners and edges were selectable. |
| c. Clean scene | Pass | The direct view has the flat background, small neutral specks and opaque panels. Visual checks and framebuffer comparisons confirmed that reflection changes do not affect the photographs or pixels above the water. |
| d. Darkening at distance | Pass | A sample starting at RGB (195, 64, 17) measured (122, 40, 11) at 6 units, (49, 16, 4) at 9, and (0, 0, 0) at 14. All channels matched the specified scalar to 8-bit rounding. |
| e. Ripples limited to reflections | Pass | The 960 × 600 run used a 480 × 300 reflection target with depth. Switching reflection on/off left 2,481 panel samples unchanged over 11 stops. Changing wave time changed 1,768 water pixels by over 2/255 and zero pixels above the water. Both pointer and camera wakes were observed. |
| f. Collection | Pass | 32 distinct active works, with 23 Photo + 5 Editorial + 4 Commercial. All were reachable on desktop and emulated touch. All four original films played and their project links resolved. |
| g. 60 fps | Pass on tested laptop | Apple M1 Pro, headless Chromium with native Metal, 1440 × 900 CSS pixels, reflection on. Travel through all 32 averaged 119.4 callbacks/s at DPR 1 and 119.5/s at DPR 2. Travel frame interval p95 was 9.2 ms. A separate Retina run waited for GPU completion over 820 travel frames, with p95 work time 4.9 ms. |

Also verified approach, local development, DOM handoff, normal reload, reduced motion, LIGHT/DARK and WebGL context-loss fallback. Measurements cover this laptop and Chromium. Safari, physical phones and physical display presentation were not measured.
