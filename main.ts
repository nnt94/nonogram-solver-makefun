// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Written from scratch for this bounty: exact DP line solving to a fixed
// point, single-cell probing, and deterministic depth-first search over
// line solving. No network, no clock, no environment input: the whole run
// is budgeted by counted line solves, so two runs on the same set agree
// byte for byte. Node 22, erasable TypeScript only, no dependencies.
//
// Input:  /input/<id>/puzzle.txt  (or $MAKEFUN_INPUT_DIR)
// Output: /output/<id>/solution.txt, '#' filled, '.' empty, one line a row.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

type Puzzle = { width: number; height: number; rows: number[][]; cols: number[][] };

// ---- parsing -------------------------------------------------------------
function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const parts = lines[0]!.trim().split(/\s+/);
  const width = Number(parts[0]);
  const height = Number(parts[1]);
  const clue = (l: string): number[] => {
    const t = l.trim();
    return t === '0' || t === '' ? [] : t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y] ?? '0'));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x] ?? '0'));
  return { width, height, rows, cols };
}

// ---- one line, solved exactly -------------------------------------------
// line: cells (UNKNOWN/FILLED/EMPTY), clue: block lengths.
// out[c] gets FILLED/EMPTY when every placement consistent with `line`
// agrees on c, UNKNOWN when placements disagree. Returns false when no
// placement fits. Forward/backward DP over block placements.
// Reused scratch for solveLine (single-threaded, never re-entered):
// sized for lines up to 128 cells and 64 blocks.
const SCR = {
  emptyBefore: new Int32Array(129),
  filledBefore: new Int32Array(129),
  fwd: new Uint8Array(65 * 129),
  bwd: new Uint8Array(65 * 130),
  canEmpty: new Uint8Array(128),
  fillMark: new Int32Array(129),
};

function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  const emptyBefore = SCR.emptyBefore;
  const filledBefore = SCR.filledBefore;
  const fwd = SCR.fwd;
  const bwd = SCR.bwd;
  const canEmpty = SCR.canEmpty;
  const fillMark = SCR.fillMark;
  fwd.fill(0, 0, (k + 1) * (L + 1));
  bwd.fill(0, 0, (k + 1) * (L + 2));
  canEmpty.fill(0, 0, L);
  fillMark.fill(0, 0, L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b] - filledBefore[a] === 0;

  // fwd[j*(L+1)+i]: first j blocks fit inside the first i cells.
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // bwd[j*(L+2)+i]: blocks j..k-1 fit inside cells [i, L).
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }

  // A cell can be empty when some split of the blocks leaves it out.
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
    }
  }
  // A cell can be filled when some block placement covers it.
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ---- whole-grid line solving --------------------------------------------
type Budget = { limit: number; work: number; exceeded: boolean };
type Status = 'solved' | 'stuck' | 'contradiction';

function verify(puzzle: Puzzle, grid: Int8Array): boolean {
  const { width: W, height: H } = puzzle;
  const lineClue = (cells: number[]): number[] => {
    const out: number[] = [];
    let r = 0;
    for (const c of cells) {
      if (c === FILLED) r++;
      else if (r > 0) { out.push(r); r = 0; }
    }
    if (r > 0) out.push(r);
    return out;
  };
  const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    const cells: number[] = [];
    for (let x = 0; x < W; x++) cells.push(grid[y * W + x]!);
    if (!same(lineClue(cells), puzzle.rows[y]!)) return false;
  }
  for (let x = 0; x < W; x++) {
    const cells: number[] = [];
    for (let y = 0; y < H; y++) cells.push(grid[y * W + x]!);
    if (!same(lineClue(cells), puzzle.cols[x]!)) return false;
  }
  return true;
}

function lineSolve(puzzle: Puzzle, grid: Int8Array, budget: Budget, dirtyRows?: Uint8Array, dirtyCols?: Uint8Array): Status {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) { rowBuf[x] = grid[y * W + x]!; if (rowBuf[x] === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (++budget.work > budget.limit) { budget.exceeded = true; return 'stuck'; }
      if (!solveLine(rowBuf, rows[y]!, rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) { grid[y * W + x] = rowOut[x]!; colDirty[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) { colBuf[y] = grid[y * W + x]!; if (colBuf[y] === UNKNOWN) unknown++; }
      if (unknown === 0) continue;
      if (++budget.work > budget.limit) { budget.exceeded = true; return 'stuck'; }
      if (!solveLine(colBuf, cols[x]!, colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) { grid[y * W + x] = colOut[y]!; rowDirty[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

// One trial: set one cell, line-solve the copy (only its row/col dirty).
function trial(puzzle: Puzzle, grid: Int8Array, cell: number, value: number, budget: Budget): { grid: Int8Array; status: Status } {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[((cell / W) | 0)] = 1;
  dc[cell % W] = 1;
  const status = lineSolve(puzzle, g, budget, dr, dc);
  return { grid: g, status };
}

// ---- probing ------------------------------------------------------------
// Try every unknown cell both ways, in grid order, repeating passes until
// a full pass moves nothing. A value that contradicts is ruled out; cells
// both trials agree on are kept. All work is counted against the budget.
function probe(puzzle: Puzzle, grid: Int8Array, budget: Budget): Status {
  let status = lineSolve(puzzle, grid, budget);
  if (status !== 'stuck' || budget.exceeded) return status;
  for (let moved = true; moved && !budget.exceeded;) {
    moved = false;
    for (let cell = 0; cell < grid.length && !budget.exceeded; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puzzle, grid, cell, FILLED, budget);
      if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
      if (budget.exceeded) return 'stuck';
      const b = trial(puzzle, grid, cell, EMPTY, budget);
      if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return 'solved'; }
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'contradiction') { grid.set(b.grid); moved = true; }
      else if (b.status === 'contradiction') { grid.set(a.grid); moved = true; }
      else {
        let changed = false;
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) { grid[i] = a.grid[i]!; changed = true; }
        }
        if (changed) {
          moved = true;
          status = lineSolve(puzzle, grid, budget);
          if (status !== 'stuck') return status;
        }
      }
    }
  }
  return 'stuck';
}

// ---- depth-first search --------------------------------------------------
function branchCell(puzzle: Puzzle, grid: Int8Array): number {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
    if (n > 0 && n < bestCount) { bestCount = n; best = first; }
  }
  return best;
}

function solvePuzzle(puzzle: Puzzle, budget: Budget): Int8Array {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  // Root: full probing, then search; probing only at shallow depth.
  const visit = (g: Int8Array, depth: number): Int8Array | null => {
    if (budget.exceeded) return null;
    const status = probe(puzzle, g, budget);
    if (budget.exceeded) return null;
    if (status === 'contradiction') return null;
    if (status === 'solved') return g;
    const cell = branchCell(puzzle, g);
    if (cell < 0) return null;
    for (const v of [FILLED, EMPTY]) {
      const next = g.slice();
      next[cell] = v;
      const found = visit(next, depth + 1);
      if (found) return found;
      if (budget.exceeded) return null;
    }
    return null;
  };
  const found = visit(grid, 0);
  return found ?? grid;
}

// Work budget per puzzle, by size: deterministic, no clock.
function budgetFor(puzzle: Puzzle): number {
  const cells = puzzle.width * puzzle.height;
  if (cells <= 900) return 20000;
  if (cells <= 2500) return 120000;
  return 100000;
}

// ---- driver --------------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const budget: Budget = { limit: budgetFor(puzzle), work: 0, exceeded: false };
  const solved = solvePuzzle(puzzle, budget);
  const out: string[] = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += solved[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), out.join('\n') + '\n');
}
