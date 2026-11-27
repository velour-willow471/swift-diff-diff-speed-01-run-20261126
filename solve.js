// swift-diff — a fast, dependency-free drop-in for makefun-diff 1.0.0.
//
// Written from scratch in this session for diff-speed-01-run-20261126.
// It returns exactly makefun-diff 1.0.0's patch for every input: the same
// line splitting (cut after every "\n", a last line without one is a line
// too), the same common prefix then common suffix trim, the same Myers
// greedy search with make.fun's deletion-on-tie rule, and the same hunk
// layout (3 kept lines of context, change runs at most 6 kept lines apart
// share a hunk, no-newline lines written with a trailing newline plus a
// "%" line, identical texts give the first line alone).
//
// Where the speed comes from, against the reference:
//  - every line is interned to a small integer once per case, so each
//    line comparison inside the search is a single integer compare
//    instead of a string compare;
//  - the search keeps its furthest-reaching points in Int32Arrays and
//    allocates no object per step: the classic Myers table, one row per
//    edit distance, then a backtrack over the stored rows instead of
//    carrying a linked list of path components through the search;
//  - the patch is built from the interned ids and the original line
//    strings, without re-splitting or re-copying either text.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Run kinds, as small integers. */
const KEEP = 0;
const DEL = 1;
const INS = 2;

/**
 * One text, split into lines. `parts[i]` is line i without its "\n",
 * `nl[i]` is 1 when the line ends in "\n" and 0 when it is the text's
 * last line with no newline, and `ids[i]` is the line's interned id:
 * the id of its content, doubled, plus its newline flag, so two lines
 * share an id exactly when they are the same code units, newline or
 * its absence included. `intern` is shared by both texts of one case.
 */
function tokenize(text, intern) {
  const raw = text.split('\n');
  const last = raw.length - 1;
  let count = last;
  if (raw[last] !== '') count += 1;
  const parts = new Array(count);
  const nl = new Uint8Array(count);
  const ids = new Int32Array(count);
  let i = 0;
  for (let p = 0; p < last; p++) {
    const line = raw[p];
    parts[i] = line;
    nl[i] = 1;
    let id = intern.get(line);
    if (id === undefined) {
      id = intern.size;
      intern.set(line, id);
    }
    ids[i] = id * 2 + 1;
    i++;
  }
  if (raw[last] !== '') {
    const line = raw[last];
    parts[i] = line;
    nl[i] = 0;
    let id = intern.get(line);
    if (id === undefined) {
      id = intern.size;
      intern.set(line, id);
    }
    ids[i] = id * 2;
  }
  return { parts, nl, ids };
}

/**
 * The edit script of old ids into new ids, as runs [{ kind, count }] in
 * order, by the rule in the header: Myers's greedy search, which on each
 * diagonal keeps the path reaching furthest into the old text and, when
 * a deletion and an insertion reach the same point, the deletion's,
 * never moves past either text's end, and follows every run of equal
 * lines as far as it goes; the first path to reach both ends is the
 * script. `a` and `b` are the middle slices, after the common prefix
 * and suffix have been trimmed, so their first lines differ (unless a
 * slice is empty).
 *
 * The search stores one Int32Array row per edit distance d: row d holds,
 * for each diagonal k from -d to d in steps of 2, the count of old lines
 * consumed by the furthest d-edit path on that diagonal, after its
 * run of equal lines, or -1 where no such path exists. The backtrack
 * replays the same choice at each step, so it recovers exactly the
 * script the forward search found.
 */
function editRuns(a, b) {
  const N = a.length;
  const M = b.length;
  const rows = [];
  // d = 0: the run of equal lines from the start of both slices.
  let cur = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[x] === b[y]) {
    x++;
    y++;
  }
  cur[0] = x;
  rows.push(cur);
  if (x >= N && y >= M) return [];
  let D = -1;
  let kFinal = 0;
  outer: for (let d = 1; d <= N + M; d++) {
    const prev = rows[d - 1];
    cur = new Int32Array(2 * d + 1);
    rows.push(cur);
    // up is prev[j - 2] for the current j: it is the down of the previous
    // step (whose j was two less), so it is carried instead of reloaded.
    let up = -1;
    for (let j = 0; j <= 2 * d; j += 2) {
      const k = j - d;
      const down = j <= 2 * d - 2 ? prev[j] : -1;
      // A deletion is possible when the (d-1)-path on k-1 still has an
      // old line to delete; an insertion when the (d-1)-path on k+1
      // still has a new line to insert.
      const canRemove = up !== -1 && up < N;
      const canAdd = down !== -1 && down - k - 1 < M;
      let X;
      if (canRemove) {
        // The deletion reaches old line up + 1, the insertion old line
        // down: take whichever lies further into the old text, and the
        // deletion when both reach one point.
        X = !canAdd || up + 1 >= down ? up + 1 : down;
      } else if (canAdd) {
        X = down;
      } else {
        cur[j] = -1;
        up = down;
        continue;
      }
      // The run of equal lines: Y = X - k throughout, so the run ends
      // where X reaches N or X - k reaches M.
      const xLim = N < M + k ? N : M + k;
      while (X < xLim && a[X] === b[X - k]) X++;
      cur[j] = X;
      if (X >= N && X - k >= M) {
        D = d;
        kFinal = k;
        break outer;
      }
      up = down;
    }
  }
  if (D === -1) throw new Error('swift-diff: the search ended without reaching both ends');
  // Backtrack from (D, kFinal): at each step replay the choice the
  // forward search made, then the run of equal lines that followed it.
  const rev = [];
  let d = D;
  let k = kFinal;
  while (d > 0) {
    const prev = rows[d - 1];
    const j = k + d;
    const up = j >= 2 ? prev[j - 2] : -1;
    const down = j <= 2 * d - 2 ? prev[j] : -1;
    const canRemove = up !== -1 && up < N;
    const canAdd = down !== -1 && down - k - 1 < M;
    const del = canRemove && (!canAdd || up + 1 >= down);
    const xPre = del ? up + 1 : down;
    const snake = rows[d][j] - xPre;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind: del ? DEL : INS, count: 1 });
    k += del ? -1 : 1;
    d--;
  }
  if (rows[0][0] > 0) rev.push({ kind: KEEP, count: rows[0][0] });
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, text, i) {
  return text.nl[i] === 1 ? `${op}${text.parts[i]}\n` : `${op}${text.parts[i]}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('swift-diff: the input is { old, new }, two strings');
  }
  const intern = new Map();
  const A = tokenize(input.old, intern);
  const B = tokenize(input.new, intern);
  const a = A.ids;
  const b = B.ids;
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  for (const r of editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix))) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', A, at));
      for (let i = 0; i < c.dels; i++) out.push(written('-', A, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written('+', B, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', A, at));
  }
  return out.join('');
}
