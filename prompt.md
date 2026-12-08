Create a single self-contained HTML file using Three.js.

Your task is to build a visually striking, intricate, and polished cinematic scene: a futuristic UFO landing sequence in a daytime forest clearing. The result should feel deliberate, elegant, and high-end, with strong composition, beautiful lighting, refined materials, and tasteful shader work. 

General requirements:
- Use Three.js only, in one HTML file
- The file must be directly runnable in a browser when opened locally or served with a simple local server
- No external 3D assets
- No textures
- No GUI
- No postprocessing
- All visual richness must come from geometry, lighting, materials, animation, and custom GLSL shaders

Overall artistic goal:
- The scene should feel cinematic, futuristic, mysterious, and beautiful
- It should have layered detail, not just a few primitive shapes dropped into space
- The composition should clearly direct attention to the forest clearing and the descending UFO
- The palette should remain disciplined: natural greens, earthy browns, soft daylight tones, silver/graphite metallic UFO surfaces, restrained cyan sci-fi energy accents
- The image should be beautiful from the initial camera angle without requiring user interaction
- The design should be intricate, but not cluttered

Scene: environment and composition
Build this exact environment centered at the origin:

1. World / atmosphere
- Create a bright daytime environment with a clear sky feel using only geometry, color, and lighting
- Use a light sky-colored background
- Add a very large ground plane centered at the origin
- The center of the scene should be a forest clearing suitable for landing
- Surround the clearing with a dense ring of stylized but beautiful forest elements so the scene feels enclosed by nature rather than empty
- The environment should feel rich and intentional, not sparse

2. Forest clearing landing area
- Create a circular clearing at the center
- The clearing should read as a landing target, but it should feel naturally integrated into the forest rather than like a built sci-fi pad
- The ground in the clearing should be flatter and more open than the surrounding area
- Add subtle concentric disturbance patterns, compressed grass-like structure, stones, roots, shallow grooves, or a carefully designed energy-marked landing zone embedded into the clearing
- The center of the clearing should contain an energy-related design element that can support a custom animated shader, but it should remain elegant and believable within the natural setting
- The clearing must clearly read as the focal landing zone

3. Forest environment detail
Add a restrained but detailed set of supporting natural and semi-unnatural structures around the clearing:
- A surrounding arrangement of trees of varying heights around the clearing
- Trees should be built procedurally from geometry only
- Include trunks, layered canopies, and some variation in scale and form
- Add shrubs, rocks, low plants, roots, stumps, or small ground forms near the edges of the clearing
- Include a small number of tasteful environmental storytelling elements such as a few disturbed stones, slight ground deformation, or subtle sci-fi traces near the center, but do not overcrowd the scene
- Everything added must reinforce the forest-clearing setting and remain visually coherent

UFO design requirements
The UFO must be significantly more detailed than a simple disc. It should look intentional, layered, and premium while still being built entirely from procedural geometry.

1. Core silhouette
Build a UFO that includes:
- A broad flattened metallic disc body
- A smaller upper dome canopy
- A defined lower underside assembly
- A ring of small cyan lights underneath
- A center underside glow or energy-emission region
- The silhouette must be elegant and recognizable from the starting camera view

2. Required structure
The UFO must include visible layered construction, such as:
- Outer rim banding or segmented rim structures
- An upper hull and lower hull with distinct profiles
- A glass-like cyan dome on top
- Mechanical or architectural underside detail, such as concentric rings, inset panels, struts, or emitter-like geometry
- At least one additional fine-detail layer beyond the basic hull and dome so it feels intricate rather than primitive

3. UFO placement
- Initial UFO position: (0, 6, 0)
- Final landed position: (0, 0.9, 0)
- The UFO must remain horizontally centered above the clearing while descending
- The UFO must visibly land in the clearing

Shaders: must be beautiful, detailed, and clearly visible.

You must include at least 3 clearly visible custom shader-driven effects:

1. Dome shader
- The UFO dome must use a custom shader
- It should create a refined cyan-tinted Fresnel / rim glow effect
- It should feel luminous and glass-like
- It should have subtle internal variation or animated energy depth, but must remain elegant and not noisy

2. Clearing energy shader
- The center area of the clearing must use a custom animated shader
- The effect should suggest controlled sci-fi energy interacting with the natural ground: faint rings, flowing field lines, subtle pulses, interference, or scanning motion
- It must be detailed enough to feel sophisticated
- It must remain restrained and readable from the camera, not become chaotic

3. UFO underside energy shader
- The underside center of the UFO must use a custom animated glow or beam-like energy shader
- It should feel like a propulsion or landing stabilization system
- It should visibly animate during descent
- It should still look good after landing, possibly in a calmer idle state

Shader quality requirements:
- Shader effects must be smooth, elegant, and aesthetically cohesive
- Avoid random noise, harsh flicker, or chaotic patterns
- Animation must be time-based and fluid
- Effects must be visible from the main camera without overwhelming the scene
- Shader code should be real, functional, and integrated into the materials

Materials and surface quality
The scene should look materially rich even without textures.

Use material variation intentionally:
- UFO metallic surfaces should read as silver, brushed alloy, or cool graphite
- Tree bark, leaves, rocks, soil, and clearing elements should all feel materially distinct
- The forest floor should feel natural and layered
- The clearing should feel believable but special
- Glass, metal, plant, earth, stone, and energy elements should be visually distinct
- Use physically plausible lighting and material choices where possible
- Avoid flat, lifeless materials

Lighting requirements
Lighting must be beautiful and carefully composed.

Required lights:
- Strong daylight-like main light representing the sun
- Soft ambient or hemispheric fill to keep forest detail readable
- A restrained cyan point light at the center of the clearing or under the UFO
- Shadows enabled where practical

Additional lighting guidance:
- The scene should clearly read as daytime
- Lighting should create beautiful contrast between open clearing and shaded forest edge
- The UFO should look dramatic during descent even in daylight
- Cyan energy should softly influence nearby forms without overpowering the natural palette
- Shadows should improve depth, realism, and composition

Shadow requirements:
- Ground must receive shadows
- UFO, trees, rocks, shrubs, and any relevant scene detail must cast shadows where appropriate
- Shadows should improve depth and realism

Camera requirements:
- Use a PerspectiveCamera
- Initial camera position: (7, 5, 9)
- Camera should look at approximately (0, 1, 0)
- The initial composition must immediately showcase the full story: UFO above the clearing, forest framing the scene, readable ground detail, strong silhouette, and beautiful daylight
- Include OrbitControls
- The scene must still look good without touching the controls

Animation requirements
The animation must feel cinematic and intentional, not mechanical or abrupt.

1. UFO landing motion
- UFO starts at y approximately 6
- UFO ends at y approximately 0.9
- Total descent duration: about 6 seconds
- Motion must be smooth and continuous
- No teleporting
- The UFO must remain centered over the clearing in x and z during descent
- The descent should feel controlled and believable

2. UFO motion character
During descent:
- Include gentle hover-like vertical micro-motion
- Include slow rotation around the y-axis
- Optional subtle tilt correction is allowed if tasteful and restrained

After landing:
- The UFO must stop descending
- It should transition into a very subtle idle hover or powered-down settled state
- The post-landing motion amplitude must be much smaller than during descent

3. Environmental animation
- Shader effects must animate continuously and smoothly
- Trees or foliage may include very subtle wind motion if implemented tastefully
- The clearing energy may respond subtly to the UFO during descent if implemented tastefully

Final instruction:
- Write the complete result to a single HTML file