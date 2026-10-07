# Rope Cut — MVP → Full Game Plan

## Core game loop

**Observe → swipe-cut → simulate → settle → score → next level.**

The interesting decision is not the swipe mechanic itself; it is identifying the smallest set of topologically important cuts before committing to physics.

## MVP scope (implemented)

### Tour 1 / Level 1-1
- Fixed left/right pegs.
- One rope strung between the pegs, with the brass ring hanging on it (strung on the rope, free to slide). Level N has N ropes.
- One cone target directly below.
- Swipe across a rope to sever it; one swipe cuts every span it crosses.
- Ring is free once it slides off a cut end or the segment it hangs on is cut.
- Target requires a one-second settled state.
- Cut count (one swipe = one cut) + par displayed.
- Reset/retry state.
- Responsive mobile-first canvas.

### Why one rope per cut?
The first prototype establishes the central rule: each rope holding the ring needs a cut, and *where* it is cut matters. Cut near the ring and it drops straight onto the target; cut near a peg and the ring slides down the long remaining rope and swings away.

## Physics model

The MVP uses a lightweight **position-based particle rope** (fixed 120 Hz step, 4 substeps):

- Each rope is a chain of particles; the ring is a separate body strung on every rope that passes through it. A sliding point-on-segment constraint keeps it on the rope without fixing it to any one spot, and it slides off at a free end.
- Adjacent particles maintain a max-length constraint (ropes resist stretch, not compression).
- Pegs are pinned particles; everything else is dynamic.
- Gravity is 9.8 m/s² (100 px = 1 m) on every dynamic particle, with no artificial damping.
- Cutting marks segments as broken; the pieces keep their momentum and fall or swing.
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
