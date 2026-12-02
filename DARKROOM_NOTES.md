# Darkroom

## Repository survey

The root of this checkout is the static site for keithgong.com. Each HTML file is a route. The former desktop home contains its own hero, navigation and a React/Babel tweak panel loaded from a CDN. Photo, Editorial, Commercial, Profile (cv.html) and Contact are standalone HTML, CSS and browser JavaScript. The pages redirect small screens to corresponding files under mobile-site/. The repository has no package manifest, installer, build tool, typecheck script, lint script or server rendering.

Photo is one ordered collection of 23 pictures. Its lightbox uses the full URL from each PHOTOS entry, including the thumbnail for Moses. Editorial has one project, Selin Magazine, with five images and the credit “September Issue · 2025”. The same editorial images exist in thumbs/_selin.json. Commercial contains film work and remains in the existing site. The original home gives the location as “New York / Shanghai”. The galleries supply empty alt strings and no separate photographer credits for individual pictures.

## Implementation decisions

- The new index is the darkroom. light.html preserves the former desktop home and its mobile redirect. The galleries keep their original URLs. The LIGHT switch and a texture failure both open the gallery for the current series. The desktop gallery wordmark opens the former home.
- Preserve the existing Photo collection as a single series. The browser measures each series from its images, assigns the darkest to Zone 0 and the lightest to Zone X and disables unused zones. Horizontal image navigation follows the gallery order. The keyboard also offers a pour gesture and the same light and flash actions as touch.
- Store development and solarization in sheet coordinates so the marks follow the paper through a resize. The active page keeps up to twelve images in GPU memory, including the current image. An evicted print starts fresh. Same-tab gallery trips checkpoint the two half-float print channels in IndexedDB, keyed to a sessionStorage token. The current series and frame return with the print. Private browsing can fall back to the in-memory cache. The mode preference uses local storage.
- The paper fits inside the viewport on narrow screens while keeping its aspect and border. Image pixels in full light come from the original gallery source. No runtime package, generated photograph or change to hosting is needed.
