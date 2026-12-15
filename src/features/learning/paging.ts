import 'server-only';
import { databaseFailure, recordsOf, type LearnerQuery } from './shared';

type Row = Record<string, unknown>;
const PAGE_SIZE = 500;
type PagedQuery = LearnerQuery & { range(from: number, to: number): LearnerQuery };

/** Always page in a stable order. Batching must not silently drop another course at a PostgREST row limit. */
export async function pages(build: () => LearnerQuery, failure: string) {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const result = await (build() as PagedQuery).range(offset, offset + PAGE_SIZE - 1);
    databaseFailure(result.error, failure);
    const page = recordsOf(result.data);
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

export async function batched(ids: string[], build: (subset: string[]) => LearnerQuery, failure: string) {
  const rows: Row[] = [];
  // Bound encoded IN lists for both UUID pins and authored course IDs.
  for (let offset = 0; offset < ids.length; offset += 32) {
    const subset = ids.slice(offset, offset + 32);
    rows.push(...await pages(() => build(subset), failure));
  }
  return rows;
}
