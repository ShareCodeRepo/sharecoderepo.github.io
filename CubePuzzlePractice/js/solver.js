/**
 * solver.js
 * -----------------------------------------------------------------------------
 * 상태 기반 큐브 단계 분석, 초보자 8단계 솔버, 수열 최적화, Web Worker 어댑터 모듈.
 *
 * 구성:
 * 1) `analyzeStage(state)` : 현재 큐브가 초보자 8단계 중 어디까지 완료됐는지 판정
 * 2) `optimizeMoves(moves)` : 연속/반대면 사이 같은 면 회전을 합치거나 상쇄
 * 3) `solveBeginnerByStages(state)` : 메인 스레드 초보자 8단계 탐색 솔버
 *    (주의: `vendor/beginner-worker.js`와 로직 동기화 유지 필요)
 * 4) `createSolverApi({ $ })` : 초보자/Kociemba Web Worker 우선 실행 및 메인 스레드 폴백 래퍼
 */
import {
  FACE_ORDER,
  applyMoveToFaces,
  invertMove,
  normalizeMove,
  parseAlgorithm,
  CubeCore,
} from './cube-core.js';

/** 논리 상태의 특정 면/인덱스 스티커 색상을 읽는 짧은 헬퍼 */
function f(state, face, idx) {
  return state.faces[face][idx];
}

/** 이동 수열을 상태에 적용하고 이력/이동 수를 함께 갱신한다. */
function applySeq(state, seq, source = 'solver') {
  for (const m of seq) {
    applyMoveToFaces(state.faces, m);
    state.history.push(m);
    state.moveCount = (state.moveCount || 0) + 1;
    state.lastSource = source;
  }
  return state;
}

function solved(state) {
  return CubeCore.isSolved(state);
}

function whiteCrossShapeDone(s) {
  return f(s, 'U', 1) === 'W' && f(s, 'U', 3) === 'W' && f(s, 'U', 5) === 'W' && f(s, 'U', 7) === 'W';
}

function whiteCrossDone(s) {
  if (!whiteCrossShapeDone(s)) return false;
  return f(s, 'F', 1) === 'R' && f(s, 'R', 1) === 'G' && f(s, 'B', 1) === 'O' && f(s, 'L', 1) === 'B';
}

function whiteCornersDone(s) {
  if (!whiteCrossDone(s)) return false;
  const u = f(s, 'U', 0) === 'W' && f(s, 'U', 2) === 'W' && f(s, 'U', 6) === 'W' && f(s, 'U', 8) === 'W';
  const sides =
    f(s, 'F', 0) === 'R' && f(s, 'F', 2) === 'R' &&
    f(s, 'R', 0) === 'G' && f(s, 'R', 2) === 'G' &&
    f(s, 'B', 0) === 'O' && f(s, 'B', 2) === 'O' &&
    f(s, 'L', 0) === 'B' && f(s, 'L', 2) === 'B';
  return u && sides;
}

function middleLayerDone(s) {
  if (!whiteCornersDone(s)) return false;
  return (
    f(s, 'F', 3) === 'R' && f(s, 'F', 5) === 'R' &&
    f(s, 'R', 3) === 'G' && f(s, 'R', 5) === 'G' &&
    f(s, 'B', 3) === 'O' && f(s, 'B', 5) === 'O' &&
    f(s, 'L', 3) === 'B' && f(s, 'L', 5) === 'B'
  );
}

function yellowCrossDone(s) {
  if (!middleLayerDone(s)) return false;
  return f(s, 'D', 1) === 'Y' && f(s, 'D', 3) === 'Y' && f(s, 'D', 5) === 'Y' && f(s, 'D', 7) === 'Y';
}

function yellowEdgesAligned(s) {
  if (!yellowCrossDone(s)) return false;
  return f(s, 'F', 7) === 'R' && f(s, 'R', 7) === 'G' && f(s, 'B', 7) === 'O' && f(s, 'L', 7) === 'B';
}

function yellowCornersPositioned(s) {
  if (!yellowEdgesAligned(s)) return false;
  const check = (faceA, idxA, faceB, idxB, ca, cb, cc) => {
    const set = [f(s, faceA, idxA), f(s, faceB, idxB), f(s, 'D', cc)].sort().join('');
    return set === [ca, cb, 'Y'].sort().join('');
  };
  return (
    check('F', 8, 'R', 6, 'R', 'G', 2) &&
    check('R', 8, 'B', 6, 'G', 'O', 8) &&
    check('B', 8, 'L', 6, 'O', 'B', 6) &&
    check('L', 8, 'F', 6, 'B', 'R', 0)
  );
}

function yellowCornersOriented(s) {
  if (!yellowCornersPositioned(s)) return false;
  return f(s, 'D', 0) === 'Y' && f(s, 'D', 2) === 'Y' && f(s, 'D', 6) === 'Y' && f(s, 'D', 8) === 'Y';
}

/**
 * 현재 큐브 상태를 초보자 8단계 기준으로 분석해 다음 목표 단계를 반환한다.
 * 앞 단계가 완료되지 않았으면 후속 단계 조건을 만족해도 앞 단계로 판정한다(오판 방지).
 * @returns {{ id: string, label: string, progress: string, detail: string }}
 */
export function analyzeStage(state) {
  if (solved(state)) return { id: 'done', label: '완성', progress: '8/8', detail: '큐브가 완성되었습니다.' };
  if (yellowCornersOriented(state)) return { id: 'b8', label: '8단계 마무리', progress: '8/8', detail: '노란 코너 방향/최종 정렬만 남았습니다.' };
  if (yellowCornersPositioned(state)) return { id: 'b8', label: '8단계 · 노란 코너 방향', progress: '7/8', detail: '코너 위치는 맞고 방향을 맞추면 됩니다.' };
  if (yellowEdgesAligned(state)) return { id: 'b7', label: '7단계 · 노란 코너 위치', progress: '6/8', detail: '노란 엣지 정렬 완료, 코너 위치를 맞출 차례입니다.' };
  if (yellowCrossDone(state)) return { id: 'b6', label: '6단계 · 노란 엣지 정렬', progress: '5/8', detail: '노란 십자가 완료, 옆면 엣지 정렬이 필요합니다.' };
  if (middleLayerDone(state)) return { id: 'b5', label: '5단계 · 노란 십자가', progress: '4/8', detail: '2층까지 완료, 윗면 노란 십자가를 만들 차례입니다.' };
  if (whiteCornersDone(state)) return { id: 'b4', label: '4단계 · 두 번째 층', progress: '3/8', detail: '1층 완료, 2층 엣지를 삽입할 차례입니다.' };
  if (whiteCrossDone(state)) return { id: 'b3', label: '3단계 · 흰색 코너', progress: '2/8', detail: '흰십자가 완료, 흰색 코너를 넣을 차례입니다.' };
  if (whiteCrossShapeDone(state)) return { id: 'b2', label: '2단계 · 흰색 십자가 엣지 맞추기', progress: '1/8', detail: '흰색 십자가 모양 완료, 옆면 엣지 색을 센터와 맞출 차례입니다.' };
  return { id: 'b1', label: '1단계 · 흰색 십자가 모양', progress: '0/8', detail: '흰색 십자가 모양부터 만드세요.' };
}

/**
 * 이동 수열에서 (1) 같은 면 연속 회전, (2) 서로 교환 가능한 반대면(U/D, R/L, F/B) 사이에 낀
 * 같은 면 회전을 반복적으로 합치거나 상쇄한다. (최대 20패스)
 */
export function optimizeMoves(moves) {
  const turns = (m) => (m.endsWith('2') ? 2 : m.endsWith("'") ? 3 : 1);
  const name = (face, t) => face + ['', '', '2', "'"][t];
  const opposite = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
  let out = moves.slice();
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 20) {
    changed = false;
    // 1) 같은 면 연속 회전 합치기/상쇄
    const next = [];
    for (const m of out) {
      const last = next[next.length - 1];
      if (last && last[0] === m[0]) {
        next.pop();
        const t = (turns(last) + turns(m)) % 4;
        if (t) next.push(name(m[0], t));
        changed = true;
      } else {
        next.push(m);
      }
    }
    out = next;
    // 2) 반대면(서로 교환 가능한 면) 사이에 낀 같은 면 회전 합치기/상쇄
    outer:
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const o = opposite[a[0]];
      for (let j = i + 1; j < out.length; j++) {
        const b = out[j];
        let allOpp = true;
        for (let k = i + 1; k < j; k++) {
          if (out[k][0] !== o) { allOpp = false; break; }
        }
        if (b[0] === a[0] && allOpp) {
          const t = (turns(a) + turns(b)) % 4;
          const merged = t ? [name(a[0], t)] : [];
          out = out.slice(0, i).concat(merged, out.slice(i + 1, j), out.slice(j + 1));
          changed = true;
          break outer;
        }
      }
    }
  }
  return out;
}

/**
 * 초보자 8단계 상태 기반 솔버 (URFDLB 54자 순열 테이블 기반).
 * 각 단계는 이전 단계의 완료 조각을 보존(`keep`)하면서 새 조각을 추가하거나 매크로로 탐색한다.
 * 주의: 이 함수 수정 시 `vendor/beginner-worker.js`도 함께 동기화해야 한다.
 */
export function solveBeginnerByStages(state) {
  const SOLVED = 'URFDLB'.split('').map((c) => c.repeat(9)).join('');
  const PERM = {};
  for (const b of 'URFDLB') {
    for (const x of ['', "'", '2']) {
      const faces = {};
      FACE_ORDER.forEach((k, n) => { faces[k] = [...Array(9).keys()].map((i) => n * 9 + i); });
      applyMoveToFaces(faces, b + x);
      PERM[b + x] = FACE_ORDER.flatMap((k) => faces[k]);
    }
  }
  const run = (st, seq) => {
    for (const m of seq) {
      const p = PERM[m];
      st = p.map((i) => st[i]);
    }
    return st;
  };
  // 조각별 facelet 번호 (URFDLB 순서) — 흰색(U, 위) / 노랑(D, 아래) 기준
  const CROSS_SHAPE = [[7], [5], [1], [3]];
  const CROSS = [[7, 19], [5, 10], [1, 46], [3, 37]];
  const CORNERS = [[8, 20, 9], [6, 18, 38], [0, 47, 36], [2, 45, 11]];
  const MIDDLE = [[23, 12], [21, 41], [50, 39], [48, 14]];
  const TOP_EDGES = [[32, 16], [34, 25], [30, 43], [28, 52]];
  const TOP_CORNERS = [[29, 26, 15], [27, 24, 44], [33, 42, 53], [35, 51, 17]];
  const ok = (st, piece) => piece.every((i) => st[i] === SOLVED[i]);
  const all = (st, list) => list.every((p) => ok(st, p));

  let cur = CubeCore.toFaceletString(state).split('');
  const moves = [];
  const stages = [];
  const stageNames = [
    '1단계 흰색 십자가 모양',
    '2단계 흰색 십자가 엣지 맞추기',
    '3단계 흰색 코너',
    '4단계 두 번째 층',
    '5단계 노란 십자가',
    '6단계 노란 엣지 정렬',
    '7단계 노란 코너 위치',
    '8단계 노란 코너 방향',
  ];
  const stageGoals = [
    '흰색 엣지 4개를 흰색 센터 주변(윗면)에 십자가 모양으로 맞춥니다.',
    '흰색 십자가 모양을 유지하며 옆면 엣지 색을 센터와 맞춥니다.',
    '흰색 코너 4개를 넣어 1층을 완성합니다.',
    '2층 엣지 4개를 삽입합니다.',
    '윗면에 노란 십자가를 만듭니다.',
    '노란 십자 옆면 색을 센터와 맞춥니다.',
    '노란 코너의 위치를 맞춥니다.',
    '노란 코너 방향을 맞춰 완성합니다.',
  ];
  function beginStage(i) {
    stages.push({ id: 'b' + (i + 1), name: stageNames[i], goal: stageGoals[i], moves: [], start: moves.length });
  }
  function endStage(i, okStage, note) {
    const stg = stages[i];
    stg.moves = moves.slice(stg.start);
    stg.ok = okStage;
    if (note) stg.note = note;
  }

  const commit = (seq) => { cur = run(cur, seq); moves.push(...seq); };
  function search(macros, goal, maxDepth) {
    for (let depth = 0; depth <= maxDepth; depth++) {
      const path = [];
      const dfs = (st, d, last) => {
        if (d === 0) return goal(st);
        for (const mc of macros) {
          if (mc.length === 1 && last === mc[0][0]) continue;
          path.push(mc);
          if (dfs(run(st, mc), d - 1, mc.length === 1 ? mc[0][0] : '')) return true;
          path.pop();
        }
        return false;
      };
      if (dfs(cur, depth, '')) { commit(path.flat()); return true; }
    }
    return false;
  }
  function addPieces(macros, keep, pieces, maxDepth) {
    for (;;) {
      const done = pieces.filter((p) => ok(cur, p));
      if (done.length === pieces.length) return true;
      if (!search(macros, (st) => all(st, keep) && all(st, done) && pieces.filter((p) => ok(st, p)).length > done.length, maxDepth)) return false;
    }
  }
  const Y = { F: 'R', R: 'B', B: 'L', L: 'F', U: 'U', D: 'D' };
  const rotations = (alg) => {
    const out = [alg.split(' ')];
    for (let i = 0; i < 3; i++) out.push(out[i].map((m) => Y[m[0]] + m.slice(1)));
    return out;
  };
  const Dm = [['D'], ["D'"], ['D2']];
  const all18 = Object.keys(PERM).map((m) => [m]);
  const triggers = [];
  for (const x of ['R', 'L', 'F', 'B']) {
    for (const u of ['D', "D'", 'D2']) {
      triggers.push([x, u, x + "'"], [x + "'", u, x]);
    }
  }

  const steps = [
    () => addPieces(all18, [], CROSS_SHAPE, 7),
    () => addPieces(all18, CROSS_SHAPE, CROSS, 7),
    () => addPieces(Dm.concat(triggers), CROSS, CORNERS, 4),
    () => {
      const F2 = CROSS.concat(CORNERS);
      const inserts = rotations("D L D' L' D' F' D F").concat(rotations("D' R' D R D F D' F'"));
      return addPieces(Dm.concat(inserts), F2, MIDDLE, 5);
    },
    () => {
      const F2L = CROSS.concat(CORNERS).concat(MIDDLE);
      return search(Dm.concat(rotations("F' R' D' R D F")), (st) => all(st, F2L) && [28, 30, 32, 34].every((i) => st[i] === 'D'), 7);
    },
    () => {
      const F2L = CROSS.concat(CORNERS).concat(MIDDLE);
      return search(Dm.concat(rotations("R' D' R D' R' D2 R")), (st) => all(st, F2L) && all(st, TOP_EDGES), 8);
    },
    () => {
      const F2L = CROSS.concat(CORNERS).concat(MIDDLE);
      const placed = (st, p) => p.map((i) => st[i]).sort().join('') === p.map((i) => SOLVED[i]).sort().join('');
      return search(Dm.concat(rotations("D' R' D L D' R D L'")), (st) => all(st, F2L) && all(st, TOP_EDGES) && TOP_CORNERS.every((p) => placed(st, p)), 8);
    },
    () => {
      for (let c = 0; c < 4; c++) {
        for (let n = 0; cur[29] !== 'D' && n < 6; n++) commit(['R', 'U', "R'", "U'"]);
        commit(["D'"]);
      }
      for (let i = 0; i < 3 && cur.join('') !== SOLVED; i++) commit(["D'"]);
      return cur.join('') === SOLVED;
    },
  ];

  const optimizeStages = () => {
    const out = [];
    for (const stg of stages) {
      stg.moves = optimizeMoves(stg.moves || []);
      out.push(...stg.moves);
    }
    return out;
  };
  for (let i = 0; i < steps.length; i++) {
    beginStage(i);
    const okStep = !!steps[i]();
    endStage(i, okStep, okStep ? '' : '이 단계에서 계산에 실패했습니다.');
    if (!okStep) {
      const outMoves = optimizeStages();
      return { ok: false, moves: outMoves, stages, note: stageNames[i] + ' 풀이 계산에 실패했습니다. 여기까지의 수열을 확인할 수 있습니다.' };
    }
  }

  const outMoves = optimizeStages();
  return {
    ok: cur.join('') === SOLVED,
    moves: outMoves,
    stages,
    note: cur.join('') === SOLVED ? '초보자 8단계 풀이 (' + outMoves.length + '수)' : '풀이 생성 후 검증에 실패했습니다.',
  };
}

/**
 * 초보자/Kociemba Web Worker 및 메인 스레드 폴백 실행 API를 생성한다.
 * 워커 스크립트 URL에는 `#app-version` 기반 `?v=` 쿼리를 붙여 캐시 무효화를 처리한다.
 */
export function createSolverApi({ $ }) {
  let _beginnerWorker = null;
  let _beginnerWorkerFailed = false;
  let _beginnerReqId = 0;
  const _beginnerPending = new Map();

  function getAppVersionQuery() {
    return encodeURIComponent(document.getElementById('app-version')?.textContent || '');
  }

  function getBeginnerWorker() {
    if (_beginnerWorkerFailed) return null;
    if (_beginnerWorker) return _beginnerWorker;
    try {
      _beginnerWorker = new Worker('./vendor/beginner-worker.js?v=' + getAppVersionQuery());
      _beginnerWorker.onmessage = (e) => {
        const data = e.data || {};
        if (data.type === 'solved') {
          const p = _beginnerPending.get(data.id);
          if (p) { _beginnerPending.delete(data.id); p.resolve(data.result); }
        } else if (data.type === 'error') {
          const p = _beginnerPending.get(data.id);
          if (p) { _beginnerPending.delete(data.id); p.reject(new Error(data.error || 'beginner worker error')); }
        }
      };
      _beginnerWorker.onerror = () => {
        _beginnerWorkerFailed = true;
        for (const [id, p] of _beginnerPending) {
          p.reject(new Error('beginner worker error'));
          _beginnerPending.delete(id);
        }
        try { _beginnerWorker.terminate(); } catch (_) {}
        _beginnerWorker = null;
      };
      return _beginnerWorker;
    } catch (_) {
      _beginnerWorkerFailed = true;
      _beginnerWorker = null;
      return null;
    }
  }

  async function solveBeginnerByStagesAsync(state) {
    const w = getBeginnerWorker();
    if (w) {
      try {
        const id = ++_beginnerReqId;
        return await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            _beginnerPending.delete(id);
            reject(new Error('beginner worker timeout'));
          }, 60000);
          _beginnerPending.set(id, {
            resolve: (v) => { clearTimeout(timeout); resolve(v); },
            reject: (e) => { clearTimeout(timeout); reject(e); },
          });
          w.postMessage({
            type: 'solve',
            id,
            state: {
              faces: JSON.parse(JSON.stringify(state.faces)),
              history: (state.history || []).slice(),
              moveCount: state.moveCount || 0,
            },
          });
        });
      } catch (_) {
        try {
          $('solve-stage-info').textContent = '워커를 사용할 수 없어 메인 스레드에서 계산합니다. (잠시 화면이 멈출 수 있음 · 로컬 서버 실행 권장)';
        } catch (_e) {}
      }
    } else {
      try {
        $('solve-stage-info').textContent = '워커를 사용할 수 없어 메인 스레드에서 계산합니다. (잠시 화면이 멈출 수 있음 · 로컬 서버 실행 권장)';
      } catch (_e) {}
    }
    await new Promise((r) => setTimeout(r, 10));
    return solveBeginnerByStages(state);
  }

  async function solveByBeginnerState(state) {
    if (CubeCore.isSolved(state)) return { ok: true, source: 'beginner', moves: [], stages: [], note: '이미 완성 상태입니다.' };
    const staged = await solveBeginnerByStagesAsync(state);
    // 단계별 풀이 결과가 있으면 이력 역추적보다 우선해서 반환 (단계별 표시 보존)
    if (staged && staged.stages && staged.stages.length > 0) {
      const moves = (staged.moves || []).slice();
      const test = CubeCore.cloneState(state);
      applySeq(test, moves);
      const solvedNow = solved(test);
      return {
        ok: solvedNow,
        source: 'beginner-stage',
        moves,
        stages: staged.stages,
        note: solvedNow ? staged.note || '' : staged.note || '단계별 풀이 계산 중 일부 단계가 실패했습니다.',
      };
    }
    if (staged && staged.ok && (staged.moves || []).length >= 0) {
      const test = CubeCore.cloneState(state);
      applySeq(test, staged.moves || []);
      if (solved(test)) return { ok: true, source: 'beginner-stage', moves: staged.moves || [], stages: staged.stages || [], note: staged.note || '' };
    }
    if (state.history.length > 0) {
      const moves = [...state.history].reverse().map(invertMove);
      const test = CubeCore.cloneState(state);
      applySeq(test, moves);
      if (solved(test)) return { ok: true, source: 'beginner-history', moves, stages: [], note: '단계해법 실패로 이력 역추적 풀이를 사용했습니다.' };
    }
    return {
      ok: false,
      source: 'beginner-stage',
      moves: (staged && staged.moves) || [],
      stages: (staged && staged.stages) || [],
      note: (staged && staged.note) || '초보자 단계해법 계산 실패. Kociemba를 사용하세요.',
    };
  }

  // Optional adapter: cube.js (worker first, main-thread fallback)
  let _cubeWorker = null;
  let _cubeWorkerReady = false;
  let _cubeWorkerFailed = false;
  let _cubeWorkerInitPromise = null;
  let _solveReqId = 0;
  const _solvePending = new Map();

  function getCubeWorker() {
    if (_cubeWorkerFailed) return null;
    if (_cubeWorker) return _cubeWorker;
    try {
      _cubeWorker = new Worker('./vendor/solver-worker.js?v=' + getAppVersionQuery());
      _cubeWorker.onmessage = (e) => {
        const data = e.data || {};
        if (data.type === 'ready') { _cubeWorkerReady = true; return; }
        if (data.type === 'solved') {
          const p = _solvePending.get(data.id);
          if (p) { _solvePending.delete(data.id); p.resolve(String(data.solution || '')); }
          return;
        }
        if (data.type === 'error') {
          if (data.id && _solvePending.has(data.id)) {
            const p = _solvePending.get(data.id);
            _solvePending.delete(data.id);
            p.reject(new Error(data.error || 'worker error'));
          } else {
            _cubeWorkerFailed = true;
            try { _cubeWorker.terminate(); } catch (_) {}
            _cubeWorker = null;
          }
        }
      };
      _cubeWorker.onerror = () => {
        _cubeWorkerFailed = true;
        for (const [id, p] of _solvePending) {
          p.reject(new Error('solver worker error'));
          _solvePending.delete(id);
        }
        try { _cubeWorker && _cubeWorker.terminate(); } catch (_) {}
        _cubeWorker = null;
      };
      return _cubeWorker;
    } catch (_) {
      _cubeWorkerFailed = true;
      _cubeWorker = null;
      return null;
    }
  }

  async function initCubeWorker() {
    const w = getCubeWorker();
    if (!w) return false;
    if (_cubeWorkerReady) return true;
    if (_cubeWorkerInitPromise) return _cubeWorkerInitPromise;
    _cubeWorkerInitPromise = new Promise((resolve) => {
      const timeout = setTimeout(() => {
        _cubeWorkerFailed = true;
        try { w.terminate(); } catch (_) {}
        _cubeWorker = null;
        resolve(false);
      }, 15000);
      const onMsg = (e) => {
        const data = e.data || {};
        if (data.type === 'ready') {
          clearTimeout(timeout);
          w.removeEventListener('message', onMsg);
          _cubeWorkerReady = true;
          resolve(true);
        }
        if (data.type === 'error' && !data.id) {
          clearTimeout(timeout);
          w.removeEventListener('message', onMsg);
          _cubeWorkerFailed = true;
          try { w.terminate(); } catch (_) {}
          _cubeWorker = null;
          resolve(false);
        }
      };
      w.addEventListener('message', onMsg);
      try { w.postMessage({ type: 'init' }); } catch (_) { clearTimeout(timeout); _cubeWorkerFailed = true; resolve(false); }
    });
    return _cubeWorkerInitPromise;
  }

  async function solveWithWorker(facelets) {
    const ok = await initCubeWorker();
    const w = getCubeWorker();
    if (!ok || !w) throw new Error('worker unavailable');
    const id = ++_solveReqId;
    return await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        _solvePending.delete(id);
        reject(new Error('solver timeout'));
      }, 60000);
      _solvePending.set(id, {
        resolve: (v) => { clearTimeout(timeout); resolve(v); },
        reject: (e) => { clearTimeout(timeout); reject(e); },
      });
      w.postMessage({ type: 'solve', id, facelets });
    });
  }

  function ensureCubeJsAdapter() {
    if (window.KociembaSolver && typeof window.KociembaSolver.solve === 'function') return window.KociembaSolver;
    if (window.Cube && typeof window.Cube.fromString === 'function') {
      window.KociembaSolver = {
        async solve(facelets) {
          try {
            const res = await solveWithWorker(facelets);
            return String(res || '').trim().split(/\s+/).filter(Boolean);
          } catch (_) {
            if (!window.Cube._solverReady) {
              $('solve-status').textContent = '솔버 초기화 중(첫 실행 시 잠시 걸릴 수 있음)...';
              await new Promise((r) => setTimeout(r, 20));
              if (typeof window.Cube.initSolver === 'function') window.Cube.initSolver();
              window.Cube._solverReady = true;
            }
            const c = window.Cube.fromString(facelets);
            const result = c.solve();
            return String(result || '').trim().split(/\s+/).filter(Boolean);
          }
        },
      };
      return window.KociembaSolver;
    }
    return null;
  }

  async function solveByKociemba(state) {
    if (CubeCore.isSolved(state)) return { ok: true, source: 'kociemba', moves: [], note: '이미 완성 상태입니다.' };
    const facelets = CubeCore.toFaceletString(state);
    const validation = CubeCore.validate(state);
    if (!validation.ok) return { ok: false, source: 'kociemba', moves: [], note: '큐브 상태가 유효하지 않습니다: ' + validation.errors.join(' / ') };
    const solver = ensureCubeJsAdapter() || window.KociembaSolver;
    if (solver && typeof solver.solve === 'function') {
      try {
        $('solve-status').textContent = 'Kociemba/cube.js 풀이 계산 중... (첫 실행은 테이블 계산으로 조금 걸릴 수 있음)';
        const res = await solver.solve(facelets);
        const moves = Array.isArray(res) ? res.map(normalizeMove).filter(Boolean) : parseAlgorithm(String(res));
        const test = CubeCore.cloneState(state);
        CubeCore.applyAlg(test, moves, 'solver');
        if (!CubeCore.isSolved(test)) {
          return { ok: false, source: 'kociemba/cube.js', moves, note: 'Kociemba/cube.js 결과를 검증했지만 완성되지 않았습니다. (facelet 매핑/라이브러리 호환 확인 필요)' };
        }
        return { ok: true, source: 'kociemba/cube.js', moves, note: `풀이 ${moves.length}수 (워커 우선)` };
      } catch (e) {
        const msg = (e && e.message) ? e.message : String(e);
        return { ok: false, source: 'kociemba', moves: [], note: 'Kociemba/cube.js 실행 오류: ' + msg };
      }
    }
    return { ok: false, source: 'kociemba', moves: [], note: 'Kociemba 어댑터가 없습니다. vendor/cube.js, vendor/solve.js를 확인하거나 window.KociembaSolver.solve(facelets)를 등록하세요.' };
  }

  return {
    solveBeginnerByStages,
    solveByBeginnerState,
    solveByKociemba,
  };
}
