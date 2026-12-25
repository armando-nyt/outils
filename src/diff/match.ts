export type Match = readonly [beforeIndex: number, afterIndex: number];

/**
 * Finds the items two sequences share, in order, as pairs of indexes.
 *
 * Uses Myers' algorithm in linear space, so the result is as long as possible.
 * `effort` bounds the search: past that many edits in one stretch it takes the
 * best path found so far. The pairs are then still correct, but may be fewer.
 */
export function matchSequences(
  before: readonly string[],
  after: readonly string[],
  effort = 1000,
): Match[] {
  const ids = new Map<string, number>();
  const idsOf = (items: readonly string[]) =>
    items.map((item) => {
      const id = ids.get(item) ?? ids.size;
      ids.set(item, id);
      return id;
    });
  const beforeIds = idsOf(before);
  const afterIds = idsOf(after);

  // An item missing from the other side can never match, so leave it out of the search.
  const keepShared = (own: readonly number[], other: readonly number[]) => {
    const others = new Set(other);
    return own.flatMap((id, index) => (others.has(id) ? [index] : []));
  };
  const beforeKept = keepShared(beforeIds, afterIds);
  const afterKept = keepShared(afterIds, beforeIds);

  const a = Int32Array.from(beforeKept, (index) => beforeIds[index] as number);
  const b = Int32Array.from(afterKept, (index) => afterIds[index] as number);
  return search(a, b, effort).map(([i, j]) => [beforeKept[i] as number, afterKept[j] as number]);
}

type Range = { aStart: number; aEnd: number; bStart: number; bEnd: number };

function search(a: Int32Array, b: Int32Array, effort: number): Match[] {
  const matches: Match[] = [];
  const pending: Range[] = [{ aStart: 0, aEnd: a.length, bStart: 0, bEnd: b.length }];

  for (let range = pending.pop(); range; range = pending.pop()) {
    let { aStart, aEnd, bStart, bEnd } = range;
    while (aStart < aEnd && bStart < bEnd && a[aStart] === b[bStart]) {
      matches.push([aStart++, bStart++]);
    }
    while (aStart < aEnd && bStart < bEnd && a[aEnd - 1] === b[bEnd - 1]) {
      matches.push([--aEnd, --bEnd]);
    }
    if (aStart === aEnd || bStart === bEnd) continue;

    const middle = findMiddle(a, b, { aStart, aEnd, bStart, bEnd }, effort);
    pending.push(
      { aStart, aEnd: middle.a, bStart, bEnd: middle.b },
      { aStart: middle.a, aEnd, bStart: middle.b, bEnd },
    );
  }
  return matches.sort((left, right) => left[0] - right[0]);
}

/**
 * Finds a point that a shortest path between the range's corners passes through,
 * by searching from both corners until the two searches meet.
 */
function findMiddle(
  a: Int32Array,
  b: Int32Array,
  { aStart, aEnd, bStart, bEnd }: Range,
  effort: number,
): { a: number; b: number } {
  const n = aEnd - aStart;
  const m = bEnd - bStart;
  const delta = n - m;
  const isOdd = delta % 2 !== 0;
  const limit = Math.min(Math.ceil((n + m) / 2), effort);
  // How far along `a` each diagonal has reached, from each corner.
  const offset = limit + 1;
  const forward = new Int32Array(2 * limit + 3);
  const backward = new Int32Array(2 * limit + 3);
  const reached = (from: Int32Array, k: number) =>
    k < -offset || k > offset ? 0 : (from[offset + k] as number);

  for (let edits = 0; edits <= limit; edits++) {
    // Diagonals outside these bounds have left the range.
    const lowest = -edits + 2 * Math.max(0, edits - m);
    const highest = edits - 2 * Math.max(0, edits - n);

    for (let k = lowest; k <= highest; k += 2) {
      let x = step(forward, offset, k, edits);
      while (x < n && x - k < m && a[aStart + x] === b[bStart + x - k]) x++;
      forward[offset + k] = x;
      const across = delta - k;
      if (isOdd && Math.abs(across) < edits && x + reached(backward, across) >= n) {
        return { a: aStart + x, b: bStart + x - k };
      }
    }

    for (let k = lowest; k <= highest; k += 2) {
      let x = step(backward, offset, k, edits);
      while (x < n && x - k < m && a[aEnd - 1 - x] === b[bEnd - 1 - x + k]) x++;
      backward[offset + k] = x;
      const across = delta - k;
      if (!isOdd && Math.abs(across) <= edits && x + reached(forward, across) >= n) {
        return { a: aEnd - x, b: bEnd - x + k };
      }
    }
  }

  // Out of effort: go on from the point that got furthest. Failing that, treat it all as changed.
  let best = { a: aEnd, b: bStart };
  let furthest = 0;
  const lowest = -limit + 2 * Math.max(0, limit - m);
  const highest = limit - 2 * Math.max(0, limit - n);
  for (let k = lowest; k <= highest; k += 2) {
    const x = reached(forward, k);
    const y = x - k;
    // A path can step just past the edge, which is no place to split.
    if (x > n || y < 0 || y > m || x + y <= furthest) continue;
    furthest = x + y;
    best = { a: aStart + x, b: bStart + y };
  }
  return best;
}

/** One edit from a neighbouring diagonal onto diagonal `k`, choosing whichever got further. */
function step(from: Int32Array, offset: number, k: number, edits: number): number {
  const left = from[offset + k - 1] as number;
  const right = from[offset + k + 1] as number;
  return k === -edits || (k !== edits && left < right) ? right : left + 1;
}
