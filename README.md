# jigg-spec

Type definitions and file format specification for the `.jigg` file format
(`application/vnd.jigg+zip`). Not shipped in v1 — export/import is V2.

## Files

- `types.ts` — TypeScript interfaces and types for the persisted shapes.
- `spec.md` — Human-readable specification. Documents structure, rationale,
  and architectural decisions.

`types.ts` matches `spec.md`: the six document types (`JiggManifest`,
`JiggHeader`, `JiggArtwork`, `JiggCut`, `JiggBoard`, `JiggAttempt`, which
carries its State as `JiggAssembly`) and a closed `JiggUri` core type list.
Each document interface's doc comment states its current version stamp.

## Format

One flat zip archive. `.jiggsaw` and `.jiggstate` are retired.

| Entry | Holds | Layer |
|---|---|---|
| `mimetype` | `application/vnd.jigg+zip` — first, stored | — |
| `header.json` | `JiggHeader` — non-authoritative library card | product |
| `thumb.webp` | The artwork's thumbnail | product |
| `manifest.json` | `JiggManifest` — the archive's registry | — |
| `artwork/` | `JiggArtwork` + image | product |
| `cuts/{token}.json` | `JiggCut` — piece geometry | product or player |
| `boards/{token}.json` | `JiggBoard` — artwork + cut + fit | product or player |
| `attempts/{token}.json` | `JiggAttempt`, containing its State | player |

## Key Concepts

- `.jigg` is the only file format. One flat archive with a product layer
  (artwork, plus shipped cuts and boards) and a player layer (generated cuts
  and boards, plus attempts).
- Every `.jigg` can be played without a cut generator: `defaultBoard` is a
  product-layer board, and its cut is included.
- A `.jigg` is a container, never an identity. Consumers key on document
  URIs, never on filenames or file hashes. A URI in a file is a claim; the
  registry is proof.
- Artwork, cuts and boards are immutable. New ones are added, never edited.
  Only the manifest and an attempt's status and State are edited in place.
- Geometry is authoritative. A generated cut is stored, never regenerated.
- Each fact lives on the narrowest entity it depends on.
- Holy Trinity (`mimetype`, `header.json`, `thumb.webp`) is stored
  uncompressed. `mimetype` is first; the others are found by path. The
  header is a non-authoritative card written once.
- Attempt status is stored: `started` → `completed` | `abandoned`, both
  final. A completed attempt's State is frozen.
- State positions use board units (`unitsPerPiece`), never pixels.
- `STAGE_TABLE` is the main workspace. `STAGE_BENCH` is where pieces start:
  they flow out, never back in. `stageId` is always explicit.
- `placed: boolean` determines correctness, not which stage a piece is in.
- Clusters are worked out at runtime by grouping on `clusterId`. The member
  with the lowest `PieceMeta.index` is the group's origin.
- `representativeColor[]` and `palette` are non-authoritative hints on the
  board. Assigning pieces to palette colors happens at runtime.
- App-specific data goes under `extensions.<vendor>`, and nothing needed to
  play may live there.
- JiggUri types: `artist`, `org`, `puzzle`, `artwork`, `cut`, `board`,
  `attempt`. The list is closed — adding a type is a spec change.

See `spec.md` for full documentation.
