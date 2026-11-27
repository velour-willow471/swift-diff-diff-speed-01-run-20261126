[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/velour-willow471/swift-diff-diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/velour-willow471/swift-diff-diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# swift-diff

A faster drop-in for makefun-diff 1.0.0, written from scratch for the
[make.fun bounty "Diff two texts faster, 27 November 2026"](https://make.fun/bounty/diff-speed-01-run-20261126).
`solve.js` exports `run(input)`, which returns exactly what makefun-diff 1.0.0 returns for
every `{old, new}` input: its patch of the two texts, as one JSON string — including its
line splitting (cut after every `\n`, a last line without one is a line too), its common
prefix then suffix trim, its Myers greedy search with deletion preferred over insertion
on ties, and its hunk layout (3 kept lines of context, change runs at most 6 kept lines
apart share a hunk, no-newline lines written with a trailing newline plus a `%` line).

## How it is fast

Lines are interned to small integers once per case, so every line comparison inside
the search is one integer compare instead of a string compare. The search keeps its
furthest-reaching points in one Int32Array row per edit distance, allocates no object
per step, and backtracks over the stored rows instead of carrying a linked list of
path components through the search. The patch is built from the interned ids and the
original line strings, without re-splitting or re-copying either text.

## Measured

On the kit's practice set (4 cases, ~30,000 lines each), this entry's `run` takes about
430 ms of CPU per full set against about 1,370 ms for the house baseline on this machine
(Node 24, shared CPU — the graded heat runs Node 22 in a 1-CPU container), roughly a
3.2× speedup. All 4 practice cases match the reference byte-for-byte, and the same holds
on 6 further full-size cases drawn by the kit's own generator and on 300 random small
cases plus 29 hand-made edge cases (empty texts, no trailing newline, CRLF, identical
texts, repeated-line runs, moved blocks, swapped lines, unicode).

## Files

- `solve.js` — the diff (dependency-free ES module)
- `main.ts` — the harness driver (Node 22, `--no-incremental-marking` as the house driver)
- `LICENSE` — MIT
