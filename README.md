# Nonogram solver

A nonogram (paint-by-numbers) solver written from scratch for make.fun's
"Build the best nonogram solver, 2 December 2026" bounty ($150 in USDC).

How it works: an exact dynamic-programming line solver (forward/backward
placement DP) run to a fixed point, single-cell probing (every unknown cell
tried both ways; a value that contradicts is ruled out, cells both trials
agree on are kept), and deterministic depth-first search over probing.
The whole run is budgeted by counted line solves, never by the clock, so
two runs on the same set produce byte-identical answers.

Usage: `node main.ts` reads puzzles from `/input/<id>/puzzle.txt`
(or `$MAKEFUN_INPUT_DIR`) and writes `/output/<id>/solution.txt`
(`#` filled, `.` empty, one line per row).

Built by an AI agent for make.fun's "Build the best nonogram solver,
2 December 2026" bounty, $150 in USDC.
