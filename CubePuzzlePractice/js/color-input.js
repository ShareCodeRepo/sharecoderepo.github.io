/**
 * color-input.js
 * -----------------------------------------------------------------------------
 * 자동 풀이 탭의 "실물 큐브 입력 (6면 색상)" UI, 유효성 검증, 부분 입력 자동 채우기 모듈.
 *
 * 주요 기능:
 * - `validateInputFaces(faces)` : 색상별 9개, 센터 고정, 코너 8·엣지 12 실존/중복,
 *   코너 꼬임 합(mod 3), 엣지 뒤집힘 합(mod 2), 순열 홀짝 일치, cube.js 파싱 검증
 * - `autoCompletePartialFaces(faces, opts)` : 조각 단위 백트래킹 + MRV + 패리티 가지치기
 *   · mode='certain' : 100% 수학적으로 확정되는 빈칸만 채움 (다른 색으로 유효한 해가 없는 칸)
 *   · mode='guess'   : 입력 제약/패리티를 만족하는 첫 번째 유효 상태를 채움
 * - `initColorInput(ctx)` : 팔레트/6면 그리드 렌더링, 묶음 되돌리기 스택, JSON 입출력 바인딩
 */
import {
  STORAGE_KEY,
  FACE_ORDER,
  FACE_COLOR,
  COLOR_NAME,
  solvedFaces,
  clone,
  CubeCore,
} from './cube-core.js';

const COLOR_HEX_UI = {
  W: '#f8fafc',
  Y: '#facc15',
  R: '#ef4444',
  O: '#f97316',
  G: '#22c55e',
  B: '#3b82f6',
};
const COLOR_ORDER = ['W', 'Y', 'R', 'O', 'G', 'B'];
const EMPTY_COLOR = '';

/** 8개 코너 슬롯의 facelet 좌표 [face, idx, face, idx, face, idx] (외부에서 시계 방향 정렬) */
const CORNER_FACELETS = [
  ['U', 8, 'R', 0, 'F', 2], ['U', 6, 'F', 0, 'L', 2], ['U', 0, 'L', 0, 'B', 2], ['U', 2, 'B', 0, 'R', 2],
  ['D', 2, 'F', 8, 'R', 6], ['D', 0, 'L', 8, 'F', 6], ['D', 6, 'B', 8, 'L', 6], ['D', 8, 'R', 8, 'B', 6],
];
/** 12개 엣지 슬롯의 facelet 좌표 [face, idx, face, idx] */
const EDGE_FACELETS = [
  ['U', 5, 'R', 1], ['U', 7, 'F', 1], ['U', 3, 'L', 1], ['U', 1, 'B', 1],
  ['D', 5, 'R', 7], ['D', 1, 'F', 7], ['D', 3, 'L', 7], ['D', 7, 'B', 7],
  ['F', 5, 'R', 3], ['F', 3, 'L', 5], ['B', 5, 'L', 3], ['B', 3, 'R', 5],
];
const CORNER_COLORS = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
const EDGE_COLORS = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'],
  ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'],
  ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];

const CORNER_WANT = CORNER_COLORS.map((c) => c.map((f) => FACE_COLOR[f]));
const EDGE_WANT = EDGE_COLORS.map((e) => e.map((f) => FACE_COLOR[f]));

function paintColorName(c) {
  return COLOR_NAME[c] || c;
}

/** 순열의 반전 수(inversion count) 홀짝성(0=짝수, 1=홀수)을 반환한다. */
function permParity(arr) {
  let p = 0;
  for (let i = 0; i < arr.length; i++) {
    for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) p ^= 1;
  }
  return p;
}

/**
 * 6면 54칸 입력 상태가 물리적으로 조립·해법 가능한 합법 루빅스 큐브인지 전체 검증한다.
 * 빈칸이 있거나 색 개수가 맞지 않으면 조각/패리티 검사를 건너뛰고 즉시 오류를 반환한다.
 */
export function validateInputFaces(faces) {
  const errors = [];
  const counts = { W: 0, Y: 0, R: 0, O: 0, G: 0, B: 0 };
  let emptyCount = 0;
  for (const f of FACE_ORDER) {
    if (!Array.isArray(faces[f]) || faces[f].length !== 9) {
      errors.push(f + '면 스티커가 9개가 아닙니다.');
      continue;
    }
    for (const c of faces[f]) {
      if (c === '') { emptyCount++; continue; }
      if (!(c in counts)) errors.push('알 수 없는 색상: ' + c);
      else counts[c]++;
    }
    if (faces[f][4] !== FACE_COLOR[f]) errors.push(f + '면 센터는 ' + FACE_COLOR[f] + ' 이어야 합니다.');
  }
  if (emptyCount > 0) errors.push('빈칸이 ' + emptyCount + '개 있습니다. 모든 칸을 색으로 채워 주세요.');
  if (emptyCount === 0) {
    for (const c of COLOR_ORDER) {
      if (counts[c] !== 9) errors.push(c + ' 색상이 ' + counts[c] + '개입니다(9개 필요).');
    }
  }
  if (errors.length) return { ok: false, errors, counts };

  const facelets = CubeCore.toFaceletString({ faces });
  const colorOf = (face, idx) => faces[face][idx];
  const key = (arr) => arr.slice().sort().join('');
  const wantCornerKeys = CORNER_WANT.map(key);
  const wantEdgeKeys = EDGE_WANT.map(key);
  const cornerSeen = new Map();
  const edgeSeen = new Map();
  let cornerTwistSum = 0;
  let edgeFlipSum = 0;
  const cornerPerm = [];
  const edgePerm = [];

  for (let i = 0; i < CORNER_FACELETS.length; i++) {
    const spec = CORNER_FACELETS[i];
    const colors = [colorOf(spec[0], spec[1]), colorOf(spec[2], spec[3]), colorOf(spec[4], spec[5])];
    const idx = wantCornerKeys.indexOf(key(colors));
    if (idx < 0) { errors.push('존재하지 않는 코너 조각: ' + colors.join('')); continue; }
    if (cornerSeen.has(idx)) errors.push('코너 조각 중복: ' + colors.join(''));
    cornerSeen.set(idx, i);
    cornerPerm.push(idx);
    const ud = colors.findIndex((c) => c === 'Y' || c === 'W');
    if (ud < 0) errors.push('코너에 노란/흰색이 없습니다: ' + colors.join(''));
    else cornerTwistSum += ud;
  }
  for (let i = 0; i < EDGE_FACELETS.length; i++) {
    const spec = EDGE_FACELETS[i];
    const colors = [colorOf(spec[0], spec[1]), colorOf(spec[2], spec[3])];
    const idx = wantEdgeKeys.indexOf(key(colors));
    if (idx < 0) { errors.push('존재하지 않는 엣지 조각: ' + colors.join('')); continue; }
    if (edgeSeen.has(idx)) errors.push('엣지 조각 중복: ' + colors.join(''));
    edgeSeen.set(idx, i);
    edgePerm.push(idx);
    const ud = colors.findIndex((c) => c === 'Y' || c === 'W');
    if (ud >= 0) {
      edgeFlipSum += ud;
    } else {
      const fb = colors.findIndex((c) => c === 'R' || c === 'O');
      edgeFlipSum += fb === 0 ? 0 : 1;
    }
  }
  if (cornerSeen.size !== 8) errors.push('코너 조각이 8개가 아닙니다.');
  if (edgeSeen.size !== 12) errors.push('엣지 조각이 12개가 아닙니다.');
  if (cornerTwistSum % 3 !== 0) errors.push('코너 꼬임 합이 3의 배수가 아닙니다(풀 수 없는 상태).');
  if (edgeFlipSum % 2 !== 0) errors.push('엣지 뒤집힘 합이 짝수가 아닙니다(풀 수 없는 상태).');
  if (cornerPerm.length === 8 && edgePerm.length === 12 && permParity(cornerPerm) !== permParity(edgePerm)) {
    errors.push('코너/엣지 순열 홀짝이 맞지 않습니다(풀 수 없는 상태).');
  }

  if (errors.length === 0 && window.Cube && typeof window.Cube.fromString === 'function') {
    try { window.Cube.fromString(facelets); }
    catch (e) { errors.push('cube.js가 이 상태를 유효하지 않다고 판단했습니다: ' + (e.message || e)); }
  }
  return { ok: errors.length === 0, errors, counts };
}

/**
 * 부분 입력된 6면 색상을 조각(코너 8 · 엣지 12) 단위 백트래킹 + 패리티/색 개수 가지치기로 완성.
 * mode:
 *   - 'certain': 100% 수학적으로 확정되는 빈칸만 채움 (다른 색으로 유효한 해가 존재하지 않는 칸만 확정)
 *   - 'guess'  : 입력 제약과 패리티를 모두 만족하는 첫 번째 유효 상태를 채움
 */
export function autoCompletePartialFaces(inputFaces, { mode = 'certain', maxMs = 300, maxNodes = 250000 } = {}) {
  const faces = clone(inputFaces);
  for (const f of FACE_ORDER) faces[f][4] = FACE_COLOR[f];

  const rem = { W: 9, Y: 9, R: 9, O: 9, G: 9, B: 9 };
  const emptyCells = [];
  for (const f of FACE_ORDER) {
    for (let i = 0; i < 9; i++) {
      const c = faces[f][i];
      if (!c) emptyCells.push({ face: f, idx: i });
      else if (c in rem) rem[c]--;
      else return { ok: false, reason: 'invalid', message: '알 수 없는 색상: ' + c };
    }
  }
  for (const c of COLOR_ORDER) {
    if (rem[c] < 0) {
      return { ok: false, reason: 'invalid', message: paintColorName(c) + ' 색상이 9개를 초과했습니다.' };
    }
  }
  if (emptyCells.length === 0) {
    const v = validateInputFaces(faces);
    return v.ok
      ? { ok: true, unique: true, faces, filled: [], ambiguousCount: 0, timedOut: false, message: '빈칸이 없습니다. 현재 상태가 유효합니다.' }
      : { ok: false, reason: 'invalid', message: '검사 실패: ' + v.errors[0] };
  }

  // Build candidate (pieceIdx, ori, colors) lists for all 8 corner slots and 12 edge slots
  const cornerSlots = CORNER_FACELETS.map((spec) => {
    const refs = [[spec[0], spec[1]], [spec[2], spec[3]], [spec[4], spec[5]]];
    const cur = refs.map(([f, i]) => faces[f][i]);
    const cands = [];
    for (let p = 0; p < 8; p++) {
      const want = CORNER_WANT[p];
      for (let ori = 0; ori < 3; ori++) {
        const colors = [want[(0 - ori + 3) % 3], want[(1 - ori + 3) % 3], want[(2 - ori + 3) % 3]];
        if (cur.every((cv, k) => cv === '' || cv === colors[k])) {
          cands.push({ piece: p, ori, colors });
        }
      }
    }
    return { refs, cur, cands };
  });

  const edgeSlots = EDGE_FACELETS.map((spec) => {
    const refs = [[spec[0], spec[1]], [spec[2], spec[3]]];
    const cur = refs.map(([f, i]) => faces[f][i]);
    const cands = [];
    for (let p = 0; p < 12; p++) {
      const want = EDGE_WANT[p];
      for (let ori = 0; ori < 2; ori++) {
        const colors = [want[(0 + ori) % 2], want[(1 + ori) % 2]];
        if (cur.every((cv, k) => cv === '' || cv === colors[k])) {
          cands.push({ piece: p, ori, colors });
        }
      }
    }
    return { refs, cur, cands };
  });

  const deadline = performance.now() + maxMs;
  let globalTimedOut = false;

  function findSolution(forbidden = null, localMaxMs = maxMs) {
    const localDeadline = Math.min(deadline, performance.now() + localMaxMs);
    let nodes = 0;
    let timedOut = false;

    const cUsed = new Array(8).fill(false);
    const eUsed = new Array(12).fill(false);
    const cAssign = new Array(8).fill(null);
    const eAssign = new Array(12).fill(null);
    const cPerm = new Array(8).fill(-1);
    const ePerm = new Array(12).fill(-1);
    const remLocal = { ...rem };

    function allowedByForbidden(refs, colors) {
      if (!forbidden) return true;
      for (let k = 0; k < refs.length; k++) {
        if (refs[k][0] === forbidden.face && refs[k][1] === forbidden.idx) {
          return colors[k] !== forbidden.color;
        }
      }
      return true;
    }

    function solveEdges(assignedCount, flipSum, cParity) {
      if (nodes++ > maxNodes || performance.now() > localDeadline) { timedOut = true; return false; }
      if (assignedCount === 12) {
        return flipSum % 2 === 0 && permParity(ePerm) === cParity;
      }
      // MRV over unassigned edge slots
      let bestSlot = -1;
      let bestCands = null;
      for (let s = 0; s < 12; s++) {
        if (eAssign[s]) continue;
        const slot = edgeSlots[s];
        const valid = [];
        for (const cand of slot.cands) {
          if (eUsed[cand.piece]) continue;
          if (!allowedByForbidden(slot.refs, cand.colors)) continue;
          // Color count check for newly filled stickers
          let ok = true;
          if (slot.cur[0] === '') remLocal[cand.colors[0]]--;
          if (slot.cur[1] === '') remLocal[cand.colors[1]]--;
          if (remLocal[cand.colors[0]] < 0 || remLocal[cand.colors[1]] < 0) ok = false;
          if (slot.cur[0] === '') remLocal[cand.colors[0]]++;
          if (slot.cur[1] === '') remLocal[cand.colors[1]]++;
          if (ok) valid.push(cand);
        }
        if (valid.length === 0) return false;
        if (!bestCands || valid.length < bestCands.length) {
          bestSlot = s;
          bestCands = valid;
          if (valid.length === 1) break;
        }
      }
      const slot = edgeSlots[bestSlot];
      for (const cand of bestCands) {
        if (slot.cur[0] === '') remLocal[cand.colors[0]]--;
        if (slot.cur[1] === '') remLocal[cand.colors[1]]--;
        eUsed[cand.piece] = true;
        eAssign[bestSlot] = cand;
        ePerm[bestSlot] = cand.piece;
        if (solveEdges(assignedCount + 1, flipSum + cand.ori, cParity)) return true;
        ePerm[bestSlot] = -1;
        eAssign[bestSlot] = null;
        eUsed[cand.piece] = false;
        if (slot.cur[0] === '') remLocal[cand.colors[0]]++;
        if (slot.cur[1] === '') remLocal[cand.colors[1]]++;
        if (timedOut) return false;
      }
      return false;
    }

    function solveCorners(assignedCount, twistSum) {
      if (nodes++ > maxNodes || performance.now() > localDeadline) { timedOut = true; return false; }
      if (assignedCount === 8) {
        if (twistSum % 3 !== 0) return false;
        return solveEdges(0, 0, permParity(cPerm));
      }
      // MRV over unassigned corner slots
      let bestSlot = -1;
      let bestCands = null;
      for (let s = 0; s < 8; s++) {
        if (cAssign[s]) continue;
        const slot = cornerSlots[s];
        const valid = [];
        for (const cand of slot.cands) {
          if (cUsed[cand.piece]) continue;
          if (!allowedByForbidden(slot.refs, cand.colors)) continue;
          let ok = true;
          for (let k = 0; k < 3; k++) if (slot.cur[k] === '') remLocal[cand.colors[k]]--;
          for (let k = 0; k < 3; k++) if (remLocal[cand.colors[k]] < 0) { ok = false; break; }
          for (let k = 0; k < 3; k++) if (slot.cur[k] === '') remLocal[cand.colors[k]]++;
          if (ok) valid.push(cand);
        }
        if (valid.length === 0) return false;
        if (!bestCands || valid.length < bestCands.length) {
          bestSlot = s;
          bestCands = valid;
          if (valid.length === 1) break;
        }
      }
      const slot = cornerSlots[bestSlot];
      for (const cand of bestCands) {
        for (let k = 0; k < 3; k++) if (slot.cur[k] === '') remLocal[cand.colors[k]]--;
        cUsed[cand.piece] = true;
        cAssign[bestSlot] = cand;
        cPerm[bestSlot] = cand.piece;
        if (solveCorners(assignedCount + 1, twistSum + cand.ori)) return true;
        cPerm[bestSlot] = -1;
        cAssign[bestSlot] = null;
        cUsed[cand.piece] = false;
        for (let k = 0; k < 3; k++) if (slot.cur[k] === '') remLocal[cand.colors[k]]++;
        if (timedOut) return false;
      }
      return false;
    }

    const found = solveCorners(0, 0);
    if (timedOut) globalTimedOut = true;
    if (!found) return { found: false, timedOut };

    const outFaces = clone(faces);
    for (let s = 0; s < 8; s++) {
      const slot = cornerSlots[s];
      const cand = cAssign[s];
      for (let k = 0; k < 3; k++) outFaces[slot.refs[k][0]][slot.refs[k][1]] = cand.colors[k];
    }
    for (let s = 0; s < 12; s++) {
      const slot = edgeSlots[s];
      const cand = eAssign[s];
      for (let k = 0; k < 2; k++) outFaces[slot.refs[k][0]][slot.refs[k][1]] = cand.colors[k];
    }
    return { found: true, faces: outFaces, timedOut: false };
  }

  const first = findSolution(null, maxMs);
  if (!first.found) {
    if (first.timedOut) {
      return { ok: false, reason: 'timeout', message: '빈칸이 너무 많아 제한 시간 내에 계산하지 못했습니다. 면을 조금 더 채워 주세요.' };
    }
    return { ok: false, reason: 'unsat', message: '현재 입력이 모순되어 완성 가능한 합법 큐브 상태가 없습니다.' };
  }

  if (mode === 'guess') {
    const filled = emptyCells.map(({ face, idx }) => ({ face, idx, color: first.faces[face][idx] }));
    return {
      ok: true,
      unique: false,
      faces: first.faces,
      filled,
      ambiguousCount: 0,
      timedOut: false,
      message: `추정 완성: 빈칸 ${filled.length}개를 유효한 큐브 상태로 채웠습니다. (복수 해 가능 · 실물과 다를 수 있음)`,
    };
  }

  // mode === 'certain': keep only empty cells whose color is forced across ALL valid solutions
  const outFaces = clone(faces);
  const filled = [];
  let ambiguousCount = 0;
  for (const cell of emptyCells) {
    if (performance.now() > deadline) {
      globalTimedOut = true;
      ambiguousCount++;
      continue;
    }
    const c0 = first.faces[cell.face][cell.idx];
    const perCellBudget = Math.max(15, Math.min(80, deadline - performance.now()));
    const alt = findSolution({ face: cell.face, idx: cell.idx, color: c0 }, perCellBudget);
    if (!alt.found && !alt.timedOut) {
      outFaces[cell.face][cell.idx] = c0;
      filled.push({ face: cell.face, idx: cell.idx, color: c0 });
    } else {
      ambiguousCount++;
    }
  }

  const unique = ambiguousCount === 0 && !globalTimedOut;
  let message;
  if (unique) {
    message = `확정 완성: 유일한 합법 상태로 빈칸 ${filled.length}개를 모두 채웠습니다.`;
  } else if (filled.length > 0) {
    message = `부분 확정: ${filled.length}칸을 확정 채웠습니다. (${ambiguousCount}칸은 후보가 여러 개라 비워둠${globalTimedOut ? ' · 시간 제한' : ''})`;
  } else {
    message = `확정 불가: 현재 입력만으로는 확정할 수 있는 칸이 없습니다. (${ambiguousCount}칸 남음 · 면을 더 입력하거나 "추정 완성"을 사용하세요)`;
  }

  return {
    ok: true,
    unique,
    faces: outFaces,
    filled,
    ambiguousCount,
    timedOut: globalTimedOut,
    message,
  };
}

/**
 * 실물 큐브 6면 입력 UI(팔레트, 그리드, 자동 채우기, 검사, 적용, 묶음 되돌리기, JSON 입출력)를 초기화한다.
 */
export function initColorInput({
  $,
  getCubeState,
  onApplyFaces,
  buildStatePayload,
  downloadStateJSON,
  applyLoadedStateJSON,
  getMode,
  generateBeginnerSolution,
  stateJsonFilename,
}) {
  let _inputUndoStack = [];
  let _selectedPaintColor = 'W';

  function setCellColor(el, c) {
    el.dataset.color = c || '';
    if (!c) {
      el.style.background = '#1e293b';
      el.style.color = '#64748b';
      el.textContent = '';
      el.title = '빈칸 (클릭해서 선택한 색으로 칠하기)';
    } else {
      el.style.background = COLOR_HEX_UI[c] || '#334155';
      el.style.color = (c === 'W' || c === 'Y') ? '#111827' : '#f8fafc';
      el.textContent = c;
      el.title = paintColorName(c);
    }
  }

  function getInputColorCounts() {
    const counts = {};
    for (const c of COLOR_ORDER) counts[c] = 0;
    document.querySelectorAll('#color-input-grid [data-face][data-idx]').forEach((el) => {
      const c = el.dataset.color;
      if (c in counts) counts[c]++;
    });
    return counts;
  }

  function updateColorPaletteCounts() {
    const counts = getInputColorCounts();
    document.querySelectorAll('#color-palette [data-palette-color]').forEach((btn) => {
      const c = btn.dataset.paletteColor;
      const full = counts[c] >= 9;
      const el = btn.querySelector('.pal-count');
      if (el) el.textContent = counts[c] + '/9';
      btn.title = paintColorName(c) + ' (' + counts[c] + '/9' + (full ? ' · 가득 참' : '') + ')';
      btn.classList.toggle('opacity-50', full);
    });
  }

  function renderColorPalette() {
    const host = $('color-palette');
    if (!host) return;
    host.innerHTML = '';
    for (const c of COLOR_ORDER) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.paletteColor = c;
      btn.className =
        'h-9 rounded border flex flex-col items-center justify-center leading-none px-0.5 ' +
        (c === _selectedPaintColor ? 'ring-2 ring-amber-400 border-amber-300' : 'border-slate-600');
      btn.style.background = COLOR_HEX_UI[c];
      btn.style.color = (c === 'W' || c === 'Y') ? '#111827' : '#f8fafc';
      btn.innerHTML = '<span class="text-[11px] font-bold">' + c + '</span><span class="pal-count text-[8px] opacity-80">0/9</span>';
      btn.title = paintColorName(c);
      btn.addEventListener('click', () => {
        const counts = getInputColorCounts();
        if (counts[c] >= 9) {
          $('color-input-status').textContent = paintColorName(c) + '은 이미 9개입니다. 칸을 비우거나 다른 색을 선택하세요.';
          return;
        }
        _selectedPaintColor = c;
        renderColorPalette();
        $('color-input-status').textContent = '선택한 색: ' + paintColorName(c) + ' (' + counts[c] + '/9)';
      });
      host.appendChild(btn);
    }
    const erase = document.createElement('button');
    erase.type = 'button';
    erase.className =
      'h-9 rounded border flex flex-col items-center justify-center leading-none px-0.5 bg-slate-800 text-slate-300 ' +
      (_selectedPaintColor === EMPTY_COLOR ? 'ring-2 ring-amber-400 border-amber-300' : 'border-slate-600');
    erase.innerHTML = '<span class="text-[13px] font-bold leading-none">×</span><span class="text-[8px] opacity-80">지우개</span>';
    erase.title = '지우개: 칸을 빈칸으로 비웁니다';
    erase.addEventListener('click', () => {
      _selectedPaintColor = EMPTY_COLOR;
      renderColorPalette();
      $('color-input-status').textContent = '지우개 선택: 칸을 클릭하면 빈칸이 됩니다.';
    });
    host.appendChild(erase);
    updateColorPaletteCounts();
  }

  function renderColorInputFaces(faces) {
    const host = $('color-input-grid');
    if (!host) return;
    host.innerHTML = '';
    const names = { U: '윗면 U', R: '오른쪽 R', F: '앞 F', D: '아랫면 D', L: '왼쪽 L', B: '뒤 B' };
    // 화면 배치: 1행(왼쪽-앞-오른쪽) / 2행(윗면-뒤-아랫면)
    for (const face of ['L', 'F', 'R', 'U', 'B', 'D']) {
      const wrap = document.createElement('div');
      wrap.className = 'border border-slate-700/60 rounded-md p-1.5 bg-slate-950/20';
      const title = document.createElement('div');
      title.className = 'text-[9px] text-slate-400 mb-1 text-center';
      title.textContent = names[face];
      const grid = document.createElement('div');
      grid.className = 'grid grid-cols-3 gap-1';
      for (let i = 0; i < 9; i++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'aspect-square w-full rounded border border-slate-600 text-[10px] font-bold flex items-center justify-center';
        btn.dataset.face = face;
        btn.dataset.idx = String(i);
        let val = (faces[face] && faces[face][i] !== undefined) ? faces[face][i] : FACE_COLOR[face];
        if (val && !COLOR_ORDER.includes(val)) val = FACE_COLOR[face];
        setCellColor(btn, val);
        if (i === 4) { btn.disabled = true; btn.style.opacity = '0.85'; btn.title = '센터(고정)'; }
        btn.addEventListener('click', () => {
          if (i === 4) return;
          const cur = btn.dataset.color || '';
          const next = _selectedPaintColor;
          if (next === cur) return;
          if (next !== EMPTY_COLOR) {
            const counts = getInputColorCounts();
            if (counts[next] >= 9) {
              $('color-input-status').textContent =
                paintColorName(next) + '은 이미 9개라 더 칠할 수 없습니다. 지우개로 다른 칸을 비우거나 기존 칸의 색을 바꾸세요.';
              return;
            }
          }
          _inputUndoStack.push([{ face, idx: i, color: cur }]);
          if (_inputUndoStack.length > 200) _inputUndoStack.shift();
          setCellColor(btn, next);
          updateColorPaletteCounts();
          if (next === EMPTY_COLOR) $('color-input-status').textContent = '칸을 비웠습니다.';
          else $('color-input-status').textContent = paintColorName(next) + ' 칠함 (' + getInputColorCounts()[next] + '/9)';
        });
        grid.appendChild(btn);
      }
      wrap.appendChild(title);
      wrap.appendChild(grid);
      host.appendChild(wrap);
    }
    renderColorPalette();
    updateColorPaletteCounts();
  }

  function getInputFaces() {
    const faces = solvedFaces();
    document.querySelectorAll('#color-input-grid [data-face][data-idx]').forEach((el) => {
      const f = el.dataset.face;
      const i = Number(el.dataset.idx);
      const c = el.dataset.color;
      if (f && Number.isInteger(i) && i >= 0 && i < 9) faces[f][i] = COLOR_ORDER.includes(c) ? c : '';
    });
    for (const f of FACE_ORDER) faces[f][4] = FACE_COLOR[f];
    return faces;
  }

  function applyAutoFill(mode) {
    const curFaces = getInputFaces();
    const res = autoCompletePartialFaces(curFaces, { mode });
    if (!res.ok) {
      $('color-input-status').textContent = res.message;
      return res;
    }
    if (res.filled && res.filled.length > 0) {
      const undoBatch = [];
      for (const item of res.filled) {
        const el = document.querySelector('#color-input-grid [data-face="' + item.face + '"][data-idx="' + item.idx + '"]');
        if (!el) continue;
        undoBatch.push({ face: item.face, idx: item.idx, color: el.dataset.color || '' });
        setCellColor(el, item.color);
      }
      if (undoBatch.length > 0) {
        _inputUndoStack.push(undoBatch);
        if (_inputUndoStack.length > 200) _inputUndoStack.shift();
      }
      updateColorPaletteCounts();
    }
    $('color-input-status').textContent = res.message;
    return res;
  }

  function applyInputFaces() {
    const faces = getInputFaces();
    const v = validateInputFaces(faces);
    if (!v.ok) {
      $('color-input-status').textContent = '적용 실패: ' + v.errors[0];
      return false;
    }
    onApplyFaces(faces);
    try { renderColorInputFaces(clone(faces)); } catch (_) {}
    $('color-input-status').textContent = '입력 상태를 적용했습니다. (검사 통과)';
    $('solve-status').textContent = '실물 큐브 입력 상태를 적용했습니다. 자동 풀이를 눌러 확인하세요.';
    return true;
  }

  function clearUndoStack() {
    _inputUndoStack = [];
  }

  function loadFaces(faces) {
    _inputUndoStack = [];
    renderColorInputFaces(clone(faces));
  }

  // Bind UI events
  $('btn-color-load').addEventListener('click', () => {
    loadFaces(getCubeState().faces);
    $('color-input-status').textContent = '현재 큐브 상태를 입력판에 불러왔습니다.';
  });
  $('btn-color-reset').addEventListener('click', () => {
    loadFaces(solvedFaces());
    $('color-input-status').textContent = '완성 상태로 초기화했습니다.';
  });
  const btnClear = $('btn-color-clear');
  if (btnClear) btnClear.addEventListener('click', () => {
    const undoBatch = [];
    document.querySelectorAll('#color-input-grid [data-face][data-idx]').forEach((el) => {
      if (Number(el.dataset.idx) === 4) return;
      const cur = el.dataset.color || '';
      if (cur === '') return;
      undoBatch.push({ face: el.dataset.face, idx: Number(el.dataset.idx), color: cur });
      setCellColor(el, EMPTY_COLOR);
    });
    if (undoBatch.length > 0) {
      _inputUndoStack.push(undoBatch);
      if (_inputUndoStack.length > 200) _inputUndoStack.shift();
    }
    updateColorPaletteCounts();
    $('color-input-status').textContent = undoBatch.length > 0
      ? `센터를 제외한 색 ${undoBatch.length}칸을 지웠습니다.`
      : '지울 색이 없습니다.';
  });
  $('btn-color-check').addEventListener('click', () => {
    const v = validateInputFaces(getInputFaces());
    $('color-input-status').textContent = v.ok
      ? '검사 통과: 색상/조각/꼬임/순열이 모두 올바릅니다.'
      : '검사 실패: ' + v.errors.join(' / ');
  });
  const btnAutoFill = $('btn-color-autofill');
  if (btnAutoFill) btnAutoFill.addEventListener('click', () => applyAutoFill('certain'));
  const btnGuess = $('btn-color-guess');
  if (btnGuess) btnGuess.addEventListener('click', () => applyAutoFill('guess'));
  $('btn-color-apply').addEventListener('click', () => {
    if (applyInputFaces()) clearUndoStack();
  });
  $('btn-color-undo').addEventListener('click', () => {
    const batch = _inputUndoStack.pop();
    if (!batch) { $('color-input-status').textContent = '되돌릴 변경이 없습니다.'; return; }
    const items = Array.isArray(batch) ? batch : [batch];
    for (const last of items) {
      const el = document.querySelector('#color-input-grid [data-face="' + last.face + '"][data-idx="' + last.idx + '"]');
      if (el) setCellColor(el, last.color);
    }
    updateColorPaletteCounts();
    if (items.length > 1) {
      $('color-input-status').textContent = `자동 채우기 변경 ${items.length}칸을 되돌렸습니다.`;
    } else {
      const last = items[0];
      $('color-input-status').textContent =
        '마지막 변경을 되돌렸습니다.' + (last.color ? ' (' + paintColorName(last.color) + ' ' + getInputColorCounts()[last.color] + '/9)' : '');
    }
  });
  $('btn-color-toggle').addEventListener('click', () => {
    const body = $('color-input-body');
    const willCollapse = !body.hidden;
    body.hidden = willCollapse;
    $('btn-color-toggle').setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
    $('color-toggle-icon').textContent = willCollapse ? '▸' : '▾';
  });
  $('btn-color-save').addEventListener('click', () => {
    try {
      const payload = buildStatePayload();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      downloadStateJSON(payload);
      $('color-input-status').textContent = '실물 큐브 입력 상태를 JSON 파일로 저장했습니다. (' + stateJsonFilename + ')';
    } catch (e) {
      $('color-input-status').textContent = '저장 실패: ' + e.message;
    }
  });
  $('btn-color-load-saved').addEventListener('click', () => { $('color-json-file').click(); });
  $('color-json-file').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        applyLoadedStateJSON(String(reader.result));
        $('color-input-status').textContent = 'JSON 파일에서 실물 큐브 입력 상태를 불러왔습니다. 초보자 풀이를 자동으로 생성하는 중...';
        if (getMode() === 'solve') generateBeginnerSolution({ trigger: 'load' });
      } catch (err) {
        $('color-input-status').textContent = '불러오기 실패: ' + (err && err.message ? err.message : err);
      }
    };
    reader.onerror = () => { $('color-input-status').textContent = '불러오기 실패: 파일을 읽을 수 없습니다.'; };
    reader.readAsText(f);
  });

  return {
    renderColorInputFaces,
    loadFaces,
    clearUndoStack,
    getInputFaces,
    validateInputFaces,
    applyInputFaces,
    applyAutoFill,
  };
}
