# jigg file format specification

## 1. Overview

Three file formats:
- `.jigg` — user-facing bundle. The only format users ever interact with.
- `.jiggsaw` — immutable artist product. Distributed via marketplace.
- `.jiggstate` — one playthrough instance. Never distributed standalone.

`.jigg` always contains a `.jiggsaw`. The puzzle is the anchor.

Key principles:
- Product (immutable) vs playthrough (mutable) vs bundle (distribution) are
  cleanly separated
- Every field has a documented source of truth
- Offline-first identity — URIs locally generated, globally valid
- Stage naming reflects interaction model, not correctness semantics
- Correctness is owned entirely by `placed: boolean`, not stage identity
- The spec defines persisted shapes only. Runtime enrichments (single-piece
  groups, bench layout, camera state) are engine-internal and have no types
  in this package.
- Each normative rule is defined in exactly one section. Other sections
  reference it. Section 11 (Engine Conventions) is an informative checklist,
  not a second source of truth.

---

## 2. File Format Table

| Format | Role | Mutability |
|---|---|---|
| `.jigg` | User bundle — downloaded, stored, played | Mutable — header updated on save |
| `.jiggsaw` | Artist product — marketplace distributed | Immutable after creation |
| `.jiggstate` | Playthrough instance — internal to .jigg | Mutable — assembly updated on save |

---

## 3. Identity Model

`JiggUri`:
- URN semantics — identity not location
- Format: `jigg:{type}:{token}` where token is Base62 NanoID (22 chars)
- Core types (reserved): `artist`, `org`, `puzzle`, `state`
- Extension types: namespaced with at least one dot e.g. `jigg:cut.template:abc123`
- Unknown types MUST NOT cause load failure — treated as opaque identifiers
- `artist` — individual creators
- `org` — institutions, brands, publishers e.g. The Met, BearPark
- `puzzle` — puzzle product identity
- `state` — playthrough identity
- Parsing: `const [_, type, token] = uri.split(':')`
- Offline: app generates `jigg:puzzle:{nanoid}` locally. Promoted on publish.
  No remapping needed — identity already established.

Identity hierarchy:
| Scope | Format | Lifetime |
|---|---|---|
| Global | `jigg:{type}:{nanoid22}` | Forever |
| User resource | `nanoid(8)` | Life of playthrough — user tray IDs, cluster IDs |
| Local atom | `p-001`, `t-001` | Life of puzzle version |

Scheduling and catalog facts live outside the format. Which puzzle is
"daily #N", where it appears in a storefront, and when it was published are
service-layer facts keyed by `uri`. The format MUST NOT grow fields encoding
schedule or catalog position. Puzzles are keyed solely by `uri`; anything
else (title, filename) is display metadata.

Deferred: Attribution Registry — maps JiggUri to full entity records.

---

## 4. Stage System

STAGE_TABLE and STAGE_BENCH are required spec-defined stages.
All pieces MUST be initialised in STAGE_BENCH at game creation.

The lifecycle is: bench → table. Placement is a state transition, not a stage.
"placed" is not a stage — it is a boolean flag indicating correctness.

STAGE_BENCH is a one-way origin. Pieces MUST NOT transition into STAGE_BENCH
after leaving it.

User tray IDs are typed as UserStageId (string).
Engine MUST NOT generate a UserStageId of "table" or "bench".

The global coordinate space is a 2D Cartesian plane with arbitrary origin
and scale, defined by the engine. All persisted PieceState.pos values exist
in this coordinate space.

Pieces in STAGE_BENCH do not have a position and do not participate in the
coordinate space until extracted.

Stage membership is logical only — it does not define a coordinate system.
For transitions between non-bench stages, pos MUST NOT be transformed.
On transition from STAGE_BENCH to any other stage, engine MUST assign a valid
pos in global coordinate space before the piece is written to state.

Exception: cluster merge operations may recompute pos of absorbed pieces
to maintain rigid group structure.

Ghost tray safety net: if `PieceState.stageId` references a stage that no
longer exists in `stages[]`, engine moves those pieces back to `STAGE_TABLE`.

Movement rules:
- `STAGE_BENCH → STAGE_TABLE`: allowed
- `STAGE_BENCH → user tray`: allowed
- `STAGE_TABLE ↔ user tray`: allowed
- `Anywhere → STAGE_BENCH`: rejected

Stages are organisational containers. Rendering, layout, and UX treatment
of each stage is an engine concern.

---

## 5. .jiggsaw Structure

Zip entry table:
| # | Entry | Compression | Purpose |
|---|---|---|---|
| 0 | `mimetype` | Stored | `application/jiggsaw+zip` |
| 1 | `manifest.json` | Deflate | Puzzle identity, image, attribution, integrity |
| 2 | `dissection.json` | Deflate | Default cut |
| 3 | `assets/image.jpg` | Deflate | Full-resolution source image |
| 4 | `assets/thumb.webp` | Deflate | Thumbnail — copied to .jigg root at import |

No `header.json` — .jiggsaw is not shelf-scanned.

`JiggManifest`:
- `uri` — canonical identity, locally generated, stable forever
- `specVersion` — see §10 Versioning & Compatibility
- `title`, `aspectRatio`
- `attributions[]` — ordered array, primary is `[0]`
  Roles: artist, illustrator, photographer, publisher, brand, extensible string
- `credit` — verbatim required attribution for institutions e.g.
  "Courtesy of The Metropolitan Museum of Art"
  Source of truth for `JiggHeader.displayCredit`:
    - credit present → derive displayCredit from credit (truncate if needed)
    - credit absent → derive displayCredit from attributions[0].name
  Engine writes displayCredit at import time. Never independently edited.
- `license` — e.g. "CC0", "Public Domain", "All Rights Reserved"
- `cutStyle` — absent = grid product. `"whimsy"` = cut is part of product,
  dissection required. Whimsy shape definitions live in dissection, not manifest.
- `image` — source, path, width, height
- `integrity` severity tiers:
  - `dissection` — informational. Artist updated default cut. Runtime
    dissection in .jiggstate is sovereign and unaffected. User may have
    chosen a custom cut at game creation. Surface as "puzzle updated."
  - `image` — cosmetic. Texture updated. Playthrough fully valid.
  - `thumbnail` — ignore. Cosmetic only.

---

## 6. JiggDissection (shared type)

Dissection is a fully self-contained, immutable geometric description of a
puzzle's cut. Assembly is strictly a runtime interpretation layer over it.

**The geometry in the file is authoritative; the algorithm that produced it
is not.** A reader MUST be able to rebuild every piece outline from this
section alone, without the producer's code.

Present in both `.jiggsaw` (default cut) and `.jiggstate` (runtime cut).
In `.jiggstate`: user's choice at game creation. May differ from default.
Written once. Immutable for the life of the playthrough.

The manifest signals `cutStyle`; the dissection owns the cut.

**Scope: grid-only.** Version 1.1 defines shared-boundary geometry for
grid-based boards, matching Chop's current output. It is not the final
representation for arbitrary authored piece layouts. Supporting those will
require a new geometry kind (likely boundaries between piece identities,
plus explicit exterior boundaries and a defined ordering of boundaries
around each piece) and a further spec version bump.

Top-level fields:
- `puzzleUri` — binding to the puzzle this cut belongs to. References
  `JiggManifest.uri`. Second identity anchor alongside `JiggGlue.puzzleUri` —
  a dissection is never valid against a different puzzle. On load, engines
  SHOULD verify it matches the manifest of the containing bundle; mismatch
  is invalid state.
- `specVersion` — see §10. Stamped per document: a `JiggDissection` in this
  shape is `1.1`.
- `image: { width, height }` — the pixel size of the image this cut belongs
  to. Engines MUST NOT use `JiggManifest.image` dimensions for geometry work
  at runtime. Pixel scale is otherwise a rendering fact: geometry is stored
  in piece units (below), not pixels.
- `palette` — required. Canonical k-means palette derived during Chop from
  `PieceMeta.meanColor` values. Not recomputed at runtime. Must remain
  consistent with `meanColor`. Immutable for the life of the dissection.
  Source of truth when `JiggAssembly.palette` is absent.
- `cols`, `rows` — required. The grid. Positive integers.
- `unitsPerPiece` — required. Fixed-point units per piece side, on each axis.
  Every current producer writes `10000`.
- `seams` — required. The cut geometry: every shared boundary between two
  adjacent cells, stored once (below).
- `pieces` — `PieceMeta[]`, one per cell.
- `whimsies` — optional `Record<string, WhimsyDefinition>`.

### Coordinate space

Board-global, integer, fixed-point per piece. Cell `(col, row)` spans
`[col·U, (col+1)·U] × [row·U, (row+1)·U]`, where `U = unitsPerPiece`.
Origin is the board's top-left corner. **X increases rightward; Y increases
downward.** The board spans `cols·U × rows·U`. One unit on the X axis is
`1/U` of a piece's width, and on the Y axis `1/U` of a piece's height —
the axes scale independently when rendered. Every seam coordinate MUST be an
integer (a producer and verifier rule; the type system cannot express it).

To render at a piece size of `W × H` pixels, a coordinate converts as
`x · W / U` and `y · H / U`, **multiplying before dividing**. Computing
`x / U · W` can round differently; every conversion uses the one order.

### `Seam`

`{ colA, rowA, colB, rowB, points }`.

- **Adjacency.** `(colA, rowA)` and `(colB, rowB)` are grid-adjacent:
  `|colA − colB| + |rowA − rowB| = 1`. A is the lower cell by `(row, col)`:
  `rowA < rowB`, or `rowA = rowB` and `colA < colB`.
- **Orientation, derived.** If `colA = colB` the cells are vertically
  adjacent and the seam is a horizontal line along `y = rowB·U`, with points
  running **left → right**. If `rowA = rowB` the cells are horizontally
  adjacent and the seam is a vertical line along `x = colB·U`, with points
  running **top → bottom**. No `direction` field is stored.
- **Points.** Exactly 19 points: `P0`, then six cubic Bézier curves sharing
  endpoints. Curve `k` (`k = 0…5`) runs from `P(3k)` with control points
  `P(3k+1)` and `P(3k+2)` to endpoint `P(3k+3)`. Each point is `{ x, y }`.
- **Corner matching.** `P0` and `P18` are exactly the two grid corners the
  seam connects — integer multiples of `U` on both axes. For a horizontal
  seam: `P0 = (colA·U, rowB·U)`, `P18 = ((colA+1)·U, rowB·U)`. For a
  vertical seam: `P0 = (colB·U, rowA·U)`, `P18 = (colB·U, (rowA+1)·U)`.
  This is what makes adjacent boundaries connect and rebuilt outlines close.
- **Point roles.** A 1.1 seam is one tab with a fixed layout, not six
  arbitrary cubics: `P0` and `P18` are the grid corners; `P3` and `P15` are
  the neck points, where the tab leaves and rejoins the seam's baseline; `P9`
  is the tab tip. The baseline between the corners need not lie on the grid
  line — only `P0` and `P18` are pinned to it.
- **Tab ownership, derived — normative definition.** Every interior seam has
  exactly one tab. For a horizontal seam, `P9.y > P3.y` means the tab
  protrudes into B (A owns it), and `P9.y < P3.y` means it protrudes into A
  (B owns it). For a vertical seam, compare `x` the same way. `P9` and `P3`
  never have the same coordinate on that axis; a seam where they do is
  invalid. Y increases downward. A different tab layout is a new
  `cut_algo_version` and a further spec version.

### Completeness and exterior edges

A dissection holds exactly one seam per interior boundary:
`(cols − 1)·rows + cols·(rows − 1)` seams, none duplicated, none flat.
Exterior edges are not stored: each board edge is a straight line between
adjacent grid corners. A cell side with no bounding seam is an exterior
side, and is flat.

### `PieceMeta`

- `id` — stable identity, scoped to the dissection.
- `index` — MUST equal `row·cols + col` for the piece's cell. This is how a
  reader locates a piece's four bounding seams; no separate `col`/`row` is
  stored.
- `meanColor` — arithmetic mean of pixels sampled across the piece. sRGB
  color space. Euclidean distance for nearest-centroid mapping. Computed
  once at cut-time. Immutable. Never affects geometry; excluded from the
  integrity hash. If palette changes, only palette is updated — no piece
  records are touched.
- `whimsyId` — absent for standard pieces.

Per-side `flat` / `tab` / `blank` is derivable and not stored: a side with
no bounding seam is `flat`; a side whose seam's tab this cell owns is `tab`;
otherwise `blank`.

`WhimsyDefinition` — `{ id, name }`. Name-level only; carries no geometry.
May span one or more pieces. Membership derived at runtime by filtering
`PieceMeta` on `whimsyId`.

### Rebuilding a piece outline

For the piece at `(col, row)`, with `U = unitsPerPiece`:

```
start at the cell's top-left corner (col·U, row·U)
for side in [top, right, bottom, left]:      # clockwise
  seam = the seam bounding this side, if any:
    top    → seam with (colA, rowA, colB, rowB) = (col, row−1, col, row)
    right  → seam with (col, row, col+1, row)
    bottom → seam with (col, row, col, row+1)
    left   → seam with (col−1, row, col, row)
  if no seam:
    one straight segment to the side's end corner
      (top → top-right, right → bottom-right,
       bottom → bottom-left, left → top-left)
  else:
    pts = seam.points                 for top and right
    pts = reverse(seam.points)        for bottom and left
    for k in 0..5:
      cubic segment: control 1 = pts[3k+1], control 2 = pts[3k+2],
                     end = pts[3k+3]
close the path
```

Reversing the 19-point array and regrouping it in threes is the whole
operation for bottom and left: it already orders each curve's control
points correctly. Do not additionally swap control points — that undoes the
correct order and draws a different curve. No connecting segment is needed
between a corner and a seam's first point: corner matching guarantees they
coincide.

### Geometry integrity hash

A hash over the geometry alone, so that two dissections with the same cut
compare equal regardless of metadata.

- **Canonical object:** exactly `{ cols, rows, unitsPerPiece, seams }`.
  `pieces`, `meanColor`, `palette`, `image`, `puzzleUri` and `specVersion`
  are excluded.
- **Points** serialize as `{ "x": <int>, "y": <int> }` objects, not tuples.
- **Coordinates MUST be integers.** A producer MUST NOT emit, and a verifier
  MUST reject, a seam with a non-integer coordinate.
- **Seam order:** ascending by `(rowA, colA, rowB, colB)`.
- **Serialization:** RFC 8785 JSON Canonicalization Scheme (JCS) of the
  canonical object.
- **Algorithm and encoding:** SHA-256 over the UTF-8 bytes of that
  serialization, written as `sha256-` followed by the unpadded base64url
  digest.
- Producers MUST compute it from the exact geometry they emit. Verifiers MAY
  recompute it and MUST treat a mismatch as a corrupt dissection.
- It identifies a cut's geometry, **not a board**: it is not `BoardId`.

Deferred: `.jiggcut` cut packs — `cutId` and `cutVersion` fields added when
introduced.

---

## 7. .jiggstate Structure

Zip entry table:
| # | Entry | Compression | Written |
|---|---|---|---|
| 0 | `mimetype` | Stored | Once |
| 1 | `glue.json` | Stored | Once at game creation |
| 2 | `dissection.json` | Deflate | Once at game creation |
| 3 | `assembly.json` | Deflate | Every save |
| 4 | `moves.jsonl` | Deflate | Appended on save (optional entry) |

### JiggGlue (`glue.json`)

Named after puzzle glue — the physical product used to seal and preserve a
completed jigsaw. Here it permanently binds the playthrough to the puzzle.
Written once at game creation, never mutated. Stored uncompressed for
zero-decompression fast-fail identity checks: engine reads glue.json before
decompressing anything else.

Fields:
- `uri` — playthrough identity, generated at game creation, stable forever.
  Enables device sync, conflict resolution, future multiplayer.
- `puzzleUri` — references JiggManifest.uri. Identity anchor.
- `manifestHash` — SHA-256 of manifest.json at game creation time.
  puzzleUri confirms identity — manifestHash confirms version.
  On load: if hash differs, check manifest.integrity fields to understand
  what changed. State remains valid in all cases.
- `createdAt` — ISO 8601. When this playthrough was started.

On load, engines MUST treat JiggGlue as immutable. Any mismatch between
glue.puzzleUri and the loaded puzzle's uri MUST be treated as invalid
state — load MUST be aborted immediately.

A .jigg contains at most one JiggState. Starting a new game overwrites the
existing .jiggstate entirely. The previous playthrough is not preserved.
JiggGlue.uri is stable for the life of a single playthrough only — a new
game generates a new uri.

### Solve log (`moves.jsonl`)

Optional append-only event log of the playthrough. Provenance, not a header
source of truth.

- One self-contained JSON object per line.
- Each event MUST carry `seq` (integer, strictly increasing from 1, no gaps)
  and `at` (ISO 8601 timestamp). Remaining event schema is owned by the
  solve-log specification and versioned independently of this format.
- Engines that write the log MUST append only — existing lines are never
  rewritten, reordered, or deleted for the life of the playthrough.
- Engines that do not understand the entry MUST preserve it unchanged when
  rewriting the archive (see §10 unknown-entry rule).
- The log is subordinate to `assembly.json`: header fields and progress
  metrics are computed from assembly, never from the log. The log exists so
  a playthrough's history is portable, replayable, and auditable — including
  by future server-side validation.
- Timestamps in the log are client-reported and carry no authority.

### JiggAssembly (`assembly.json`)

Rotation is cardinal only. Engines MUST support exactly four orientations:
0, 90, 180, 270 degrees. No configuration exists — this is fixed for all
playthroughs and all engines.

PieceState.rot stores degrees as a number. Valid values are {0, 90, 180, 270}.

Engines MUST write only normalized values to PieceState.rot.
Normalization on load is a safety net for invalid or legacy data only.

Normalization steps, applied in order:
1. Wrap input to [0, 360) — handles negative values and values ≥ 360
2. Snap to nearest of {0, 90, 180, 270} using angular distance modulo 360
3. Ties round to the next clockwise cardinal

At game creation, engine assigns a random cardinal rotation to every piece.
This value is written to PieceState.rot immediately and persists across sessions.
Rotation is persisted playthrough state.

User interaction MUST NOT allow rotation while a piece remains in STAGE_BENCH.
On transition from STAGE_BENCH to any other stage, the existing rot value
carries over unchanged and becomes user-manipulable.

Initial rotation is a playthrough concern — not defined by the dissection.

Camera / viewport state is deliberately NOT part of the format. It is
device-scoped, not playthrough-scoped — engines persist it locally, keyed
by `JiggGlue.uri`.

Palette:
`palette` is an optional user override. When absent, engine uses
`JiggDissection.palette` without transformation — no merging, no blending.
Mutating `JiggDissection.palette` is never valid; Assembly is the only
override point.
User may regenerate palette — new centroids overwrite JiggAssembly.palette.
Palette persists across sessions as a playthrough preference.
Engine maps each piece's meanColor to nearest centroid (Euclidean, sRGB) at runtime.

`playTimeSeconds`:
- Active play time in seconds. Source of truth on assembly.
- Engine increments during active interaction only.
- Pauses on idle / tab hidden / app backgrounded.
- Cannot be reconstructed after the fact — must be tracked explicitly.
- Each player's .jiggstate tracks their own time independently.

`PieceState`:
- `stageId` is always explicit — never absent
- `pos` MUST be present iff `stageId !== STAGE_BENCH`
- `z` — optional stacking order. Higher renders above. MUST be absent for
  STAGE_BENCH pieces (same rule as `pos` — bench pieces do not participate
  in the coordinate space, stacking included). Absent elsewhere =
  engine-defined order. Engines that persist `z` SHOULD renormalize to a
  dense sequence on save. Pieces within a cluster share the cluster's
  stacking level; relative `z` within a cluster is not meaningful.

Game creation invariants — ALL of the following MUST hold for every piece:
- stageId === STAGE_BENCH
- pos is absent
- z is absent
- rot is a valid cardinal value (0 | 90 | 180 | 270)
- placed === false
- clusterId is absent

No clusters exist at game creation. The starting graph is fully disconnected.

`placed`:
placed: boolean is the sole correctness authority. Non-optional.
Engine sets placed: true when a piece locks to its canonical position.
placed is a state flag — it is not a stage and does not imply a stage transition.
Engines SHOULD ensure placed pieces reside in STAGE_TABLE.

**Invariant P1:** `placed === true` implies `clusterId` is absent.
Engine MUST enforce this invariant immediately on transition.
(Referenced by the cluster model below and by §11.)

If an engine allows a placed piece to become unplaced, it MUST be treated
as a new unconnected piece with clusterId absent and placed: false.

Cluster model:

`clusterId` in persisted `PieceState` encodes a fact: a connectedness
relationship exists between this piece and at least one other. Absent =
unconnected. It does not encode group membership.

clusterId is authoritative state, generated at snap time using NanoID(8).
It is never derived from the spatial graph.
On save: write each connected piece's current group ID as clusterId,
subject to the boundary rule below.
On load: group pieces by clusterId to reconstruct runtime groups.
Derive group origin from the lowest PieceMeta.index member's world pos.
All other members' local offsets are computed from that origin.

Cluster merge is only valid when all participating pieces satisfy snap
conditions, including rotation compatibility. Engines MUST NOT merge
clusters with incompatible rotations.

Cluster merging: larger group survives. If equal size, the cluster whose
origin piece has the lower PieceMeta.index survives. Absorbed group
ID is deleted. Absorbed pieces take the survivor ID. The surviving cluster's
origin piece (lowest PieceMeta.index) MUST remain fixed in world space.
All absorbed piece positions MUST be recomputed relative to that origin.

No cluster breakup exists.
Invariant P1 applies (placed pieces carry no clusterId).
clusterId MUST be absent for STAGE_BENCH pieces.
clusterId MUST be absent for all pieces at game creation.

Runtime / persistence boundary:
Engines MAY model unconnected table pieces as single-piece groups at
runtime. This is an implementation convenience — a uniform interface for
move, rotate, and settle without special-casing isolated pieces. It is the
same pattern as bench layout (§4): ephemeral engine state that does not
cross the persistence boundary.

Save boundary: MUST omit `clusterId` for any unplaced piece whose runtime
group has exactly one member. This is a projection over the live model —
the runtime representation MUST NOT be mutated. Placed pieces (P1) carry
no `clusterId` in memory and require no special handling at the save boundary.

Load boundary: MAY reconstruct single-piece runtime groups for unplaced
table pieces whose persisted `clusterId` is absent. Reconstruction is
engine-internal and does not change the persisted shape.

Round-trip determinism: single-piece cluster IDs are transient — they are
regenerated as new NanoIDs on every load. The strip MUST be total and
unconditional. Any leaked runtime cluster ID into the persisted file will
cause `assemblyHash` mismatch on the next load-then-save cycle with zero
user actions. A round-trip test (load fixture → save → assert bytes
identical) is the recommended regression harness for the save boundary.

Progress metrics (canonical definitions — §8 caches these on the header):
- `placedCount` — pieces correctly solved at canonical position.
  Exact canonical match. Never loosened.
- `clusterCount` — the number of independent physical units, computed from
  persisted state as:
    distinct `clusterId` values
    + unplaced pieces with no `clusterId` (each is its own unit)
    + 1 if any piece is placed (the entire solved region is one unit)
  Defined this way, a fresh game yields clusterCount === pieceCount and a
  completed game yields clusterCount === 1.
- `assemblyProgress` — `1 - (clusterCount - 1) / (pieceCount - 1)`.
  0.0 = all pieces separate. 1.0 = fully consolidated.
  Guard required: return 1.0 when pieceCount === 1. Clamp to [0, 1].
- `playTimeSeconds` — cached on header from assembly on every save.

---

## 8. .jigg Structure

Zip entry table — Holy Trinity (entries 0-2) uncompressed:
| # | Entry | Compression | Purpose |
|---|---|---|---|
| 0 | `mimetype` | Stored | `application/jigg+zip` |
| 1 | `header.json` | Stored | Shelf identity and progress |
| 2 | `thumb.webp` | Stored | Box art |
| 3 | `puzzle.jiggsaw` | Deflate | Puzzle definition |
| 4 | `state.jiggstate` | Deflate | Absent if never played |

Holy Trinity contract: shelf renders a puzzle card from entries 0-2 only.
Zero decompression required.

thumb.webp is binary — no base64 overhead, streamable, readable by any
ZIP-aware tool without knowing the spec.

header.json designed to remain under 1KB. All fields are scalars.

JiggHeader is a write-through cache. MUST be recomputed from authoritative
sources on every save.

Fields:
- `uri` — references JiggManifest.uri
- `specVersion` — see §10 Versioning & Compatibility
- `title`, `displayCredit`, `aspectRatio` — cached from manifest at import
- `pieceCount` — cached from dissection, never changes after game creation
- `placedCount`, `assemblyProgress`, `playTimeSeconds` — cached from
  assembly on every save; definitions in §7 Progress metrics
- `assemblyHash` — SHA-256 of assembly.json, computed over its exact byte
  contents as stored in the archive (no reformatting, normalization, or
  parsing). Absent if never saved. On load: if present, hash the current
  assembly.json byte contents and compare. If mismatch, recompute header
  from authoritative sources before use. Header is self-healing —
  mismatches are corrected, not fatal.
- `lastSavedAt` — absent until first save. Presence = started.
- `completed` is derived: placedCount === pieceCount. Not stored.

Status derivation (canonical — engine and UI must follow):
- `lastSavedAt` absent → not-started
- `lastSavedAt` present + `placedCount < pieceCount` → in-progress
- `placedCount === pieceCount` → completed

Authoritative sources:
- puzzle.jiggsaw → uri, title, displayCredit, aspectRatio, pieceCount
- state.jiggstate → placedCount, assemblyProgress, playTimeSeconds, lastSavedAt

---

## 9. Filename Convention

Pattern: `{slug}_{shortId}.{ext}` e.g. `autumn-forest_550e8400.jigg`
Filename is UX only — consumers MUST key on internal `uri`.
Applies to all three formats.

---

## 10. Versioning & Compatibility

`specVersion` is `{major}.{minor}`. **Major** carries the compatibility
contract: it increments only on breaking change — a change such that a
conforming engine for major N cannot safely read a major N+1 file.
**Minor** increments on additive change (new optional JSON fields, new
optional zip entries, new URI extension types) and is informational — except
under the pre-production exception below.
Engines compare majors only; a higher minor within the same major MUST NOT
affect load or save behavior — the unknown-field and unknown-entry rules
below are what make additive changes safe.

Contract, normative for all three formats:

**Unknown fields.** Engines MUST ignore JSON fields they do not recognize.
Engines SHOULD preserve unknown fields when rewriting a JSON entry they
otherwise modify; engines MUST NOT fail on their presence.

**Unknown zip entries.** Engines MUST ignore zip entries they do not
recognize on load, and MUST preserve them byte-for-byte when rewriting an
archive. (This is what makes optional entries like `moves.jsonl` safe.)

**Same major.** Full read/write compatibility guaranteed, regardless of minor.

**Older file, newer engine.** Engines MUST load files with a lower major.
On save, engines MAY upgrade the file to their current specVersion; if they
do, all mutable entries MUST be rewritten consistently and the upgrade MUST
be lossless with respect to fields the engine understands.

**Newer file, older engine.** Engines MUST NOT write to a file whose major
exceeds the highest major they implement. They MAY attempt a best-effort
read-only load, surfacing to the user that the file was created by a newer
version; they MUST NOT silently drop content or persist any modification.

**Consistency within an archive.** All entries within one archive MUST
share the bundle's major version. Minors MAY differ (entries are written
at different times).

**Versions are stamped per document, not as one spec-wide number.** Each
JSON document (`JiggManifest`, `JiggDissection`, `JiggAssembly`,
`JiggHeader`) carries the version of its own shape. A document whose shape
did not change keeps its version when another document's shape moves. The
first real case: `JiggDissection` moved to `1.1` (seams, §6) while
`JiggAssembly` stayed `1.0`; both share major `1`, so the rule above holds.

**Pre-production exception (minor bumps for breaking change).** A document
type that has never had a production write MAY take a breaking change as a
minor bump. The exception is scoped per document type, never format-wide,
and ends for that type at its first production write — not when a table or
schema for it exists. After that write, a breaking change to it is a major
bump, without exception.

- `JiggAssembly` has a production producer and is never covered.
- `JiggDissection` is covered today. Its `1.0 → 1.1` change (§6: `seams`
  replace `PieceDefinition`/`PieceTemplate`/`edges`) is breaking and is
  stamped as a minor under this exception. The exception ends at the first
  production write of a `JiggDissection`-shaped cut to a real `cuts` table.

**Transport feeds are not spec documents.** Jigg's internal daily feed (the
`daily_variant_cuts` table and the `/daily` response's `cut` field) carries
seam geometry in the §6 canonical form but is a scratch transport, not a
spec document: it has no `mimetype`, zip entry or `specVersion`, and writing
to it is not a production write of any document type above.

**Immutability boundary.** `.jiggsaw` content and `glue.json` +
`dissection.json` within `.jiggstate` are immutable regardless of version
upgrades. A specVersion upgrade re-serializes mutable entries only
(`header.json`, `assembly.json`); immutable entries are carried
byte-for-byte, preserving all content hashes.

---

## 11. Engine Conventions (informative checklist)

This section is a convenience index of rules not enforceable by the type
system. It is **informative** — the normative definition of each rule lives
in the referenced section. On any discrepancy, the referenced section wins.

- All pieces initialised to STAGE_BENCH at game creation (§4, §7)
- Engine MUST NOT assign `"table"` or `"bench"` as a UserStageId (§4)
- Movement to STAGE_BENCH rejected unless source is also STAGE_BENCH (§4)
- Ghost tray: pieces referencing missing stageId move to STAGE_TABLE (§4)
- On bench extraction: engine MUST assign a valid pos before writing state (§4)
- Invariant P1: placed === true implies clusterId absent; enforced immediately (§7)
- Engines SHOULD ensure placed pieces reside in STAGE_TABLE (§7)
- clusterCount and assemblyProgress computed per §7 definitions; guard and
  clamp required (§7)
- Cardinal rotation only — engines MUST write only normalized rot values (§7)
- rot normalization: wrap to [0, 360), snap to nearest cardinal, ties clockwise (§7)
- Random cardinal rot assigned to every piece at game creation (§7)
- No rotation interaction while piece is in STAGE_BENCH (§7)
- z absent for bench pieces; renormalized to a dense sequence on save (§7)
- Camera/viewport state never persisted in the format — engine-local,
  keyed by JiggGlue.uri (§7)
- playTimeSeconds increments only during active interaction (§7)
- clusterId is NanoID(8) — generated fresh at every snap event (§7)
- Engines MUST NOT merge clusters with incompatible rotations (§7)
- moves.jsonl is append-only; preserved even when not understood (§7, §10)
- Save boundary: omit clusterId for single-member unplaced groups (§7 boundary rule)
- Save boundary is a projection — MUST NOT mutate the live runtime model (§7)
- Round-trip test: load fixture → save → bytes identical (§7)
- displayCredit derived from credit if present, else attributions[0].name (§5)
- JiggGlue.puzzleUri mismatch on load is fatal — abort immediately (§7)
- Dissection.puzzleUri SHOULD be verified against the containing bundle (§6)
- assemblyHash on header computed over exact archive bytes, no reformatting (§8)
- Seams: one per interior boundary, integer coordinates, corners matched;
  producers MUST emit them so; engines MAY validate on load (§6)
- Seam geometry converts to pixels multiply-then-divide (§6)
- Rotation is runtime-only. Engines MUST NOT apply or assume any rotation
  when reading canonical geometry from Dissection (§6)
- Unknown fields ignored; unknown zip entries preserved byte-for-byte (§10)

---

## 12. Key Architectural Decisions

| Decision | Rationale |
|---|---|
| `.jigg` is the only user format | Users never handle .jiggsaw or .jiggstate directly |
| Holy Trinity uncompressed | Zero-decompression shelf rendering |
| `glue.json` uncompressed in .jiggstate | Fast-fail identity check before decompression |
| `JiggGlue` named after puzzle glue | Physical metaphor — seals playthrough to puzzle permanently |
| No header on .jiggstate | Progress lives in .jigg header |
| `specVersion` is major.minor | Major carries the compatibility contract; minor is informational for additive changes. Patch versions are meaningless for a file format. |
| Unknown entries preserved byte-for-byte | Optional entries (e.g. moves.jsonl) and future additions survive round-trips through older engines |
| `moves.jsonl` optional in .jiggstate | An exported .jigg carries its full provenance — replayable, auditable, server-validatable later. Optional so minimal engines stay conformant. |
| Solve log subordinate to assembly | Header fields computed from assembly only — log is history, not state |
| Scheduling/catalog facts outside the format | Daily numbering etc. are service-layer facts keyed by uri. Keeps immutable files from encoding mutable relationships. |
| Spec types are persisted shapes only | Runtime enrichments (single-piece groups, bench layout, camera) belong to engines — typing them in the spec couples the format to one implementation |
| `JiggUri` locked core type union | No open string fallback — new core types require spec change |
| Extension URI types namespaced | Third-party types are distinguishable and safe to ignore |
| `JiggManifest` not `JiggSawManifest` | Concept-only naming. Manifest belongs to the puzzle, not the format container. |
| `artist` vs `org` URI types | Distinct marketplace browsing — by person vs by institution |
| `STAGE_TABLE` named for interaction | Stage names reflect behavior, not correctness semantics |
| `STAGE_BENCH` required and one-way | Deterministic lifecycle: bench → table. Eliminates dual initialisation paths. |
| `placed` is a state flag, not a stage | Prevents implementors treating placement as a stage transition |
| `placed` sole correctness authority | Decoupled from stage — stage is a consequence of placement, not a co-constraint |
| Engines SHOULD move placed pieces to `STAGE_TABLE` | Preserves expected UX without hard-coupling placed to stage |
| Invariant P1 (`placed` → no `clusterId`) | A placed piece is solved and individual — group membership ends at placement |
| Unplaced piece rule | Keeps invariant total if UX evolves to allow unplacing |
| `stageId` always explicit | Eliminates undefined/bench ambiguity in serialization |
| `UserStageId` type | Makes user tray ID intent explicit in the type system |
| No clustering on bench | Bench is a clean start — no pre-grouping, no merge edge cases |
| No clusters at game creation | Guarantees fully disconnected starting graph |
| `clusterId` authoritative | Deriving from spatial graph introduces edge cases and cross-device divergence |
| Runtime cluster-of-1 vs persisted absence | Uniform runtime interface (all table operations take clusterId) without diluting persisted semantics — presence in the file encodes connectedness, not group membership; single-member IDs are projection-stripped at the save boundary |
| `clusterCount` defined over persisted state | placed region counts as one unit — keeps assemblyProgress monotonic and 1.0 at completion under the boundary rule and P1 |
| Cluster merge tie-breaker on equal size | Lower origin index survives — fully deterministic with no coordination |
| Cluster merge origin fixed in world space | Absorbed pieces recompute — deterministic across devices |
| Rotation compatibility required for cluster merge | Prevents half-rotated cluster bugs — snap conditions must be satisfied |
| `RotationConfig` removed entirely | Cardinal rotation is not configurable — a type with only one valid value is not configuration |
| Cardinal rotation only | Free rotation undermines crisp `placed` semantics and deterministic snapping |
| Rotation normalization: wrap then snap | Handles all real number inputs including negatives. Deterministic across engines. |
| Engines MUST write only normalized `rot` | Prevents lazy-write implementations. Normalization on load is legacy safety net only. |
| Random cardinal rotation at game creation | Physical scattered appearance. Engine concern — not defined by dissection. |
| No rotation interaction on bench | Bench is a staging area. Rotation becomes active on extraction. |
| `rot` persists for bench pieces | Rotation is playthrough state even before extraction |
| `pos` absent iff `STAGE_BENCH` | Bench layout is ephemeral and engine-owned |
| `z` optional, absent on bench | Stacking is authoritative like clusterId — reshuffle-free restore — but optional so minimal engines stay conformant. Bench excluded by the same rule as pos. |
| Camera/viewport state excluded from format | Device-scoped, not playthrough-scoped — syncing a .jiggstate across devices must not restore a nonsensical camera. Engine-local, keyed by JiggGlue.uri. |
| Single global coordinate space | No transforms on stage transition. Clusters trivial. No drift. |
| `pos` stability scoped to non-bench transitions | Bench → table creates pos for the first time — no-transform rule applies between non-bench stages only |
| Global coordinate space engine-defined | No implicit normalization assumed. Origin and scale are engine concerns. |
| `meanColor` immutable on `PieceMeta` | Palette mapping is runtime — regenerating palette touches one array not 500+ records |
| sRGB + Euclidean distance | Deterministic palette mapping across clients |
| `palette` on `JiggAssembly` only | Playthrough concern — product is not affected |
| `palette` persists on assembly | Playthrough preference — user's centroid choices survive reload |
| Geometry is shared boundaries (`seams`), not piece outlines (1.1) | What the cutter produces natively; each interior boundary stored once, so two pieces can never disagree about their shared edge. Rebuilding an outline is a small mechanical step (§6). Replaced `PieceDefinition`/`PieceTemplate`/`edges`. |
| No `direction`, `hasTab` or `edges` stored | Each is derivable from cells and points. A stored copy inside the hashed geometry could disagree with the points, and the points would have to win. |
| Integer fixed-point per-piece units, `unitsPerPiece` = 10000 | Exact, hashable, resolution-independent; ≈0.03 px at typical piece sizes. Changing it changes every hash. |
| Grid-only geometry in 1.1 | Matches the only producer. Authored layouts need a new geometry kind, not a partial generalization of this one. |
| Seam validity is a producer obligation | Generators MUST emit complete, corner-matched, integer seams; consumer validation is optional defense, not the enforcement point |
| `image` on `JiggDissection` | Dissection owns its coordinate space. Engine no longer depends on `JiggManifest.image` during runtime geometry work. |
| `puzzleUri` on `JiggDissection` | A cut is never valid against a different puzzle — dissection carries its own binding rather than relying on container context |
| `palette` on `JiggDissection` | Canonical palette is a product of the cut, not the playthrough. Dissection owns the baseline; Assembly overrides it. Prevents recomputation drift and Dissection mutation. |
| No rotation in dissection geometry | A piece's canonical position (its cell) is definitionally unrotated. Rotation is a runtime property (`PieceState.rot`) — it has no place in dissection geometry. |
| Integrity severity tiers | Metadata changes don't corrupt a 90%-complete save |
| Runtime dissection is sovereign | User chose their cut — artist default changes are informational only |
| `assemblyHash` over exact bytes, no normalization | Removes ambiguity across serializers — any reformatting produces a different hash |
| `assemblyHash` on header | Self-healing cache — detects stale header without full assembly parse |
| `completed` derived not stored | Eliminates sync risk — always computable from placedCount and pieceCount |
| Single JiggState per .jigg | v1 simplicity. New game overwrites. Multiple playthroughs deferred. |
| `JiggGlue` mismatch is fatal | Prevents rehydrating state onto a different puzzle |
| Filename is UX only | Consumers always key on internal uri |
| §11 checklist is informative | Each rule normative in exactly one section — duplicated normative text diverges under maintenance |

---

## 13. Deferred

- **Tags** — controlled vocabulary tag registry. TagId type and TAG_REGISTRY
  planned in future tags.ts.
- **`.jiggcut` cut packs** — JiggDissection will add cutId and cutVersion.
- **Attribution Registry** — maps JiggUri to full entity records.
- **Multiplayer / conflict resolution** — JiggGlue.uri enables sync.
  Merge precedence deferred pending multiplayer requirements.
- **Deterministic clusterId** — hash(sorted(pieceIds)) for deterministic merge.
  Deferred pending multiplayer requirements.
- **Free rotation** — not part of the model. Revisit only if creative or
  aesthetic modes are introduced post-launch.
- **Deterministic scatter** — initial rotation and bench-extraction scatter
  may later be seeded from puzzle × player identity for competitive fairness.
  Random is fine for v1.
- **Multiple playthroughs per puzzle** — a .jigg currently holds at most one
  JiggState. JiggGlue.uri is the extension point if replay history is
  required post-launch.
- **Formal invariants** — machine-checkable rules. Future validation layer.
- **Solve-log event schema** — owned by the solve-log specification.
  This format mandates only the container rules for `moves.jsonl` (§7).
- **Type-surface drift check** — CI verification that types.ts exports match
  this document (api-extractor or ts-morph surface report). Planned as a
  dedicated story after reconciliation.