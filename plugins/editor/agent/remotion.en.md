## Remotion project

The current project uses Remotion. Edit it the Remotion way and don't change the approach:

- Compute every frame from the current frame (`useCurrentFrame`, `interpolate`, `spring` and the like); no CSS animations or transitions, `requestAnimationFrame` or timers. Randomness uses `random(seed)`; other libraries draw from the current frame
- Shot and motion markers are `Sequence`s that only take time and hold nothing, with `name` set to `shot:<shot ID>` or `motion:<motion ID>` and the same start and end; shots go back to back, motions may overlap
- Assets go in `public/` and load with `staticFile()`
- When the project has several compositions, pass the composition id as `composition` to `grab_frames`, `check_video` and `render`; change the frame rate in the composition, not when rendering
