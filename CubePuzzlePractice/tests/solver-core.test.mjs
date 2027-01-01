import test from 'node:test';
import assert from 'node:assert/strict';

import { CubeCore, clone, applyMoveToFaces, invertMove } from '../js/cube-core.js';
import { analyzeStage, optimizeMoves, solveBeginnerByStages } from '../js/solver-core.js';

function cloneState(state) {
  return { faces: clone(state.faces), history: [...(state.history || [])], moveCount: state.moveCount || 0 };
}

function applySeqState(state, seq) {
  for (const m of seq) {
    applyMoveToFaces(state.faces, m);
    state.history.push(m);
    state.moveCount = (state.moveCount || 0) + 1;
  }
  return state;
}

function scrambledState(moves) {
  const s = CubeCore.create();
  CubeCore.applyAlg(s, moves, 'test');
  return s;
}

test('analyzeStage: solved cube', () => {
  const s = CubeCore.create();
  const st = analyzeStage(s);
  assert.equal(st.id, 'done');
  assert.equal(st.progress, '8/8');
});

test('optimizeMoves: cancels and merges', () => {
  assert.deepEqual(optimizeMoves(["R", "R", "R"]), ["R'"]);
  assert.deepEqual(optimizeMoves(["R", "R'"]), []);
  assert.deepEqual(optimizeMoves(["R2", "R2"]), []);
  assert.deepEqual(optimizeMoves(["U", "D", "U"]), ["U2", "D"]);
});

test('inverse scramble restores solved state', () => {
  const s = CubeCore.create();
  const seq = ["R","U","F'","L2","B","D'","R2","U'","F","L","B2","D"];
  CubeCore.applyAlg(s, seq, 'scramble');
  assert.equal(CubeCore.isSolved(s), false);
  const inv = [...seq].reverse().map(invertMove);
  CubeCore.applyAlg(s, inv, 'undo');
  assert.equal(CubeCore.isSolved(s), true);
});

test('solveBeginnerByStages solves a scrambled cube', () => {
  const s = scrambledState(["R","U","F","D","L","B","R2","U'","F'","D2","L'","B2","R","U2"]);
  const res = solveBeginnerByStages(cloneState(s));
  assert.equal(res.ok, true);
  assert.ok(Array.isArray(res.moves));
  assert.ok(res.moves.length > 0);
  const t = cloneState(s);
  applySeqState(t, res.moves);
  assert.equal(CubeCore.isSolved(t), true);
});

test('solveBeginnerByStages returns empty for solved cube', () => {
  const s = CubeCore.create();
  const res = solveBeginnerByStages(cloneState(s));
  assert.equal(res.ok, true);
  assert.deepEqual(res.moves, []);
});

test('analyzeStage detects non-solved as early stage', () => {
  const s = scrambledState(["R","U","F","D"]);
  const st = analyzeStage(s);
  assert.notEqual(st.id, 'done');
  assert.match(st.progress, /^[0-8]\/8$/);
});
