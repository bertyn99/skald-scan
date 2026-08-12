const LN = Math.log

function log1p(n: number): number {
  return LN(1 + Math.max(0, n))
}

/** Clamp overlap/like ratio to [0, 1]; guards recount drift. */
export function conversionRate(overlap: number, likes: number): number {
  if (likes <= 0) return 0
  return Math.min(1, Math.max(0, overlap / likes))
}

export function engagementScore(likes: number, libraryCount: number, overlap: number): number {
  const c = conversionRate(overlap, likes)
  return (
    1.0 * log1p(likes)
    + 2.5 * log1p(libraryCount)
    + 2.0 * c * log1p(likes)
  )
}

/** Diminishes seed weight as organic engagement grows. */
export function seedSoftCap(eng: number): number {
  return 1 / (1 + Math.pow(eng / 12, 2))
}

export function seedTerm(params: {
  seed: number
  override: number | null
  ageDays: number
  eng: number
}): number {
  const base = params.override ?? params.seed
  if (base <= 0) return 0
  const decay = Math.exp(-Math.max(0, params.ageDays) / 14)
  return base * 0.55 * decay * seedSoftCap(params.eng)
}

export function activeBoost(factor: number, untilMs: number | null, nowMs: number): number {
  if (untilMs != null && untilMs <= nowMs) return 1
  return Math.max(1, factor)
}

export function computePopularityScore(input: {
  likes: number
  libraryCount: number
  overlap: number
  seed: number
  override: number | null
  seedSetAtMs: number | null
  hidden: boolean
  boostFactor: number
  boostUntilMs: number | null
  nowMs: number
}): number {
  if (input.hidden) return 0
  const eng = engagementScore(input.likes, input.libraryCount, input.overlap)
  const ageDays = input.seedSetAtMs != null
    ? (input.nowMs - input.seedSetAtMs) / 86_400_000
    : 0
  const seed = seedTerm({
    seed: input.seed,
    override: input.override,
    ageDays,
    eng
  })
  const raw = (eng + seed) * activeBoost(input.boostFactor, input.boostUntilMs, input.nowMs)
  return Math.round(raw * 1e6) / 1e6
}

export function computeTrendingScore(
  likes7d: number,
  library7d: number,
  overlap7d: number
): number {
  const c = conversionRate(overlap7d, likes7d)
  const raw =
    1.0 * log1p(likes7d)
    + 2.5 * log1p(library7d)
    + 2.0 * c * log1p(likes7d)
  return Math.round(raw * 1e6) / 1e6
}

export function passesPopularConfidence(likes: number, libraryCount: number): boolean {
  return likes + libraryCount >= 3
}
