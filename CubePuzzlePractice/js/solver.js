import { analyzeStage, optimizeMoves, solveBeginnerByStages, applySeq, solved } from './solver-core.js';
import {
  applyMoveToFaces,
  invertMove,
  normalizeMove,
  parseAlgorithm,
  CubeCore,
} from './cube-core.js';

export { analyzeStage, optimizeMoves, solveBeginnerByStages, applySeq, solved };
export * from './solver-core.js';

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
      _beginnerWorker = new Worker('./vendor/beginner-worker.js?v=' + getAppVersionQuery(), { type: 'module' });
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
