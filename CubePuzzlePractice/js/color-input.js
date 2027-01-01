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

function paintColorName(c) {
  return COLOR_NAME[c] || c;
}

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
  const CORNER_FACELETS = [
    ['U', 8, 'R', 0, 'F', 2], ['U', 6, 'F', 0, 'L', 2], ['U', 0, 'L', 0, 'B', 2], ['U', 2, 'B', 0, 'R', 2],
    ['D', 2, 'F', 8, 'R', 6], ['D', 0, 'L', 8, 'F', 6], ['D', 6, 'B', 8, 'L', 6], ['D', 8, 'R', 8, 'B', 6],
  ];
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
  const colorOf = (face, idx) => faces[face][idx];
  const centerColor = (f) => FACE_COLOR[f];
  const cornerPieces = CORNER_FACELETS.map((spec, i) => ({
    pos: i,
    colors: [colorOf(spec[0], spec[1]), colorOf(spec[2], spec[3]), colorOf(spec[4], spec[5])],
    want: CORNER_COLORS[i].map(centerColor),
  }));
  const edgePieces = EDGE_FACELETS.map((spec, i) => ({
    pos: i,
    colors: [colorOf(spec[0], spec[1]), colorOf(spec[2], spec[3])],
    want: EDGE_COLORS[i].map(centerColor),
  }));
  const key = (arr) => arr.slice().sort().join('');
  const wantCornerKeys = CORNER_COLORS.map((c) => key(c.map(centerColor)));
  const wantEdgeKeys = EDGE_COLORS.map((e) => key(e.map(centerColor)));
  const cornerSeen = new Map();
  const edgeSeen = new Map();
  let cornerTwistSum = 0;
  let edgeFlipSum = 0;
  const cornerPerm = [];
  const edgePerm = [];

  for (const cp of cornerPieces) {
    const k = key(cp.colors);
    const idx = wantCornerKeys.indexOf(k);
    if (idx < 0) { errors.push('존재하지 않는 코너 조각: ' + cp.colors.join('')); continue; }
    if (cornerSeen.has(idx)) errors.push('코너 조각 중복: ' + cp.colors.join(''));
    cornerSeen.set(idx, cp.pos);
    cornerPerm.push(idx);
    const ud = cp.colors.findIndex((c) => c === 'Y' || c === 'W');
    if (ud < 0) errors.push('코너에 노란/흰색이 없습니다: ' + cp.colors.join(''));
    else cornerTwistSum += ud;
  }
  for (const ep of edgePieces) {
    const k = key(ep.colors);
    const idx = wantEdgeKeys.indexOf(k);
    if (idx < 0) { errors.push('존재하지 않는 엣지 조각: ' + ep.colors.join('')); continue; }
    if (edgeSeen.has(idx)) errors.push('엣지 조각 중복: ' + ep.colors.join(''));
    edgeSeen.set(idx, ep.pos);
    edgePerm.push(idx);
    const ud = ep.colors.findIndex((c) => c === 'Y' || c === 'W');
    if (ud >= 0) {
      edgeFlipSum += ud;
    } else {
      const fb = ep.colors.findIndex((c) => c === 'R' || c === 'O');
      edgeFlipSum += fb === 0 ? 0 : 1;
    }
  }
  if (cornerSeen.size !== 8) errors.push('코너 조각이 8개가 아닙니다.');
  if (edgeSeen.size !== 12) errors.push('엣지 조각이 12개가 아닙니다.');
  if (cornerTwistSum % 3 !== 0) errors.push('코너 꼬임 합이 3의 배수가 아닙니다(풀 수 없는 상태).');
  if (edgeFlipSum % 2 !== 0) errors.push('엣지 뒤집힘 합이 짝수가 아닙니다(풀 수 없는 상태).');
  const parity = (arr) => {
    let p = 0;
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) p ^= 1;
    }
    return p;
  };
  if (cornerPerm.length === 8 && edgePerm.length === 12 && parity(cornerPerm) !== parity(edgePerm)) {
    errors.push('코너/엣지 순열 홀짝이 맞지 않습니다(풀 수 없는 상태).');
  }

  if (errors.length === 0 && window.Cube && typeof window.Cube.fromString === 'function') {
    try { window.Cube.fromString(facelets); }
    catch (e) { errors.push('cube.js가 이 상태를 유효하지 않다고 판단했습니다: ' + (e.message || e)); }
  }
  return { ok: errors.length === 0, errors, counts };
}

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
    for (const face of ['U', 'R', 'F', 'D', 'L', 'B']) {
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
          _inputUndoStack.push({ face, idx: i, color: cur });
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
  $('btn-color-check').addEventListener('click', () => {
    const v = validateInputFaces(getInputFaces());
    $('color-input-status').textContent = v.ok
      ? '검사 통과: 색상/조각/꼬임/순열이 모두 올바릅니다.'
      : '검사 실패: ' + v.errors.join(' / ');
  });
  $('btn-color-apply').addEventListener('click', () => {
    if (applyInputFaces()) clearUndoStack();
  });
  $('btn-color-undo').addEventListener('click', () => {
    const last = _inputUndoStack.pop();
    if (!last) { $('color-input-status').textContent = '되돌릴 변경이 없습니다.'; return; }
    const el = document.querySelector('#color-input-grid [data-face="' + last.face + '"][data-idx="' + last.idx + '"]');
    if (!el) return;
    setCellColor(el, last.color);
    updateColorPaletteCounts();
    $('color-input-status').textContent =
      '마지막 변경을 되돌렸습니다.' + (last.color ? ' (' + paintColorName(last.color) + ' ' + getInputColorCounts()[last.color] + '/9)' : '');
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
  };
}
