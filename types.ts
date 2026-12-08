// =============================================================================
// JIGG SPEC — types.ts
//
// These types define the PERSISTED shape of jigg data. Runtime enrichments
// (single-piece groups, bench layout, camera state) are engine-internal and
// deliberately have no types here — see "Runtime / persistence boundary" in
// the spec (§7).
// =============================================================================

export type HexCode     = string;

/**
 * `{major}.{minor}`, stamped per document (§10). Major carries the
 * compatibility contract — engines compare majors only. Minor increments on
 * additive change and is informational, except under §10's pre-production
 * exception.
 */
export type SpecVersion = `${number}.${number}`;

type CoreUriType =
  | "artist"
  | "org"
  | "puzzle"
  | "artwork"
  | "cut"
  | "board"
  | "attempt";
type ExtensionUriType = `${string}.${string}`;
export type JiggUri = `jigg:${CoreUriType | ExtensionUriType}:${string}`;

export interface Point {
  x: number;
  y: number;
}

export const STAGE_TABLE = "table" as const;
export const STAGE_BENCH = "bench" as const;
export type UserStageId = string;
export type StageId =
  | typeof STAGE_TABLE
  | typeof STAGE_BENCH
  | UserStageId;

export type KnownAttributionRole =
  | "artist"
  | "illustrator"
  | "photographer"
  | "publisher"
  | "brand";

export type AttributionRole = KnownAttributionRole | (string & {});

export interface Attribution {
  role: AttributionRole;
  name: string;
  uri?: JiggUri;
}

export type ManifestEntryLayer = "product" | "player";
export type KnownManifestEntryType =
  | "header"
  | "artwork"
  | "cut"
  | "board"
  | "attempt";
// Open like AttributionRole: readers must tolerate entry types they don't
// recognize (§10). Known leak: the fallback also lets the second branch's
// `type` be the literal "header"; it still catches the real mistake (a
// non-header entry missing its uri), which a flat optional-everywhere shape
// would not.
export type ManifestEntryType = KnownManifestEntryType | (string & {});

/** `specVersion` and `uri` are absent only for the `header` entry (§5). */
export type ManifestEntry =
  | { type: "header"; path: string; layer: "product" }
  | {
      type: Exclude<ManifestEntryType, "header">;
      path: string;
      layer: ManifestEntryLayer;
      specVersion: SpecVersion;
      uri: JiggUri;
    };

/** The archive's registry (§5). Current stamp: 1.1. */
export interface JiggManifest {
  specVersion: SpecVersion;
  entries: ManifestEntry[];
  artwork: JiggUri;
  /** MUST reference a product-layer board (§2). */
  defaultBoard: JiggUri;
  extensions?: Record<string, unknown>;
}

/**
 * Non-authoritative library projection (§5). No URI — it is not an entity —
 * and no `specVersion`: versioned by the bundle. MUST NOT contain player-layer
 * data.
 */
export interface JiggHeader {
  displayTitle: string;
  credit?: string;
  /** Path of the top-level thumb.webp. */
  thumbnail: string;
  extensions?: Record<string, unknown>;
}

/**
 * An immutable image and the facts about it (§5). No `aspectRatio`: it is
 * derivable from the decoded image. Current stamp: 1.0.
 */
export interface JiggArtwork {
  uri: JiggUri;
  specVersion: SpecVersion;
  title: string;
  image: { path: string; hash: string };
  thumbnail: { path: string; hash: string };
  attributions?: Attribution[];
  credit?: string;
  license?: string;
  /** ISO 8601. Orders two snapshots of the same artwork URI. */
  snapshotAt: string;
  extensions?: Record<string, unknown>;
}

/**
 * One shared boundary between two grid-adjacent cells (§6). Cell A is the
 * lower of the pair by (row, col). Which cell owns the tab, and whether the
 * boundary runs horizontally or vertically, are derived from these fields and
 * the points — never stored.
 *
 * `points`: exactly 19 integer points in board-global unitsPerPiece space —
 * P0, then six cubic Béziers as (control 1, control 2, endpoint) triples.
 * Between vertically adjacent cells the seam runs left → right; between
 * horizontally adjacent cells, top → bottom. Point roles are fixed: P0 and
 * P18 are grid corners, P3 and P15 the necks, P9 the tab tip.
 */
export interface Seam {
  colA: number;
  rowA: number;
  colB: number;
  rowB: number;
  points: Point[];
}

/**
 * Per-piece metadata. Geometry lives in `JiggCut.seams`, not here.
 * `index` MUST equal `row * cols + col` for the piece's grid cell.
 */
export interface PieceMeta {
  id: string;
  index: number;
  whimsyId?: string;
}

export interface WhimsyDefinition {
  id: string;
  name: string;
}

/**
 * Provenance only (§6): never read by a solver, never matched against.
 */
export interface CutRecipe {
  generator?: string;
  generatorVersion?: string;
  /** Free-form label. */
  preset?: string;
  /** The source image's pixel dimensions at generation time. */
  sourceImageDimensions?: { width: number; height: number };
  decoder?: string;
  decoderVersion?: string;
  seed?: number;
  /** Present when image analysis shaped the geometry. */
  sourceArtworkUri?: JiggUri;
}

/**
 * Immutable piece geometry, independent of any artwork (§6). Configuration is
 * exactly `cols`/`rows`/`cutStyle`, compared directly — no match key is
 * stored. Current stamp: 1.2.
 */
export interface JiggCut {
  uri: JiggUri;
  specVersion: SpecVersion;
  cols: number;
  rows: number;
  /** Fixed-point units per piece side, on each axis. 10000 for every current producer. */
  unitsPerPiece: number;
  seams: Seam[];
  integrity: {
    /** `sha256-<base64url>` of the JCS-serialized geometry (§6). */
    geometry: string;
  };
  pieces: PieceMeta[];
  whimsies?: Record<string, WhimsyDefinition>;
  /** Absent is treated as "grid". */
  cutStyle?: "whimsy";
  recipe?: CutRecipe;
  extensions?: Record<string, unknown>;
}

/**
 * An artwork + cut + fit composition (§5).
 *
 * No `fit` field. spec.md §5 names it but leaves its representation
 * undefined; until it is defined, a cut's board space maps onto the whole
 * image, each axis scaled independently, with no stored field. It is listed
 * in Deferred (§13) on purpose — don't add one.
 *
 * Current stamp: 1.0.
 */
export interface JiggBoard {
  uri: JiggUri;
  specVersion: SpecVersion;
  artworkUri: JiggUri;
  cutUri: JiggUri;
  /** Override; absent means use the artwork's title. */
  title?: string;
  /**
   * Non-authoritative hint. Exactly one entry per piece, in PieceMeta.index
   * order, when present.
   */
  representativeColor?: HexCode[];
  /** Non-authoritative hint: k-means centroids, in producer order. */
  palette?: HexCode[];
  extensions?: Record<string, unknown>;
}

/**
 * One effort to solve one board, with its State serialized inline (§7).
 * `boardUri` is the sole identity binding. `completed` and `abandoned` are
 * terminal. Current stamp: 1.0.
 */
export interface JiggAttempt {
  uri: JiggUri;
  specVersion: SpecVersion;
  boardUri: JiggUri;
  /** ISO 8601. */
  createdAt: string;
  status: "started" | "completed" | "abandoned";
  state: JiggAssembly;
  /** Path of attempts/{token}.moves.jsonl; absent means no log. */
  movesLog?: string;
  extensions?: Record<string, unknown>;
}

export interface StageDefinition {
  id: StageId;
  name: string;
}

export interface PieceState {
  id: string;
  stageId: StageId;
  /**
   * Position in a single global coordinate space.
   * MUST be present iff stageId !== STAGE_BENCH.
   * Absent for STAGE_BENCH — engine owns bench layout and does not persist it.
   * Bench pieces do not have a position and do not participate in the
   * coordinate space until extracted.
   * For transitions between non-bench stages, MUST NOT be transformed —
   * stage changes are logical only.
   * Exception: cluster merge operations may recompute pos of absorbed pieces
   * to maintain rigid group structure. The surviving cluster's origin piece
   * (lowest PieceMeta.index) MUST remain fixed in world space.
   */
  pos?: Point;
  /**
   * Degrees. Must be one of {0, 90, 180, 270}.
   * Always present, including bench pieces.
   * Assigned randomly at attempt creation. Carries over unchanged on extraction
   * from bench. Engines MUST write only normalized values — normalization on
   * load is a safety net for invalid or legacy data only.
   */
  rot: number;
  /**
   * Stacking order within the global coordinate space. Higher renders above.
   * MUST be absent for STAGE_BENCH pieces — bench pieces do not participate
   * in the coordinate space, stacking included (same rule as pos).
   * Optional elsewhere: absent = engine-defined order. Engines that persist
   * z SHOULD renormalize to a dense sequence on save so values do not grow
   * unboundedly. Pieces within a cluster share the cluster's stacking level;
   * relative z within a cluster is not meaningful.
   */
  z?: number;
  /**
   * PERSISTED SEMANTICS: presence encodes a fact — this piece is physically
   * connected to at least one other. Absent = unconnected. It does not
   * encode group membership.
   *
   * Generated at snap time (NanoID 8). Authoritative — never derived from
   * the spatial graph.
   *
   * Runtime / persistence boundary (§7): engines MAY model unconnected
   * table pieces as single-piece groups at runtime for a uniform operation
   * interface. Those runtime IDs MUST NOT reach this field — the save
   * boundary omits clusterId for any unplaced piece whose runtime group has
   * exactly one member. The strip is a projection: the live model is not
   * mutated. Load MAY reconstruct single-piece groups; reconstruction is
   * engine-internal.
   *
   * Invariant P1: placed === true implies clusterId is absent.
   * Engine MUST enforce immediately on transition.
   * MUST be absent for STAGE_BENCH pieces — no clustering on bench.
   * MUST be absent for all pieces at attempt creation.
   */
  clusterId?: string;
  placed: boolean;
}

export interface JiggAssembly {
  specVersion: SpecVersion;
  playTimeSeconds?: number;
  palette?: HexCode[];
  stages: StageDefinition[];
  pieces: PieceState[];
  // view/camera state is deliberately NOT part of the format.
  // It is device-scoped, not attempt-scoped — engines persist it
  // locally, keyed by JiggAttempt.uri.
}
