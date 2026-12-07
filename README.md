# Rope Cut

A mobile-first physics puzzle game in TypeScript with zero runtime dependencies — 25 handcrafted levels across 5 mechanical tours.

## Gameplay
- A brass ring hangs on ropes strung between pegs under real gravity (9.8 m/s², at 100 px = 1 m).
- Swipe across any cuttable strand to sever it. One swipe is one cut, however many spans it crosses; aiming shows live intersection markers (and `×2`/`×3` multi-cut badges).
- Drop the ring around the cone target and let it settle for 1 second (watch the emerald settle ring fill around the cone).
- Earn up to **3 medals** per level (3 ★ at or under par, 2 ★ at par + 1, 1 ★ for clearing), track streaks, and browse all 5 tours in the Levels drawer (`L`).

## The 5 Tours (25 Levels)
1. **Tour 1 · Gravity Basics (`1-1` to `1-5`)**: Standard ropes, sag, sliding equilibrium, and minimal cuts.
2. **Tour 2 · Obstacles (`2-1` to `2-5`)**: Angled wooden ramps, bouncy amber bumpers, metal barriers, and uncuttable steel cables (both zip-lines and deflectors).
3. **Tour 3 · Elasticity (`3-1` to `3-5`)**: Pre-tensioned violet elastic cords that store energy and slingshot the ring across gaps and over walls.
4. **Tour 4 · Living Systems (`4-1` to `4-5`)**: Supple leafy vines whose anchored spans freeze into solid organic bridges/chutes the moment they are cut.
5. **Tour 5 · Machines (`5-1` to `5-5`)**: Motorized crane pegs, sliding mechanical shutters, gliding target cones, and clockwork contraptions.

## Controls & Shortcuts
- **Swipe / Drag**: Aim blade and cut on release.
- **`R`**: Instant retry.
- **`L`**: Open/close Tours & Levels drawer.
- **`M`**: Mute/unmute procedural Web Audio foley.
- **`Enter` / `Space`**: Advance or retry on completion/miss overlay.
- **URL Hash**: `#1`..`#25` or `#3-2` opens that level directly.

## Architecture
- `src/types.ts`: Declarative level schema (`LevelDef`, `PegDef`, `SurfaceDef`, `RopeDef`, `MotionDef`, `WorldEvent`).
- `src/levels.ts`: All 25 levels across the 5 Tours with progressive hints and tips.
- `src/sim.ts`: DOM-free fixed-timestep (120 Hz, 4 substeps) PBD + Hookean elastic simulation engine, collisions, event stream, and non-mutating swipe preview.
- `src/audio.ts`: Zero-dependency Web Audio procedural foley synthesizer + mobile haptics.
- `src/fx.ts`: Particle sparks, glowing slash trails, leaf bursts, impact shockwaves, confetti, and micro screen-shake.
- `src/storage.ts`: LocalStorage persistence for medals, best cuts, unlocks, streak, and mute state.
- `src/main.ts`: Canvas 2D renderer, input handling, HUD, overlays, and Tour/Level selector modal.

## Run

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```
