# Rope Cut — MVP

A mobile-first physics puzzle prototype in TypeScript with zero runtime dependencies.

## MVP gameplay
- One brass ring is suspended by two sagging rope supports between fixed pegs.
- The player can only interact by swiping across a rope.
- Two cuts free the ring.
- The ring must land on the cone target and remain settled for 1 second.
- HUD tracks cuts and the level has a target "par" cut count.

## Architecture
- `LevelDef` is data-first so tours and levels can be added without changing the renderer.
- `SimRope` owns rope particles, constraints, material behavior, and cut detection.
- `Ring` owns gravity/release behavior.
- `Game` owns orchestration, input, win/loss state, and rendering.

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
