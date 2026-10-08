# Rope Cut — MVP

A mobile-first physics puzzle prototype in TypeScript with zero runtime dependencies.

## Gameplay
- A brass ring hangs on ropes strung between fixed pegs. Tour 1 has five levels, and level N has N ropes, each laid through the ring at a different angle.
- The ring is strung on every rope, not fixed to any of them: it slides freely along them under real gravity (9.8 m/s², at 100 px = 1 m).
- The player can only interact by swiping. A swipe cuts every rope span it crosses, and a swipe through the ring cuts every rope strung through it. One swipe is one cut.
- Cutting a rope lets the ring go of it for good. The ring then slides to the lowest point of whatever ropes are left and settles there; cut the last rope and it drops straight down from that spot.
- So the puzzle is *which rope to leave for last*: the ring must end up above the cone. Let it settle (about 3 seconds) before the final cut.
- The ring must drop around the cone target, wedge where the cone is as wide as its opening, and remain settled for 1 second.
- The scene is drawn as if seen from slightly above: the ring is a tilted 3D ring (far half behind, near half in front) so ropes and the cone visibly pass through it.
- HUD shows the level, cuts so far, and the par (one cut per rope). Finishing a level offers the next one; `#3` in the URL opens level 3.

## Architecture
- `levels.ts`: the five Tour 1 levels. `LevelDef` is data-first so tours and levels can be added without changing the renderer. A rope is a `path` of peg ids; `'ring'` lays the rope through the ring at that point.
- `sim.ts`: DOM-free simulation, stepped at a fixed 120 Hz.
  - `SimRope` owns rope particles, constraints, and cut detection.
  - `Thread` holds the ring on an intact rope's centreline while letting it slide along it, with a little rope friction so it settles.
  - `World` owns the ring, gravity integration, and the target/settle logic.
- `main.ts`: `Game` owns orchestration, input, win/loss state, and rendering; the bottom of the file is the HUD and level progression.

## Extension path
1. **Steel:** `cuttable: false`, rigid constraints.
2. **Vine:** low-gravity / shape-retaining behavior and persistent post-cut geometry.
3. **Elastic:** dynamic rest length + tension propagation.
4. **Rope-to-rope:** shared anchors / collision constraints.
5. **Moving pegs:** animated or kinematic peg bodies.
6. **Angles / walls:** arbitrary peg coordinates and static collision surfaces.
7. **Tours:** data-driven level arrays with unlock progression and medal scoring.

## Run

```bash
npm install
npm run dev
```

Then open the Vite development URL on desktop or a phone.
