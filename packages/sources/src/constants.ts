// Local status enum for the standalone @skald-scan/sources package.
//
// We intentionally do NOT import from @skald-scan/shared so this package can be
// consumed by other consumers (or tested) without dragging in the workspace
// schema. Keep the string values in sync with shared/src/constants.ts — they
// are the canonical DB values.
export enum MangaStatus {
  Ongoing = 'ongoing',
  Completed = 'completed',
  Hiatus = 'hiatus',
  Cancelled = 'cancelled',
}
