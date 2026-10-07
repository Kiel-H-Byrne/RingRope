# Rope Cut — MVP

A mobile-first physics puzzle prototype in TypeScript with zero runtime dependencies.

## MVP gameplay
- One brass ring hangs on a single rope strung between two fixed pegs; its weight makes the rope sag. Level N has N ropes.
- The ring is strung on the rope, not fixed to it: it slides freely along the rope and drops off the moment it passes a cut end.
- The player can only interact by swiping across a rope; a swipe cuts every rope span it crosses.
- Cut position matters: cut near the ring and it drops straight down; cut near a peg and it slides along the long remaining rope and swings away.
- The ring must drop around the cone target, wedge where the cone is as wide as its opening, and remain settled for 1 second.
- The scene is drawn as if seen from slightly above: the ring is a tilted 3D ring (far half behind, near half in front) so ropes and the cone visibly pass through it.
- HUD tracks cuts (one swipe = one cut) and the level has a target "par" cut count.
- Everything falls under real gravity (9.8 m/s², at 100 px = 1 m).

## Architecture
- `levels.ts`: `LevelDef` is data-first so tours and levels can be added without changing the renderer. A rope is a `path` of peg ids; `'ring'` lays the rope through the ring at that point.
- `sim.ts`: DOM-free simulation, stepped at a fixed 120 Hz.
  - `SimRope` owns rope particles, constraints, and cut detection.
  - `Thread` holds the ring on a rope's centreline while letting it slide along it.
  - `World` owns the ring, gravity integration, and the target/settle logic.
- `main.ts`: `Game` owns orchestration, input, win/loss state, and rendering.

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
