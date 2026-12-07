# Rope Cut — MVP → Full Game Plan

## Core game loop

**Observe → swipe-cut → simulate → settle → score → next level.**

The interesting decision is not the swipe mechanic itself; it is identifying the smallest set of topologically important cuts before committing to physics.

## Implemented status (Tours 1–5 · 25 Levels)

### Tour 1 · Gravity Basics (1-1 to 1-5)
- Fixed pegs, one brass ring, one cone target. Level N has N ropes, all strung through the ring.
- Swipe across a rope to sever it; one swipe cuts every span it crosses, and a swipe through the ring cuts every cuttable rope in it.
- Target requires a one-second settled state (visualized with an emerald progress ring around the cone).

### Tour 2 · Obstacles (2-1 to 2-5)
- Uncuttable steel-braided cables (acting as slick zip-line rails when strung through the ring, or solid metallic deflectors when peg-to-peg; swiping emits metallic clank + sparks without costing a cut).
- Solid angled ramps, rebound bumpers, and metal walls with continuous substep capsule collision and velocity-scaled restitution.

### Tour 3 · Elasticity (3-1 to 3-5)
- Pre-tensioned elastic cords (`restScale < 1`) storing Hookean spring energy during initial load relaxation, launching and vaulting the ring when anchor ropes are cut.

### Tour 4 · Living Systems (4-1 to 4-5)
- Organic leafy vines whose peg-anchored stretches harden in place when cut, freezing their live curved geometry into solid wooden chutes/bridges.

### Tour 5 · Machines (5-1 to 5-5)
- Kinematic animated pegs (moving cranes & pistons), sliding shutter gates, and gliding cone targets riding on visible track rails.

### Product & Polish Layer ("Catch Your Ring!")
- Tight, physically honest target catch window (`~31.6 px` base vs old `67.8 px`, scaled by equipped catcher).
- **14 Upgradeable Ring Tiers** (`Plain Wood` → `Silicone` → `Vulcanized Rubber` → `Copper` → `Brass` → `Sterling Silver` → `14K Gold` → `Rose Gold` → `White Gold` → `24K Pure Gold` → `Platinum` → `Solitaire Diamond` → `Emerald Halo` → `Imperial Crown Multi-Stone`), each with bespoke Canvas 2D shaders/gemstones and Ring payout bonuses (`+0%` to `+140%`).
- **7 Customizable Catchers**: `Classic Cone`, `Wide Cone` (easier, -15% Rings), `Slim Spire` (harder, +40% Rings), `Ring Finger` (skin-tone + custom color picker), `Brass Hook`, `Golf Club`, and `Big Toe` (skin-tone + custom color picker).
- **Rings & Gems Economy**: Earn Rings (`🪙`) on every clear/replay; earn **+1 Gem (`💎`)** per 3-star level + **+1 bonus Gem** for perfecting all 5 levels in a Tour (**6 Gems per perfected Tour**); convert Gems to Rings or claim demo storefront packs in the 3-tab Boutique (`S`).
- Live blade aiming trail with exact cut-intersection preview rings, steel X-markers, and multi-cut (`×2`/`×3`) badges.
- Simulation event system (`ropeCut`, `steelClank`, `elasticSnap`, `vineHarden`, `surfaceHit`, `ringLanded`, `targetSettled`) driving procedural Web Audio foley, mobile haptics, and particle/confetti FX.
- 3-medal scoring (`<= par` = 3 ★, `par + 1` = 2 ★, cleared = 1 ★), localStorage persistence, win streaks, stuck-ring nudge, progressive tips after 2 retries, keyboard shortcuts (`R`, `S`, `L`, `M`), and a 5-Tour Level Selector modal.
- URL routing supports `#n` (1–25) or `#tour-level` (e.g. `#3-2`).

### The central puzzle
Every level is "which rope do I leave for last?". Each rope has a resting point, the lowest point of the ring's path along it, and the cone sits under exactly one of them. A symmetric rope leaves the ring near where it started; a rope with one peg much lower than the other carries it a long way toward the low peg. Cutting everything at once drops the ring from its start position, which only wins on level 1.

### Level design notes
- A rope's resting point depends only on which ropes are *left*, not the order they were cut in, so solutions are easy to reason about and to verify by simulation.
- Strong tilts (one peg near the ring's height, the other high and close to centre) carry the ring about 230 px sideways. Mild tilts barely move it: the bottom of a long rope is nearly flat, so the ring stops within about 50 px of where it started.
- Keep the cone at least ~110 px from every decoy's resting point (the cone catches a ring within about 68 px), and give each rope arms at distinct angles on each side of the ring so any rope can be swiped without touching a neighbour.
- Waiting about 3 seconds between the last decoy cut and the final cut is enough on every level.

## Physics model

The MVP uses a lightweight **position-based particle rope** (fixed 120 Hz step, 4 substeps):

- Each rope is a chain of particles; the ring is a separate body strung on every intact rope that passes through it. A sliding point-on-segment constraint keeps it on the rope without fixing it to any one spot.
- Rope friction slows the ring's sliding relative to the rope (not its motion together with the rope), so it settles, while a falling ring still falls at exactly g.
- Cutting a rope breaks it and removes the ring's thread on it; the cut pieces keep their momentum and fall or swing on their own.
- Adjacent particles maintain a max-length constraint (ropes resist stretch, not compression).
- Pegs are pinned particles; everything else is dynamic.
- Gravity is 9.8 m/s² (100 px = 1 m) on every dynamic particle, with no artificial damping.
- Levels start at rest: loading runs the sim with heavy drag until the ring stops.
- Swipe detection intersects the player's gesture with rope segments.

This intentionally avoids a full rigid-body engine in the MVP. The puzzle is dominated by rope constraints, not by arbitrary rigid-body interactions.

## Data model

Levels should remain declarative. A future level can be expressed as:

```ts
{
  id: '2-07',
  tour: 'Tour 2 · Tension',
  pegs: [...],
  surfaces: [...],
  ropes: [
    { id: 'r1', path: ['peg1', 'ring', 'peg2'], kind: 'rope', cuttable: true },
    { id: 'r2', path: ['peg3', 'ring', 'peg4'], kind: 'steel', cuttable: false },
    { id: 'r3', path: ['peg5', 'r1'], kind: 'elastic', cuttable: true }
  ],
  target: { ... },
  parCuts: 2
}
```

## Material progression

### Tour 1 — Gravity Basics
- Regular rope.
- Static ground targets.
- Pegs above the target.
- Introduce sag, gravity, and minimal cuts.

### Tour 2 — Obstacles
- Steel-braided rope: uncuttable.
- Side walls and angled surfaces.
- Targets offset from the starting ring.
- Introduce collision awareness.

### Tour 3 — Elasticity
- Elastic rope stores tension.
- Cutting one strand can launch or reposition another element.
- Introduce tension transfer and restitution.

### Tour 4 — Living Systems
- Vines retain portions of their current shape after cutting.
- Vines can snag around pegs/ropes.
- Some segments can become fixed after cutting.

### Tour 5 — Machines
- Moving pegs.
- Oscillating anchors.
- Timed windows and moving targets.
- Multiple rings / chained objectives.

## Scoring

Use the smallest number of cuts as the primary score:

- 3 medals: par cuts or fewer.
- 2 medals: par + 1.
- 1 medal: level completed.
- Optional future score components: time-to-settle, unused mechanisms, trajectory efficiency.

Avoid making raw completion time the dominant score; the core fantasy is **mechanical insight**.

## Engineering roadmap

### Phase 1 — Current MVP
- Canvas renderer.
- Custom rope solver.
- Swipe-cut interaction.
- One level.

### Phase 2 — Production puzzle engine
- Separate simulation from rendering.
- Stable fixed timestep.
- Continuous collision detection for fast-moving objects.
- Proper constraint graph for rope-to-rope attachments.
- Event system: `ropeCut`, `anchorMoved`, `ringReleased`, `targetSettled`.
- Deterministic seed for reproducible levels.

### Phase 3 — Content system
- JSON level files.
- Level editor.
- Tour progression/unlocks.
- Medal persistence.
- Replay/solution ghost.

### Phase 4 — Mobile product layer
- PWA first.
- Capacitor wrapper for iOS/Android if native packaging becomes useful.
- Haptics on cut, release, landing, and completion.
- Audio layers by material type.
- Analytics around failed cuts and abandonment.

## Recommended architecture once the MVP proves fun

```text
src/
  game/
    simulation/
      World.ts
      Rope.ts
      Ring.ts
      constraints/
    mechanics/
      Cutting.ts
      Materials.ts
      Targets.ts
    levels/
      LevelSchema.ts
      levels/*.json
    rendering/
      CanvasRenderer.ts
    input/
      SwipeInput.ts
  ui/
    HUD.ts
    LevelComplete.ts
```

React/Next.js can own the product shell, menus, account/progression, analytics, and settings. Keep the actual gameplay simulation isolated from React state so a frame never depends on component rendering.

## Product principle

The game should feel like a **physics puzzle that rewards foresight**, not a drawing game. The best levels should make the correct cut obvious only in retrospect.
