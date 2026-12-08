# Arrival — a UFO landing in a forest clearing

A small cinematic scene built with [three.js](https://threejs.org): a silver saucer descends into a sunlit forest clearing while cyan filaments wake in the pressed grass below it. Everything is generated in code — no textures, no 3D assets, no GUI, no post-processing — and the whole scene is one HTML file.

## Watch

- **Video** — [`ufo-landing.mp4`](ufo-landing.mp4): 15 s, 1280×720, 24 fps, with a synthesized soundtrack. Rendered from the scene with [HyperFrames](https://hyperframes.heygen.com).
- **Live scene** — open [`ufo-landing.html`](ufo-landing.html) in a browser. It needs no server and makes no network requests.
  - Drag to orbit, scroll or pinch to zoom, press **R** to replay the landing.

## What is in the scene

- **The landing.** The craft starts at y = 6 and settles at y = 0.9 over six seconds, with a hover flutter, a slow spin that eases to a stop at touchdown, a small tilt correction and three legs that swing down for the last stretch. After that it stays put and its lights calm down.
- **The clearing.** Grass pressed flat in a spiral, dark grooves, leaning stones, and pebbles that lift as the craft comes down and settle once it has landed.
- **The forest.** Procedural spruces, broadleaf trees, birches, shrubs, ferns, flowers, rocks, roots and tens of thousands of grass blades, all built from geometry.
- **The craft.** Brushed-silver upper hull with panel lines, graphite lower hull, a ring of 30 rim plates with light strips, a glass dome with a core and gyro rings inside, and an underside with rings, struts, nozzles, lamps and an emitter.
- **Shaders.** Three custom GLSL effects carry the energy: the dome (Fresnel rim and a refracted inner lattice), the clearing (filaments in the grooves, spirals, a scanning sweep, interference) and the underside (emitter and beam). The sky, ground, hull panels, leaf translucency and grass motion are shader-driven too.
- **Light.** A sun from behind-left with soft shadows, a sky/ground fill, and a restrained cyan point light under the craft.

The scene was checked in headless Chromium with software rendering. Its frame rate on a real GPU was not measured; if the first seconds run slowly it lowers the pixel ratio, then the shadow resolution, then the shadow refresh rate.

### URL options

| Option | Effect |
|---|---|
| `?t=3` | Freeze the film at 3 seconds |
| `?shadow=2048` | Smaller shadow map (default 4096) |
| `?cam=x,y,z,tx,ty,tz` | Inspection camera, for example `?cam=4.4,3.1,5.6,0,0.95,0` |
| `?shot=1` | Render on demand instead of animating (used by `tools/shot.mjs`) |

## Project layout

```
ufo-landing.html        the scene: one self-contained file
ufo-landing.mp4         the film
src/                    scene source (10_core … 60_anim), concatenated by build.sh
vendor/                 three.js r187 + OrbitControls + BufferGeometryUtils as one script
tools/                  build, capture and soundtrack scripts
preview/                three stills from the scene
video/                  HyperFrames project for the film
```

## Rebuilding

```bash
./build.sh                    # src/ + vendor/ -> ufo-landing.html

node tools/build-video.mjs    # src/ -> video/assets/scene.js (the film build)
python3 tools/make-score.py   # -> video/assets/score.wav
cd video && npm install
npx hyperframes render -f 24 -o renders/film.mp4
```

The vendored three.js bundle is produced with esbuild:

```bash
esbuild vendor/entry.js --bundle --format=iife --global-name=THREE --minify
```

### About the film

The film is five shots: the descent from the opening camera, the last approach from the grass, touchdown from above, a slow orbit on the sunlit side, and the closing wide shot.

It was rendered with software GL, where the scene as shipped costs about 30 seconds per 720p frame. The film therefore uses a lighter build of the scene: matte foliage, about half the leaves, no wind, no anti-aliasing and a 1024 shadow map. The craft, the lighting and the shaders are untouched, and `ufo-landing.html` is the full scene. `tools/build-video.mjs` lists every difference. The render was done in three 5-second chunks and joined with ffmpeg.

## Credits

- [three.js](https://threejs.org) r187 (MIT), including OrbitControls and BufferGeometryUtils
- [GSAP](https://gsap.com) 3.15, bundled in `video/assets/`
- [HyperFrames](https://hyperframes.heygen.com) 0.10.15 for rendering the film
