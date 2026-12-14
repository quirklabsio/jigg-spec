# jigg file format specification

## 1. Overview

**One file format: `.jigg`**, mimetype `application/vnd.jigg+zip`.

**Not shipped in v1.** `.jigg` export and import are V2 work. This document
shapes the format now so that export later is mostly serialization, not
redesign. Jigg's v1 client persists progress locally and does not read or
write `.jigg` files.

**Retired:** `.jiggsaw` and `.jiggstate` are retired as file types,
extensions and mimetypes (`application/jiggsaw+zip`,
`application/jiggstate+zip`), and so is the old `application/jigg+zip`.
Earlier revisions nested one zip inside another (a `.jigg` holding a
`.jiggsaw`, and separately a `.jiggstate` holding its own entries). This
revision replaces that with **one flat archive**. That is a structural
simplification, not a rename.

The archive holds a small set of JSON **documents**, each describing one
thing:

| Document | Describes |
|---|---|
| `JiggManifest` | The archive itself: what is in it, and where |
| `JiggHeader` | A non-authoritative card for library display |
| `JiggArtwork` | An image, with its rights and attribution — what you see |
| `JiggCut` | Piece geometry — how an image is divided |
| `JiggBoard` | An artwork, a cut and a fit — the composition you solve |
| `JiggAttempt` | One effort to solve a board, containing its State (progress) |

Key principles:
- **A `.jigg` is a container, never an identity** (§2).
- **Geometry is authoritative; generation is provenance** (§6).
- **Each fact lives on the narrowest entity it depends on, and only there.**
  Image facts (including `title`) live on `JiggArtwork`, geometry facts on
  `JiggCut`, and facts that depend on both (per-piece and per-board color)
  on `JiggBoard`. No fact is stored twice.
- **A derived field is dropped only when the spec defines a deterministic
  derivation from other stored data.** That is why `direction`, `hasTab`
  and `edges` are not stored (§6) and why `JiggArtwork` has no
  `aspectRatio`; it is also why `representativeColor` *is* stored (§5) —
  nothing derives it from geometry.
- **Strict writers, tolerant readers** (§10).
- Every field has a documented source of truth.
- Offline-first identity — URIs locally generated, globally valid.
- Stage naming reflects interaction model, not correctness semantics.
- Correctness is owned entirely by `placed: boolean`, not stage identity.
- The spec defines persisted shapes only. Runtime enrichments (single-piece
  groups, bench layout, camera state) are engine-internal and have no types
  in this package.
- **Format identity is decoupled from type names.** The extension, mimetype
  and entry/directory names are external identity. Renaming a TypeScript
  interface never renames the format, and a type rename is never licence to
  change the mimetype.
- Each normative rule is defined in exactly one section. Other sections
  reference it. Section 11 (Engine Conventions) is an informative checklist,
  not a second source of truth.

---

## 2. Container

### Layout

```
mimetype
header.json              JiggHeader (§5)
thumb.webp               the artwork's thumbnail, referenced by JiggArtwork
manifest.json            JiggManifest (§5)
artwork/                 JiggArtwork document + image.*
cuts/{token}.json        JiggCut (§6) — shipped with the product, or generated during play
boards/{token}.json      JiggBoard (§5) — shipped with the product, or created during play
attempts/{token}.json    JiggAttempt (§7), containing its State
attempts/{token}.moves.jsonl   optional solve log of that attempt (§7)
```

`{token}` is the token part of the document's own `JiggUri`. Directories
carry no extension or mimetype of their own. The manifest is the only
mapping from document URIs to paths (§5); readers locate documents through
it, not by guessing paths.

### The `mimetype` entry

The `mimetype` entry MUST be the first entry in the zip, stored
uncompressed (no Deflate), with no extra field, containing exactly the
ASCII bytes `application/vnd.jigg+zip` with no trailing newline.

### Holy Trinity

`mimetype`, `header.json` and `thumb.webp` are stored uncompressed, so a
library can render a card without decompressing anything. `mimetype` MUST
be the first entry. Producers SHOULD write `header.json` and `thumb.webp`
immediately after it, which lets readers that fetch only the start of a
file render a card. Readers MUST locate all three by path and MUST NOT
depend on their order. `thumb.webp` is the artwork's thumbnail (referenced
by `JiggArtwork`), not a copy.

Position is a MUST only for `mimetype`. A file with `header.json` or
`thumb.webp` out of position is still valid. There is exactly one
thumbnail, at the top level; nothing is duplicated under `artwork/`.

`thumb.webp` is binary — no base64 overhead, streamable, readable by any
ZIP-aware tool without knowing the spec.

### A `.jigg` is a container, never an identity

No artwork's, cut's, board's or attempt's identity depends on the file it is
found in. Copying a file keeps every URI. A URI inside a file is a
**claim**, not proof: trust requires checking it against the registry (the
backend). Boards generated on a player's device during play are not in the
registry, which is why they never count toward rankings. A hash of the
whole file is never an identity — every save changes the file.

### Product layer and player layer

- **Product layer:** the artwork, plus any cuts and boards shipped with it.
  Authored special cuts (whimsy, special editions) always ship as product.
  The header (`header.json`) is product-layer.
- **Player layer:** cuts and boards generated when a player picks a
  configuration (§6), plus every attempt and its solve log.

The manifest tags each entry's layer (`product` | `player`). A producer MUST
be able to extract the product layer clean of all player data ("share
clean"); the result is a valid `.jigg` on its own. **What the marketplace
sells or distributes is a `.jigg` holding only the product layer.**

Today the player layer is the documented target, not a shipped path: v1 is
daily-only, with one fixed piece count and no configuration picker, so
nothing in v1 generates a cut during play.

### Every `.jigg` is playable without a cut generator

Producers MUST ship at least one board, with its cut, in the product layer.
The manifest names it as `defaultBoard`.

`defaultBoard` MUST reference a product-layer board whose `artworkUri` and
`cutUri` both resolve to product-layer documents, and MUST NOT be repointed
at a board created during play. This is what keeps "share clean" from
leaving `defaultBoard` dangling: stripping every player-layer entry never
removes anything `defaultBoard` needs.

Readers MUST be able to open `defaultBoard`. Readers MAY offer other boards,
resume attempts, or generate new configurations.

### Written once, never edited

Mutability is per entry, not per format:

| Entry | Rule |
|---|---|
| `JiggArtwork`, `JiggCut`, `JiggBoard` | Immutable once written. A revision is a new document with a new token, never an in-place edit. |
| `JiggHeader` | Written once with the product layer, never rewritten within a file (§5). |
| `JiggManifest` | Mutable, within the limits below. Every append updates it to list the new document. |
| `JiggAttempt` | Its token is stable for its whole lifecycle. Its `status` and State change in place, as the one designed exception, until it is terminal (§7). |
| Solve log | Append-only while its attempt is `started`; frozen after (§7). |

Cuts and boards generated during play are **appended** to the archive as
new entries, never folded into an existing document.

What "the manifest changes over time" permits, precisely:
- An existing entry's `uri`, `path` and `layer` never change once written.
- The manifest's `artwork` and `defaultBoard` fields never change.
- Artwork, cut and board entries are only ever added, never removed in
  place.
- Attempt entries MAY be removed — deleting a save is the player's call, and
  nothing else depends on an attempt's continued presence. Removing an
  attempt removes its solve log with it.
- "Share clean" produces a new file. It is never an in-place edit of the
  original.

### Extensions

Any document MAY carry `extensions: { "<vendor-id>": { ... } }` for
application-specific data (camera or viewport state, UI preferences,
anything client-local that was never meant to be portable).

- Readers MUST ignore vendor ids they don't recognize.
- Nothing needed to open or solve a board may live under `extensions`.
- Spec fields never move into or out of `extensions`. Adding a real spec
  field is always a version change under §10, never a migration out of a
  vendor block.

---

## 3. Identity Model

`JiggUri`:
- URN semantics — identity not location
- Format: `jigg:{type}:{token}` where token is a Base62 NanoID (22 chars,
  ~131 bits)
- Core types (reserved, closed): `artist`, `org`, `puzzle`, `artwork`,
  `cut`, `board`, `attempt`
- Extension types: namespaced with at least one dot e.g.
  `jigg:cut.template:abc123`
- Unknown types MUST NOT cause load failure — treated as opaque identifiers
- Parsing: `const [_, type, token] = uri.split(':')`

Core types:
- `artist` — individual creators
- `org` — institutions, brands, publishers e.g. The Met, BearPark
- `artwork` — an immutable image (§5 `JiggArtwork`)
- `cut` — piece geometry (§6 `JiggCut`)
- `board` — an artwork + cut + fit composition (§5 `JiggBoard`)
- `attempt` — one effort to solve a board (§7 `JiggAttempt`). Replaces the
  retired `state` type.
- `puzzle` — catalog and attribution identity only. It is used server-side
  (catalog records, play routes, attribution records) and **never appears
  inside a `.jigg` document**: there is no file-level puzzle type.

The core type list is closed. There is no open string fallback; adding a
core type is a spec change.

Documents reference each other by `JiggUri`. **Tokens are minted, global,
stable, and never derived from content.** Two documents with identical
content created separately are two entities. The client mints tokens for
cuts, boards and attempts it creates on a device, with the same scheme the
backend uses, so no remapping is needed later.

**Collisions.** Collision probability at ~131 bits is negligible whoever
mints. The registry enforces uniqueness when a document is eventually
registered with it, not before. A client creating a cut or board locally
does not and cannot check against the registry; registering player-layer
documents with the backend is Deferred (§13). If registration ever finds a
clash, that is a registration failure requiring a new token and updated
references, not a write-time check.

Identity hierarchy:
| Scope | Format | Lifetime |
|---|---|---|
| Global | `jigg:{type}:{nanoid22}` | Forever |
| User resource | `nanoid(8)` | Life of an attempt — user tray IDs, cluster IDs |
| Local atom | `PieceMeta.id` | Life of the cut |

### File versus backend

| In the file | On the backend only |
|---|---|
| Artwork: image, thumbnail, attribution snapshot | Product/catalog identity, pricing, entitlements |
| Cuts and boards, shipped or generated | Daily schedule and daily boards (authoritative) |
| The player's own attempts and State | Leaderboards and verified results |
| | Other players' attempts |
| | Attribution source of truth |
| | Anti-cheat, analytics |

The format MUST NOT grow fields encoding schedule, catalog position,
pricing or entitlement. Which board is "daily #N", where it appears in a
storefront and when it was published are service-layer facts keyed by URI.

A daily is a board the server publishes with a fixed cut. Exported, it
becomes an ordinary `.jigg`: the artwork, that cut, that board, and the
player's own attempts. An exported daily keeps the server's registered
board token and is verified against the registry under that token. A board
generated on a player's device with geometry identical to a daily's gets
its own, different token and is never treated as that daily — the registry
checks token identity, not content. The file is never trusted for anything
competitive.

---

## 4. Stage System

STAGE_TABLE and STAGE_BENCH are required spec-defined stages.
All pieces MUST be initialised in STAGE_BENCH when an attempt is created.

The lifecycle is: bench → table. Placement is a state transition, not a stage.
"placed" is not a stage — it is a boolean flag indicating correctness.

STAGE_BENCH is a one-way origin. Pieces MUST NOT transition into STAGE_BENCH
after leaving it.

User tray IDs are typed as UserStageId (string).
Engine MUST NOT generate a UserStageId of "table" or "bench".

All persisted `PieceState.pos` values exist in one global coordinate space:
the board's own space, defined in §7 (State coordinates).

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

## 5. Documents: manifest, header, artwork, board

Every document except `JiggHeader` carries its own `specVersion` (§10).
Every document MAY carry `extensions` (§2).

### `JiggManifest` (`manifest.json`)

The archive's registry. Fields:
- `specVersion` — the bundle's version. Its major carries the compatibility
  contract for the whole archive (§10).
- `entries[]` — one row per **document** in the archive. Payload files are
  never listed: `image.*` under `artwork/` and the top-level `thumb.webp`
  are referenced by path from the `JiggArtwork` that owns them, and a solve
  log from the `JiggAttempt` that owns it. Each row has:
  - `type` — `header` | `artwork` | `cut` | `board` | `attempt`, or an
    entry type a reader may not recognize (§10)
  - `path`
  - `layer` — `product` | `player`
  - `specVersion` — that document's own version
  - `uri` — that document's `JiggUri`

  `specVersion` and `uri` are both absent only for the `header` entry.
- `artwork` — the product's root artwork URI.
- `defaultBoard` — a board URI, constrained as in §2 (product-layer only).

The manifest is the only place that maps document URIs to paths. Nothing
else in the archive duplicates that mapping.

### `JiggHeader` (`header.json`)

A small, **non-authoritative** projection for library display, at the
fixed path `header.json`. It exists so that third-party library tools (OS
thumbnail or Quick Look plugins, file browsers, local libraries) have a
tiny, stable contract that survives changes to the document model, needing
only the header and the thumbnail.

- It is a product-layer document, listed in the manifest with type
  `header`. It has **no URI** — it is a projection, not an entity — and
  **no `specVersion` of its own**: it is versioned by the bundle's
  `specVersion`.
- Fields:
  - `displayTitle` — `defaultBoard`'s override `title` if present,
    otherwise the artwork's `title`.
  - `credit` — the artwork's `credit` if present, otherwise
    `attributions[0].name`.
  - `thumbnail` — the path of the artwork's thumbnail payload
    (`thumb.webp`). There is no second copy.
- **Not authoritative.** Derived from the manifest, the artwork and
  `defaultBoard`. It is not identity, integrity or trust; when it disagrees
  with those documents, they win. It sits outside every integrity hash (§8).
- **Written once, with the product layer, and never regenerated within a
  file.** Its sources are immutable within the product layer (§2), so it
  never goes stale there. This does not extend across exports: a later
  export of the same artwork URI can carry a newer attribution snapshot
  (§5 `JiggArtwork`), and its header reflects that snapshot.
- It **MUST NOT contain any player-layer data** — progress, best time,
  anything from an attempt.
- Producers MUST write it. Readers MAY use it, and MUST fall back to
  manifest → artwork → `defaultBoard` when it is absent or the reader
  chooses not to trust it.

Additional header fields and a full library-presentation contract are
Deferred (§13).

### `JiggArtwork` (`artwork/`)

An immutable image, with the facts about it. Fields:
- `uri` — `jigg:artwork:{token}`. Permanently bound to one exact image; any
  change to the pixels is a new artwork with a new URI.
- `specVersion`
- `title` — the artwork's title. Boards of the same artwork share it.
- `image` — the path of the image payload under `artwork/`, and its
  payload hash (§8).
- `thumbnail` — the path of the top-level `thumb.webp`, and its payload
  hash (§8).
- `attributions[]` — ordered array, primary is `[0]`. Roles: artist,
  illustrator, photographer, publisher, brand, extensible string.
- `credit` — verbatim required attribution for institutions e.g.
  "Courtesy of The Metropolitan Museum of Art".
- `license` — e.g. "CC0", "Public Domain", "All Rights Reserved".
- `snapshotAt` — ISO 8601. When the attribution/licence snapshot was taken.

There is no `aspectRatio`: it is derivable from the image's own dimensions.

**Attribution is an export-time snapshot.** Image bytes are immutable and
hashed. `title`, `attributions`, `credit` and `license` reflect the
server-side record at export time and sit outside identity. When two files
disagree, the newer export wins, decided by `snapshotAt`. The registry stays
the source of truth regardless; `snapshotAt` only orders two files against
each other and never makes a snapshot authoritative.

**Same-URI rule.** Two `JiggArtwork` documents sharing one URI MUST have
identical image and thumbnail payload hashes; only `title`, `attributions`,
`credit`, `license` and `snapshotAt` may differ. A different image or
thumbnail hash under the same URI is invalid — a corrupt file or a forged
claim, never a legitimate update.

### `JiggBoard` (`boards/{token}.json`)

The solvable composition: an artwork, a cut, and a fit. Fields:
- `uri` — `jigg:board:{token}`, minted. Two boards with identical artwork,
  cut and fit are still two boards if they were created separately.
  Identity is not equivalence.
- `specVersion`
- `artworkUri`, `cutUri`
- `fit` — how the cut's board space maps onto the artwork's pixels. Its
  representation is not yet defined (scale, offset and crop are open). Until
  it is, a cut's board space maps onto the whole image, each axis scaled
  independently (§6 Coordinate space).
- `title` — optional override, for named special editions whose name
  differs from the artwork's. Absent means "use the artwork's title".
- `representativeColor[]` — optional (below).
- `palette` — optional (below).

A board has no integrity hash of its own: its identity is its minted token,
not a fingerprint.

#### `representativeColor` and `palette`

Both are facts about an artwork's pixels divided by a cut's geometry, so
they live on the board — not on the cut, which is reusable across
artworks.

- `representativeColor[]` — exactly one entry per piece, in
  `PieceMeta.index` order, never sparse. sRGB `#RRGGBB`. Optional at the
  field level (the whole array may be absent), complete when present.
- `palette` — `#RRGGBB[]`, a small set of k-means centroids, in the order
  the producer wrote them.

Both are **non-authoritative hints**: how a producer computes them is
unspecified (the representation is specified, the derivation is not); both
are outside every integrity hash; neither is needed to rebuild or validate
the board. Assigning pieces to palette colors happens at runtime (§7
Palette).

**Who computes them.** When Jigg's own client *creates* a board, it computes
`representativeColor` and `palette` once, from the artwork's live pixels,
and writes them. **For a board that already exists, Jigg's client MUST NOT
compute a replacement**: it uses the stored value when present, and omits
the enhancement when absent. Recomputing on an existing board reopens
cross-browser decode drift (different pixels in, different tint out);
every player on a board sees the same thing only because every client
trusts that board's one stored value. Third parties remain free to
recompute or ignore either field on any board — the MUST NOT binds Jigg's
own client toward an existing board, not the format in general.

This describes the target behaviour. Today Jigg's client recomputes these
values from live pixels on every load, because nothing persists boards yet.

---

## 6. JiggCut (`cuts/{token}.json`)

A cut is a fully self-contained, immutable geometric description of how an
image is divided, independent of any particular artwork. State is strictly
a runtime interpretation layer over it.

**The geometry in the file is authoritative; the algorithm that produced it
is not.** A reader MUST be able to rebuild every piece outline from this
section alone, without the producer's code. A cut generated during play is
generated once, stored, and never regenerated — browsers don't decode
images identically, so a seed alone is not portable.

**Scope: grid-only.** This geometry defines shared boundaries for grid-based
boards, matching Chop's current output. It is not the final representation
for arbitrary authored piece layouts. Supporting those will require a new
geometry kind (likely boundaries between piece identities, plus explicit
exterior boundaries and a defined ordering of boundaries around each piece)
and a further spec version bump.

Top-level fields:
- `uri` — `jigg:cut:{token}`, minted. A cut has no owning board or artwork:
  boards reference cuts (`JiggBoard.cutUri`), never the reverse.
- `specVersion` — see §10.
- `cols`, `rows` — required. The grid. Positive integers.
- `unitsPerPiece` — required. Fixed-point units per piece side, on each axis.
  Every current producer writes `10000`.
- `seams` — required. The cut geometry: every shared boundary between two
  adjacent cells, stored once (below).
- `integrity: { geometry }` — required. The geometry integrity hash (below).
- `pieces` — `PieceMeta[]`, one per cell.
- `whimsies` — optional `Record<string, WhimsyDefinition>`.
- `cutStyle` — optional. `"whimsy"` for a whimsy cut; absent is treated as
  `"grid"`.
- `recipe` — optional provenance (below).

### Configuration

A **configuration** is the set of user-selectable parameters that define a
requested cut. It is not everything that influences the generated geometry:
generator, version, seed and decoder are provenance (`recipe`), and two
generations of the same configuration may differ in them.

**The complete set of configuration parameters is `cols`, `rows` and
`cutStyle`.** Any future user-selectable parameter that changes the
requested cut (a preset, for example) MUST extend this definition, this
field list and the matching rule in the same change that introduces it.

**Matching rule.** Two cuts have the same configuration when their `cols`,
`rows` and `cutStyle` all match, with an absent `cutStyle` treated as
`"grid"`. This is a direct comparison of stored fields; no match key is
stored, because one would be a redundant field that could disagree with
its sources.

**Same configuration plays the same board, by default.** When a player
requests a configuration, Jigg's client scans the player's locally
available boards for this artwork for one whose cut matches by the rule
above. A match reuses that board — same token — rather than creating a new
board that merely shares the cut. No match generates a new cut and a new
board. **"New cut" is an explicit player action**: it always mints a new
cut and a new board, even if the regenerated geometry happens to be
identical. Personal bests compare only attempts on the same board; reuse is
what keeps "best time at 60 pieces" from silently spanning different
geometry.

Reuse is scoped to the player's own locally available boards. It is not a
global guarantee that a configuration resolves to the same board across
devices, accounts or players: tokens are minted, so two players generating
the same configuration independently get two boards. Cross-device sharing
of a daily's board works only because the daily is registered and every
client fetches the same token.

### `recipe` (provenance)

Optional. How the cut was produced. Read by tooling for reproducing and
auditing a generation; **never read by a solver**, and never matched
against.
- generator and version
- `preset` — an optional free-form label, provenance only
- the source image's original pixel dimensions at generation time
- decoder and version
- seed
- the source artwork URI, when image analysis shaped the geometry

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
- **Point roles.** A seam is one tab with a fixed layout, not six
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

A cut holds exactly one seam per interior boundary:
`(cols − 1)·rows + cols·(rows − 1)` seams, none duplicated, none flat.
Exterior edges are not stored: each board edge is a straight line between
adjacent grid corners. A cell side with no bounding seam is an exterior
side, and is flat.

### `PieceMeta`

- `id` — opaque, stable identity, scoped to the cut. Never positional.
- `index` — 0-based position. MUST equal `row·cols + col` for the piece's
  cell. This is how a reader locates a piece's four bounding seams; no
  separate `col`/`row` is stored.
- `whimsyId` — an authored label; absent for standard pieces.

`PieceMeta` carries no color: per-piece color depends on the artwork as
well as the cut, so it lives on the board (§5 `representativeColor`).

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

A hash over the geometry alone, so that two cuts with the same geometry
compare equal regardless of metadata. Stored as `integrity.geometry`.

- **Canonical object:** exactly `{ cols, rows, unitsPerPiece, seams }`.
  `uri`, `pieces`, `whimsies`, `cutStyle`, `recipe` and `specVersion` are
  excluded.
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
  recompute it and MUST treat a mismatch as a corrupt cut.
- It verifies a cut's geometry; it never identifies a cut or a board.

---

## 7. JiggAttempt and State (`attempts/{token}.json`)

An **attempt** is one effort to solve one board. **State** is its saved
progress. They are two concepts serialized as one document, because nothing
ever reads one without the other.

### `JiggAttempt`

- `uri` — `jigg:attempt:{token}`, minted when the attempt is created,
  stable for its whole lifecycle.
- `specVersion`
- `boardUri` — the board this attempt solves. This is the attempt's sole
  identity binding; a reader MUST NOT apply an attempt's State to any other
  board.
- `createdAt` — ISO 8601.
- `status` — `started` | `completed` | `abandoned`.
- `state` — the attempt's State (`JiggAssembly`, below).
- `movesLog` — optional. The path of this attempt's solve log
  (`attempts/{token}.moves.jsonl`). Absent means there is no log.

An attempt carries no hash of the board or artwork. Boards are immutable
(§2), so `boardUri` already detects everything a hash would.

The starting tray layout is the attempt's concern (derived from the
board's identity at creation), not the board's.

### Lifecycle

- An attempt is created when play starts; there is no "not started" status.
- `status` goes `started` → `completed` or `abandoned`.
- **`completed` and `abandoned` are terminal in this version of the format.**
  Neither returns to `started`, and nothing reopens either.
- **A `started` attempt may be resumed indefinitely.** Nothing times it out
  or moves it to `abandoned` on its own.
- A completed attempt's State is frozen at the moment of completion. It is
  the record personal bests are read from; nothing may rewrite it.
- **Restart creates a new attempt against the same board**, and marks the
  attempt it replaces `abandoned` if that one had not completed.
  **Completed attempts are kept**, never overwritten. A `.jigg` may hold any
  number of attempts.
- Reopening a terminal attempt is out of scope for this version of the
  format and would need a future, explicit format and product decision. A
  reader or client MUST NOT do it unilaterally. The alternative available
  now is a new attempt against the same board.

### State coordinates

Piece positions and any rotation anchor in State are expressed in the
board's own coordinate space — never screen pixels, image pixels, or any
viewport- or device-dependent unit. This is what makes a save portable
across devices with different screens.

- **Origin and axes** are those of the cut's coordinate space (§6): origin
  at the board's top-left corner, X increasing rightward, Y increasing
  downward, in `unitsPerPiece` units per piece on each axis.
- **Coordinates MAY be fractional.** Unlike seam coordinates, State
  positions are not required to be integers: a live position is continuous,
  and nothing in State is hashed the way geometry is.
- **A persisted `pos` is the center of the piece's grid cell**, not of its
  rendered outline: at the piece's solved position it is
  `((col + 0.5)·unitsPerPiece, (row + 0.5)·unitsPerPiece)`, and it moves
  with the piece. The outline is lopsided (tabs protrude asymmetrically),
  and its bounding-box center can shift between cardinal rotations; the
  grid-cell center does not.
- **Rotation is about that same point.** `rot` rotates the piece about its
  persisted `pos`.
- Rendering, viewport transforms and device-local scale factors are
  engine-internal. This contract covers only what is persisted.

### `JiggAssembly` (the State)

Rotation is cardinal only. Engines MUST support exactly four orientations:
0, 90, 180, 270 degrees. No configuration exists — this is fixed for all
attempts and all engines.

PieceState.rot stores degrees as a number. Valid values are {0, 90, 180, 270}.

Engines MUST write only normalized values to PieceState.rot.
Normalization on load is a safety net for invalid or legacy data only.

Normalization steps, applied in order:
1. Wrap input to [0, 360) — handles negative values and values ≥ 360
2. Snap to nearest of {0, 90, 180, 270} using angular distance modulo 360
3. Ties round to the next clockwise cardinal

When an attempt is created, engine assigns a random cardinal rotation to
every piece. This value is written to PieceState.rot immediately and
persists across sessions. Rotation is attempt state.

User interaction MUST NOT allow rotation while a piece remains in STAGE_BENCH.
On transition from STAGE_BENCH to any other stage, the existing rot value
carries over unchanged and becomes user-manipulable.

Initial rotation is an attempt concern — not defined by the cut.

Camera / viewport state is deliberately NOT part of the format. It is
device-scoped, not attempt-scoped — engines persist it locally, keyed
by `JiggAttempt.uri`.

Palette:
`palette` is an optional user override. When absent, engine uses
`JiggBoard.palette` without transformation — no merging, no blending.
Mutating `JiggBoard.palette` is never valid; State is the only override
point. User may regenerate palette — new centroids overwrite
`JiggAssembly.palette`. Palette persists across sessions as an attempt
preference. Engine maps each piece's `JiggBoard.representativeColor` entry
to the nearest centroid (Euclidean, sRGB) at runtime. When the board has
no `representativeColor`, palette mapping is omitted.

`playTimeSeconds`:
- Active play time in seconds. Source of truth on State.
- Engine increments during active interaction only.
- Pauses on idle / tab hidden / app backgrounded.
- Cannot be reconstructed after the fact — must be tracked explicitly.
- Each attempt tracks its own time independently.

`PieceState`:
- `stageId` is always explicit — never absent
- `pos` MUST be present iff `stageId !== STAGE_BENCH`, in State coordinates
  (above)
- `z` — optional stacking order. Higher renders above. MUST be absent for
  STAGE_BENCH pieces (same rule as `pos` — bench pieces do not participate
  in the coordinate space, stacking included). Absent elsewhere =
  engine-defined order. Engines that persist `z` SHOULD renormalize to a
  dense sequence on save. Pieces within a cluster share the cluster's
  stacking level; relative `z` within a cluster is not meaningful.

Attempt creation invariants — ALL of the following MUST hold for every piece:
- stageId === STAGE_BENCH
- pos is absent
- z is absent
- rot is a valid cardinal value (0 | 90 | 180 | 270)
- placed === false
- clusterId is absent

No clusters exist at attempt creation. The starting graph is fully
disconnected.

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
Derive group origin from the lowest PieceMeta.index member's pos.
All other members' local offsets are computed from that origin.

Cluster merge is only valid when all participating pieces satisfy snap
conditions, including rotation compatibility. Engines MUST NOT merge
clusters with incompatible rotations.

Cluster merging: larger group survives. If equal size, the cluster whose
origin piece has the lower PieceMeta.index survives. Absorbed group
ID is deleted. Absorbed pieces take the survivor ID. The surviving cluster's
origin piece (lowest PieceMeta.index) MUST remain fixed in the coordinate
space. All absorbed piece positions MUST be recomputed relative to that
origin.

No cluster breakup exists.
Invariant P1 applies (placed pieces carry no clusterId).
clusterId MUST be absent for STAGE_BENCH pieces.
clusterId MUST be absent for all pieces at attempt creation.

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
unconditional. Any leaked runtime cluster ID into the persisted State
changes the saved bytes on a load-then-save cycle with zero user actions.
A round-trip test (load fixture → save → assert bytes identical) is the
recommended regression harness for the save boundary.

Progress metrics (canonical definitions — any UI or library that shows
progress computes it from State this way; nothing caches these in the
product layer):
- `placedCount` — pieces correctly solved at canonical position.
  Exact canonical match. Never loosened.
- `clusterCount` — the number of independent physical units, computed from
  persisted state as:
    distinct `clusterId` values
    + unplaced pieces with no `clusterId` (each is its own unit)
    + 1 if any piece is placed (the entire solved region is one unit)
  Defined this way, a fresh attempt yields clusterCount === pieceCount and a
  completed attempt yields clusterCount === 1.
- `assemblyProgress` — `1 - (clusterCount - 1) / (pieceCount - 1)`.
  0.0 = all pieces separate. 1.0 = fully consolidated.
  Guard required: return 1.0 when pieceCount === 1. Clamp to [0, 1].
- `playTimeSeconds` — as above.

### Solve log (`attempts/{token}.moves.jsonl`)

Optional append-only event log of one attempt. A payload owned by its
`JiggAttempt` and referenced by `movesLog`; it is not listed in the
manifest. Provenance, not a source of truth.

- One self-contained JSON object per line.
- Each event MUST carry `seq` (integer, strictly increasing from 1, no gaps)
  and `at` (ISO 8601 timestamp). Remaining event schema is owned by the
  solve-log specification and versioned independently of this format.
- **Positions use State coordinates.** Any position in the log follows the
  State coordinate contract above: board-global, `unitsPerPiece` units,
  fractional allowed, grid-cell center.
- **It inherits its attempt's lifecycle.** It is appended to only while the
  attempt is `started`, frozen when the attempt is `completed` or
  `abandoned`, and removed with its attempt. Existing lines are never
  rewritten, reordered or deleted.
- **It inherits its attempt's layer.** It is player data; "share clean"
  drops it with its attempt.
- Engines that do not understand the log MUST preserve it unchanged when
  rewriting the archive (§10 unknown-entry rule).
- The log is subordinate to State: progress metrics are computed from
  State, never from the log. It exists so an attempt's history is portable,
  replayable and auditable.
- **The log is never trusted for anything competitive.** Like the rest of
  the file, it is a claim. Timestamps in it are client-reported and carry
  no authority.

---

## 8. Integrity

Integrity in this format is payload hashes, scoped explicitly.

**Covered:**
- `JiggCut.integrity.geometry` — covers `{ cols, rows, unitsPerPiece,
  seams }`, defined in §6.
- `JiggArtwork`'s image and thumbnail hashes — each covers its payload's
  bytes.

**Not covered:** board documents, the header, attribution and licence text,
recipes, `PieceMeta`, `representativeColor` and `palette`, hints, attempts,
State and solve logs. A verifier checks what is hashed; everything else is
trusted the way any other field in a file is trusted.

These hashes are content fingerprints, checked against the registry. They
are **not signatures**: anyone who edits a field can recompute its hash.
A hash of the whole file is never an identity.

A future **product rollup hash** — a canonical digest over the complete
product layer, every product-layer document's metadata and its referenced
payload bytes, the header included — is named here and not built. Its
construction is Deferred with signing (§13).

---

## 9. Filename Convention

Pattern: `{slug}_{shortId}.jigg` e.g. `autumn-forest_550e8400.jigg`
Filename is UX only — consumers MUST key on internal document URIs.

---

## 10. Versioning & Compatibility

`specVersion` is `{major}.{minor}`. **Major** carries the compatibility
contract: it increments only on breaking change — a change such that a
conforming reader for major N cannot safely read a major N+1 document.
**Minor** increments on additive change and is informational — except under
the pre-production exception below. Readers compare majors only; a higher
minor within the same major MUST NOT affect load or save behavior.

Forward-compatibility rules (normative):

- **A minor version may only add optional, ignorable entries or fields** —
  nothing a reader needs in order to open and solve a board it already
  understands.
- **Any change to how geometry or playability is interpreted** (a new
  segment type, a changed coordinate convention, a new field a solver
  cannot skip) **is a major bump**, never a minor one.
- **Readers MUST reject a document whose major exceeds the highest major
  they implement.** This applies to the bundle and to each document.
- **Each entry that carries a `specVersion` MUST have the same major as the
  bundle manifest's `specVersion`.** A mismatch is invalid, not a soft
  warning. The header carries none and is versioned by the bundle.

**Unknown fields.** Readers MUST ignore JSON fields they do not recognize.
Writers SHOULD preserve unknown fields when rewriting a document they
otherwise modify; readers MUST NOT fail on their presence.

**Unknown entries.** Readers MUST ignore manifest entry types and zip
entries they do not recognize, and MUST preserve them byte-for-byte when
rewriting an archive. "Ignore what you don't recognize" is safe only
because the rules above limit what a minor version may add.

**Same major.** Full read/write compatibility guaranteed, regardless of minor.

**Older file, newer engine.** Engines MUST load files with a lower major.
On save, engines MAY upgrade the mutable entries (manifest, attempts) to
their current version; the upgrade MUST be lossless with respect to fields
the engine understands. Immutable documents (artwork, cuts, boards, header)
are carried byte-for-byte, preserving every content hash.

**Newer file, older engine.** Engines MUST NOT write to a file whose major
exceeds the highest major they implement. They MAY offer a best-effort
read-only view, surfacing that the file was created by a newer version;
they MUST NOT silently drop content or persist any modification.

**Versions are stamped per document, not as one spec-wide number.** Each
document carries the version of its own shape. A document whose shape did
not change keeps its version when another document's shape moves. Minors
MAY differ within an archive; majors MUST NOT.

**Pre-production exception (minor bumps for breaking change).** A document
type that has never had a production write MAY take a breaking change as a
minor bump. The exception is scoped per document type, never format-wide,
and ends for that type at its first production write — not when a table or
schema for it exists. After that write, a breaking change to it is a major
bump, without exception.

- The State shape (`JiggAssembly`) has a production producer (Jigg's local
  session snapshots, stamped `1.0`) and is never covered.
- The cut geometry (shipped as `JiggDissection` `1.1`, now `JiggCut` `1.2`)
  was covered until the first production write of a cut to a real `cuts`
  table, which happened on 2026-12-14 (UTC). The exception has ended for
  `JiggCut`: a breaking change to it is now a major bump.

**Version stamps for this revision are not yet assigned.** This revision
defines the container and documents in prose; the types that implement it,
and the version each document stamps, come with the type changes that
follow it. One consequence is already fixed by the rules above: the State
coordinate contract (§7) changes how State positions are interpreted, which
is a breaking change to the State shape. How that change is versioned is
decided when those types are stamped, not here.

**Transport feeds are not spec documents.** Jigg's `/daily` response's
`cut` field carries seam geometry in the §6 canonical form but is a
transport, not a spec document: it has no `mimetype`, zip entry or
`specVersion`. Each stored cut it is read from records the `JiggCut`
version it was written under.

---

## 11. Engine Conventions (informative checklist)

This section is a convenience index of rules not enforceable by the type
system. It is **informative** — the normative definition of each rule lives
in the referenced section. On any discrepancy, the referenced section wins.

- `mimetype` first, stored, no extra field, exact bytes, no newline (§2)
- Holy Trinity stored uncompressed; readers find entries by path, never by
  order (§2)
- Producers ship a product-layer `defaultBoard` with its cut; readers MUST
  open it (§2)
- `defaultBoard` never points at a player-layer board (§2)
- Artwork, cuts and boards never edited in place; new ones appended (§2)
- Unknown `extensions` vendor ids ignored; nothing playable inside them (§2)
- Producers MUST write `header.json`; readers MAY use it, with fallback (§5)
- Header carries no player data and is never rewritten within a file (§5)
- Same artwork URI ⇒ same image and thumbnail hashes (§5)
- Jigg's client never recomputes `representativeColor`/`palette` for an
  existing board (§5)
- Same configuration reuses the same local board; "new cut" mints new (§6)
- All pieces initialised to STAGE_BENCH at attempt creation (§4, §7)
- Engine MUST NOT assign `"table"` or `"bench"` as a UserStageId (§4)
- Movement to STAGE_BENCH rejected unless source is also STAGE_BENCH (§4)
- Ghost tray: pieces referencing missing stageId move to STAGE_TABLE (§4)
- On bench extraction: engine MUST assign a valid pos before writing state (§4)
- State positions in board units, grid-cell center, fractional allowed (§7)
- Attempt `completed`/`abandoned` are terminal; completed State frozen (§7)
- Restart creates a new attempt; completed attempts are kept (§7)
- Invariant P1: placed === true implies clusterId absent; enforced immediately (§7)
- Engines SHOULD ensure placed pieces reside in STAGE_TABLE (§7)
- clusterCount and assemblyProgress computed per §7 definitions; guard and
  clamp required (§7)
- Cardinal rotation only — engines MUST write only normalized rot values (§7)
- rot normalization: wrap to [0, 360), snap to nearest cardinal, ties clockwise (§7)
- Random cardinal rot assigned to every piece at attempt creation (§7)
- No rotation interaction while piece is in STAGE_BENCH (§7)
- z absent for bench pieces; renormalized to a dense sequence on save (§7)
- Camera/viewport state never persisted in the format — engine-local,
  keyed by JiggAttempt.uri (§7)
- playTimeSeconds increments only during active interaction (§7)
- clusterId is NanoID(8) — generated fresh at every snap event (§7)
- Engines MUST NOT merge clusters with incompatible rotations (§7)
- Solve log append-only while started, frozen after, State coordinates (§7)
- Save boundary: omit clusterId for single-member unplaced groups (§7 boundary rule)
- Save boundary is a projection — MUST NOT mutate the live runtime model (§7)
- Round-trip test: load fixture → save → bytes identical (§7)
- Attempt State never applied to a board other than its `boardUri` (§7)
- Seams: one per interior boundary, integer coordinates, corners matched;
  producers MUST emit them so; engines MAY validate on load (§6)
- Seam geometry converts to pixels multiply-then-divide (§6)
- Rotation is runtime-only. Engines MUST NOT apply or assume any rotation
  when reading canonical geometry from a cut (§6)
- Entry `specVersion` major equals the bundle's (§10)
- Unknown fields ignored; unknown entries preserved byte-for-byte (§10)

---

## 12. Key Architectural Decisions

Reversed decisions are kept with a superseded note rather than deleted.

| Decision | Rationale |
|---|---|
| One file format, `.jigg`, `application/vnd.jigg+zip` | One flat archive replaces the nested `.jigg`/`.jiggsaw`/`.jiggstate` model. `vnd.` tree because the old names sat in the IETF standards tree, unregistered. |
| A `.jigg` is a container, never an identity | Copying a file keeps every URI. A URI in a file is a claim; the registry is proof. |
| Product layer vs. player layer, tagged per entry | "Share clean" and marketplace distribution need the product separable from play data. |
| `defaultBoard` required, product-layer only | Every file opens without a cut generator, and stripping player data never breaks that. |
| Per-entry mutability, not per-format | Artwork, cuts and boards immutable and appended; only the manifest and an attempt's status/State change in place. |
| Holy Trinity uncompressed; position a MUST only for `mimetype` | A library renders a card with no decompression. Readers locate by path, so ordering is a producer courtesy, never a validity rule. |
| `JiggHeader` kept as a non-authoritative, write-once projection | Gives third-party library tools a tiny contract that survives document-model changes. No player data, so it never goes stale. |
| `JiggHeader` has no `specVersion` | A projection, versioned by the bundle; versioning the same fact twice buys nothing. |
| Narrowest-entity rule | Each fact on the entity it depends on: no fact stored twice, so nothing can disagree with itself. |
| `title` on `JiggArtwork`, override-only on `JiggBoard` | Boards of one artwork share its title. |
| No `aspectRatio` on `JiggArtwork` | Derivable from the image. |
| `snapshotAt` on `JiggArtwork`; newer export wins | "Newer wins" needs something to compare. The registry stays the source of truth. Deliberately weaker than the retired integrity severity tiers. |
| Same artwork URI ⇒ same payload hashes | A new image is a new artwork. |
| `representativeColor[]` and `palette` on `JiggBoard` | Both depend on artwork pixels and cut geometry. A reusable cut can't carry them. |
| Jigg's client never recomputes them for an existing board | Recomputation reopens cross-browser decode drift. Computed once at board creation. |
| Configuration is `cols`, `rows`, `cutStyle` | User-selectable parameters only; generator, version, seed and decoder are provenance. |
| Same configuration reuses the same local board | Keeps personal bests comparing like with like. Local scope only — tokens are minted. |
| No match key stored | Would duplicate fields already on the cut. |
| `JiggCut` has no `puzzleUri` | A reusable cut has no owning board. Boards reference cuts. |
| Source pixel dimensions move to `JiggCut.recipe` | Under reuse they describe one generation, not the geometry. |
| Attempt and State are one document | Nothing reads one without the other. |
| Attempt `status` stored; terminal states final | Lifecycle is explicit. A completed State is the personal-best record. |
| Restart creates a new attempt; completed attempts kept | Replaces "one state per `.jigg`, new game overwrites". |
| `boardUri` is an attempt's sole identity check | Boards are immutable, so a hash would detect nothing more. Replaces `manifestHash`. |
| State positions in board units, grid-cell center | Portable across screens; the grid-cell center is rotation-invariant. |
| Solve log beside its attempt, inheriting its lifecycle and layer | Keeps the existing feature with a home consistent with the payload rule. |
| `extensions` vendor namespace | App-specific data never collides with a future spec field. |
| Strict writers, tolerant readers; minor bumps only ignorable | "Ignore what you don't recognize" is safe only if minors can't add anything load-bearing. |
| Integrity is payload hashes, scope listed | Fingerprints, not signatures. What isn't hashed is said explicitly. |
| Format identity decoupled from type names | A type rename never renames the format. |
| `JiggUri` core types: `artist`, `org`, `puzzle`, `artwork`, `cut`, `board`, `attempt` | `attempt` replaces `state`. `puzzle` is catalog/attribution only, never inside a file. |
| `JiggUri` locked core type union | No open string fallback — new core types require spec change |
| Extension URI types namespaced | Third-party types are distinguishable and safe to ignore |
| File vs. backend boundary | Schedule, catalog, entitlements, leaderboards and anti-cheat never live in the file. |
| `specVersion` is major.minor | Major carries the compatibility contract; minor is informational for additive changes. Patch versions are meaningless for a file format. |
| Unknown entries preserved byte-for-byte | Optional entries (e.g. solve logs) and future additions survive round-trips through older engines |
| Solve log optional | An exported `.jigg` can carry an attempt's provenance. Optional so minimal engines stay conformant. |
| Solve log subordinate to State | Progress computed from State only — log is history, not state |
| Spec types are persisted shapes only | Runtime enrichments (single-piece groups, bench layout, camera) belong to engines — typing them in the spec couples the format to one implementation |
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
| No clusters at attempt creation | Guarantees fully disconnected starting graph |
| `clusterId` authoritative | Deriving from spatial graph introduces edge cases and cross-device divergence |
| Runtime cluster-of-1 vs persisted absence | Uniform runtime interface (all table operations take clusterId) without diluting persisted semantics — presence in the file encodes connectedness, not group membership; single-member IDs are projection-stripped at the save boundary |
| `clusterCount` defined over persisted state | placed region counts as one unit — keeps assemblyProgress monotonic and 1.0 at completion under the boundary rule and P1 |
| Cluster merge tie-breaker on equal size | Lower origin index survives — fully deterministic with no coordination |
| Cluster merge origin fixed in the coordinate space | Absorbed pieces recompute — deterministic across devices |
| Rotation compatibility required for cluster merge | Prevents half-rotated cluster bugs — snap conditions must be satisfied |
| `RotationConfig` removed entirely | Cardinal rotation is not configurable — a type with only one valid value is not configuration |
| Cardinal rotation only | Free rotation undermines crisp `placed` semantics and deterministic snapping |
| Rotation normalization: wrap then snap | Handles all real number inputs including negatives. Deterministic across engines. |
| Engines MUST write only normalized `rot` | Prevents lazy-write implementations. Normalization on load is legacy safety net only. |
| Random cardinal rotation at attempt creation | Physical scattered appearance. Engine concern — not defined by the cut. |
| No rotation interaction on bench | Bench is a staging area. Rotation becomes active on extraction. |
| `rot` persists for bench pieces | Rotation is attempt state even before extraction |
| `pos` absent iff `STAGE_BENCH` | Bench layout is ephemeral and engine-owned |
| `z` optional, absent on bench | Stacking is authoritative like clusterId — reshuffle-free restore — but optional so minimal engines stay conformant. Bench excluded by the same rule as pos. |
| Camera/viewport state excluded from format | Device-scoped, not attempt-scoped — opening an attempt on another device must not restore a nonsensical camera. Engine-local, keyed by JiggAttempt.uri. |
| Single global coordinate space | No transforms on stage transition. Clusters trivial. No drift. |
| `pos` stability scoped to non-bench transitions | Bench → table creates pos for the first time — no-transform rule applies between non-bench stages only |
| sRGB + Euclidean distance | Deterministic palette mapping across clients |
| `palette` override on State | Attempt preference — the board's palette is the baseline; State is the only override point |
| Geometry is shared boundaries (`seams`), not piece outlines (1.1) | What the cutter produces natively; each interior boundary stored once, so two pieces can never disagree about their shared edge. Rebuilding an outline is a small mechanical step (§6). Replaced `PieceDefinition`/`PieceTemplate`/`edges`. |
| No `direction`, `hasTab` or `edges` stored | Each is derivable from cells and points. A stored copy inside the hashed geometry could disagree with the points, and the points would have to win. |
| Integer fixed-point per-piece units, `unitsPerPiece` = 10000 | Exact, hashable, resolution-independent; ≈0.03 px at typical piece sizes. Changing it changes every hash. |
| Grid-only geometry in 1.1 | Matches the only producer. Authored layouts need a new geometry kind, not a partial generalization of this one. |
| Seam validity is a producer obligation | Generators MUST emit complete, corner-matched, integer seams; consumer validation is optional defense, not the enforcement point |
| No rotation in cut geometry | A piece's canonical position (its cell) is definitionally unrotated. Rotation is a runtime property (`PieceState.rot`) — it has no place in cut geometry. |
| Filename is UX only | Consumers always key on internal URIs |
| §11 checklist is informative | Each rule normative in exactly one section — duplicated normative text diverges under maintenance |
| ~~`.jigg` is the only user format~~ | **Superseded:** `.jigg` is now the only format of any kind; `.jiggsaw`/`.jiggstate` are retired. |
| ~~`glue.json` uncompressed in .jiggstate~~ | **Superseded:** `glue.json` is retired. An attempt's `boardUri` is the identity check and needs no fast path. |
| ~~`JiggGlue` named after puzzle glue~~ | **Superseded:** replaced by `JiggAttempt`. |
| ~~No header on .jiggstate~~ | **Superseded:** there is one archive and one header. |
| ~~`JiggManifest` not `JiggSawManifest`~~ | **Superseded:** the manifest is now the archive's registry; puzzle-level metadata moved to `JiggArtwork`. |
| ~~`meanColor` immutable on `PieceMeta`~~ | **Superseded:** per-piece color depends on the artwork too; now `JiggBoard.representativeColor[]`, a non-authoritative hint. |
| ~~`palette` on `JiggDissection`~~ | **Superseded:** the k-means palette depends on artwork pixels; now `JiggBoard.palette`. |
| ~~`palette` on `JiggAssembly` only~~ | **Superseded:** the State override remains, over `JiggBoard.palette` as baseline. |
| ~~`image` on `JiggDissection`~~ | **Superseded:** source pixel dimensions are provenance, now in `JiggCut.recipe`. |
| ~~`puzzleUri` on `JiggDissection`~~ | **Superseded:** a reusable cut has no owning puzzle or board. |
| ~~Integrity severity tiers~~ | **Superseded:** replaced by explicit payload-hash scope (§8) and `snapshotAt` ordering (§5). |
| ~~Runtime dissection is sovereign~~ | **Superseded:** an attempt binds to a board, and boards are immutable; there is no separate runtime copy of the cut. |
| ~~`assemblyHash` over exact bytes / on header~~ | **Superseded:** the header carries no player data. |
| ~~`completed` derived not stored~~ | **Superseded:** attempt `status` is stored. |
| ~~Single JiggState per .jigg~~ | **Superseded:** any number of attempts; restart creates a new one. |
| ~~`JiggGlue` mismatch is fatal~~ | **Superseded:** an attempt's State is never applied to a board other than its `boardUri` (§7). |
| ~~Global coordinate space engine-defined~~ | **Superseded:** State positions are in board units (§7). |

---

## 13. Deferred

- **Signing** — v2 marketplace. The product rollup hash (§8) is named, not
  built; its construction is decided with signing.
- **A licence on `JiggCut`** — until a real case exists where a cut's terms
  differ from the artist's.
- **Puzzle/catalog identity in the file** — stays server-side permanently.
  There is no file-level puzzle type.
- **Export/import itself** — not in v1.
- **Additional `JiggHeader` fields, and the full library-presentation
  contract** beyond §5's three fields — revisit once there is a library UI
  to design for.
- **Uploading or registering player-layer documents (generated cuts and
  boards) with the backend.** Minting a token the same way the backend does
  is not the same as the backend knowing about it.
- **IANA registration of `application/vnd.jigg+zip`** — once the format
  actually ships.
- **Published JSON Schema files**, one per document type, generated from
  `types.ts` once the types implementing this revision are stable.
- **`JiggBoard.fit` representation** — scale, offset and crop.
- **Reopening a terminal attempt** — needs a format and product decision.
- **A player-facing "always generate fresh" preference** — possible later
  scope; the default is reuse (§6).
- **Tags** — controlled vocabulary tag registry. TagId type and TAG_REGISTRY
  planned in future tags.ts.
- **Attribution Registry** — maps JiggUri to full entity records.
- **Multiplayer / conflict resolution** — `JiggAttempt.uri` enables sync.
  Merge precedence deferred pending multiplayer requirements.
- **Deterministic clusterId** — hash(sorted(pieceIds)) for deterministic merge.
  Deferred pending multiplayer requirements.
- **Free rotation** — not part of the model. Revisit only if creative or
  aesthetic modes are introduced post-launch.
- **Deterministic scatter** — initial rotation and bench-extraction scatter
  seeded from board identity, per attempt. Random is fine for v1.
- **Formal invariants** — machine-checkable rules. Future validation layer.
- **Solve-log event schema** — owned by the solve-log specification.
  This format mandates only the container rules for the solve log (§7).
- **Type-surface drift check** — CI verification that types.ts exports match
  this document (api-extractor or ts-morph surface report).
