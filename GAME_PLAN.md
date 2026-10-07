# Rope Cut — MVP → Full Game Plan

## Core game loop

**Observe → swipe-cut → simulate → settle → score → next level.**

The interesting decision is not the swipe mechanic itself; it is identifying the smallest set of topologically important cuts before committing to physics.

## MVP scope (implemented)

### Tour 1 / Level 1-1
- Fixed left/right pegs.
- Two sagging rope supports.
- Brass ring at the center.
- One cone target directly below.
- Swipe across a rope to sever it.
- Ring releases after both supports are cut.
- Target requires a one-second settled state.
- Cut count + par displayed.
- Reset/retry state.
- Responsive mobile-first canvas.

### Why two cuts?
The first prototype intentionally establishes the central rule: the player must understand that cutting one supporting span changes the system, but the ring is not free until the remaining support is removed.

## Physics model

The MVP uses a lightweight **Verlet-style particle rope**:

- Each rope is a chain of particles.
- Adjacent particles maintain a rest-length constraint.
- Endpoints attached to static pegs are pinned.
- The ring-side endpoint is dynamic and follows the ring until release.
- Gravity acts on dynamic rope particles and on the ring after release.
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
    { id: 'r1', a: 'peg1', b: 'ring', kind: 'rope', cuttable: true },
    { id: 'r2', a: 'ring', b: 'peg2', kind: 'steel', cuttable: false },
    { id: 'r3', a: 'peg3', b: 'r1', kind: 'elastic', cuttable: true }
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
