/**
 * cube-core.js
 * -----------------------------------------------------------------------------
 * DOM이나 Three.js에 의존하지 않는 순수 루빅스 큐브 논리 엔진(SSOT: Single Source of Truth).
 *
 * - 54개 facelet 상태 표현 (`faces`: U, R, F, D, L, B 각 9칸 row-major)
 * - 표준 회전 표기법 정규화, 역회전, 한국어 방향/설명 상수
 * - 회전 순환 테이블(`MOVE_CYCLES`) 기반 면 상태 변환
 * - 기본 유효성 검사(색 개수·센터 고정) 및 Kociemba용 54자 facelet 문자열 변환
 *
 * 주의: 앱 전체의 색상 매핑 기준은 U=W(흰), R=B(파랑), F=R(빨강), D=Y(노랑), L=G(초록), B=O(주황).
 */

/** localStorage에 상태를 저장할 때 사용하는 고정 키 */
const STORAGE_KEY = 'rubiks-cube-master:v1';

/** 표준 회전 기호에 대응하는 한국어 동작 설명 */
const MOVE_DESCRIPTIONS = {
  "R": "오른쪽 올리기", "R'": "오른쪽 내리기", "R2": "오른쪽 두 번",
  "L": "왼쪽 내리기", "L'": "왼쪽 올리기", "L2": "왼쪽 두 번",
  "U": "윗면 왼쪽으로", "U'": "윗면 오른쪽으로", "U2": "윗면 두 번",
  "D": "아랫면 오른쪽으로", "D'": "아랫면 왼쪽으로", "D2": "아랫면 두 번",
  "F": "앞면 시계 방향", "F'": "앞면 반시계 방향", "F2": "앞면 두 번",
  "B": "뒷면 반시계 방향(뒤에서 볼 때)", "B'": "뒷면 시계 방향(뒤에서 볼 때)", "B2": "뒷면 두 번",
};

/** 캔버스 오버레이 버튼 표기와 동일한 방향 화살표 라벨 */
const MOVE_BUTTON_LABELS = {
  "R": "R↑", "R'": "R↓", "R2": "R2",
  "L": "L↓", "L'": "L↑", "L2": "L2",
  "U": "U←", "U'": "U→", "U2": "U2",
  "D": "D→", "D'": "D←", "D2": "D2",
  "F": "F→", "F'": "F←", "F2": "F2",
  "B": "B←", "B'": "B→", "B2": "B2",
};

/**
 * 내부 표준 이동 기호(`R`, `R'`, `R2`)를 UI용 방향 라벨(`R↑`, `R↓`, `R2`)로 변환한다.
 * @param {string} move
 * @returns {string}
 */
function moveLabel(move) { return MOVE_BUTTON_LABELS[move] || move; }

/**
 * 주어진 회전의 역회전을 반환한다. (`R` ↔ `R'`, `R2` → `R2`)
 * @param {string} move
 * @returns {string}
 */
function invertMove(move) {
  if (move.endsWith('2')) return move;
  if (move.endsWith("'")) return move[0];
  return move + "'";
}

/**
 * 사용자/외부 입력 문자열을 표준 표기법으로 정규화한다.
 * 유니코드 프라임(`′`)을 ASCII `'`로 치환하며, 유효하지 않으면 `null`을 반환한다.
 * @param {string} move
 * @returns {string|null}
 */
function normalizeMove(move) {
  const m = String(move).trim().toUpperCase().replace(/′/g, "'");
  return /^[RUFLDB][2']?$/.test(m) ? m : null;
}

/**
 * 공백으로 구분된 알고리즘 문자열을 정규화된 이동 배열로 파싱한다.
 * @param {string} text
 * @returns {string[]}
 */
function parseAlgorithm(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).map(normalizeMove).filter(Boolean);
}

/**
 * 이동 기호의 회전 방향을 한국어 문구로 반환한다 (상세 해설 패널용).
 * @param {string} move
 * @returns {string}
 */
function moveDirKorean(move) {
  if (move.endsWith('2')) return '180도 (두 번)';
  const prime = move.endsWith("'");
  const face = move[0];
  const map = {
    R: prime ? '내리기' : '올리기',
    L: prime ? '올리기' : '내리기',
    U: prime ? '오른쪽으로' : '왼쪽으로',
    D: prime ? '왼쪽으로' : '오른쪽으로',
    F: prime ? '반시계 방향' : '시계 방향',
    B: prime ? '반시계 방향(뒤에서)' : '시계 방향(뒤에서)',
  };
  return map[face] || (prime ? '반시계 방향' : '시계 방향');
}

/** JSON 직렬화 기반 깊은 복사 유틸리티 (면 배열/상태 객체 복제용) */
function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

/** 고정밀 현재 시각(ms) 반환 (애니메이션/시간 측정용) */
function now() { return performance.now(); }

// =========================================================================
// 1. Core CubeState (54 facelets) - SSOT
// Faces: U, R, F, D, L, B 각 9칸 (해당 면을 정면에서 봤을 때 0~8 row-major 순서)
// Colors: U=W(흰), R=B(파랑), F=R(빨강), D=Y(노랑), L=G(초록), B=O(주황)
// =========================================================================
const FACE_ORDER = ['U', 'R', 'F', 'D', 'L', 'B'];
const FACE_COLOR = { U: 'W', R: 'B', F: 'R', D: 'Y', L: 'G', B: 'O' };
const COLOR_NAME = { Y: '노랑', G: '초록', R: '빨강', W: '흰색', B: '파랑', O: '주황' };

/** 완성 상태의 6면 색상 객체(`{ U:[...], R:[...], ... }`)를 새로 생성한다. */
function solvedFaces() {
  const faces = {};
  for (const f of FACE_ORDER) faces[f] = Array(9).fill(FACE_COLOR[f]);
  return faces;
}

/**
 * 시계 방향 90도 회전(quarter turn)에 대한 facelet 순환 테이블.
 * 각 cycle은 `[[face, index], ...]` 형식이며 `applyCycle`에서 `i ← (i+1) % len` 방향으로 이동한다.
 * (반시계 회전은 시계 방향 3회, 180도 회전은 2회 적용하여 일관성을 보장한다.)
 */
const MOVE_CYCLES = {
  U: [
    [['U', 0], ['U', 6], ['U', 8], ['U', 2]], [['U', 1], ['U', 3], ['U', 7], ['U', 5]],
    [['F', 0], ['R', 0], ['B', 0], ['L', 0]], [['F', 1], ['R', 1], ['B', 1], ['L', 1]], [['F', 2], ['R', 2], ['B', 2], ['L', 2]],
  ],
  D: [
    [['D', 0], ['D', 6], ['D', 8], ['D', 2]], [['D', 1], ['D', 3], ['D', 7], ['D', 5]],
    [['F', 6], ['L', 6], ['B', 6], ['R', 6]], [['F', 7], ['L', 7], ['B', 7], ['R', 7]], [['F', 8], ['L', 8], ['B', 8], ['R', 8]],
  ],
  F: [
    [['F', 0], ['F', 6], ['F', 8], ['F', 2]], [['F', 1], ['F', 3], ['F', 7], ['F', 5]],
    [['U', 6], ['L', 8], ['D', 2], ['R', 0]], [['U', 7], ['L', 5], ['D', 1], ['R', 3]], [['U', 8], ['L', 2], ['D', 0], ['R', 6]],
  ],
  B: [
    [['B', 0], ['B', 6], ['B', 8], ['B', 2]], [['B', 1], ['B', 3], ['B', 7], ['B', 5]],
    [['U', 0], ['R', 2], ['D', 8], ['L', 6]], [['U', 1], ['R', 5], ['D', 7], ['L', 3]], [['U', 2], ['R', 8], ['D', 6], ['L', 0]],
  ],
  R: [
    [['R', 0], ['R', 6], ['R', 8], ['R', 2]], [['R', 1], ['R', 3], ['R', 7], ['R', 5]],
    [['U', 2], ['F', 2], ['D', 2], ['B', 6]], [['U', 5], ['F', 5], ['D', 5], ['B', 3]], [['U', 8], ['F', 8], ['D', 8], ['B', 0]],
  ],
  L: [
    [['L', 0], ['L', 6], ['L', 8], ['L', 2]], [['L', 1], ['L', 3], ['L', 7], ['L', 5]],
    [['U', 0], ['B', 8], ['D', 0], ['F', 0]], [['U', 3], ['B', 5], ['D', 3], ['F', 3]], [['U', 6], ['B', 2], ['D', 6], ['F', 6]],
  ],
};

/**
 * 하나의 4-순환(`cycle`)을 `faces` 객체에 제자리(in-place) 적용한다.
 * @param {Record<string, string[]>} faces
 * @param {Array<[string, number]>} cycle
 */
function applyCycle(faces, cycle) {
  const vals = cycle.map(([f, i]) => faces[f][i]);
  for (let i = 0; i < cycle.length; i++) {
    const [f, idx] = cycle[i];
    const from = (i + 1) % cycle.length;
    faces[f][idx] = vals[from];
  }
}

/**
 * 단일 이동(`R`, `R'`, `R2` 등)을 `faces`에 적용한다.
 * @returns {boolean} 유효한 이동이면 `true`
 */
function applyMoveToFaces(faces, move) {
  const m = normalizeMove(move);
  if (!m) return false;
  const base = m[0];
  const turns = m.endsWith('2') ? 2 : (m.endsWith("'") ? 3 : 1);
  for (let t = 0; t < turns; t++) {
    for (const cyc of MOVE_CYCLES[base]) applyCycle(faces, cyc);
  }
  return true;
}

/** 이동 배열(`alg`)을 순서대로 `faces`에 적용한다. */
function applyAlgToFaces(faces, alg) {
  for (const mv of alg) applyMoveToFaces(faces, mv);
}

/** 색상 문자(W/G/R/Y/B/O) → Kociemba 면 문자(U/R/F/D/L/B) 매핑 */
const COLOR_TO_FACE = { W: 'U', B: 'R', R: 'F', Y: 'D', G: 'L', O: 'B' };

/** 6면 색상 객체를 URFDLB 순서의 54자 facelet 문자열로 변환한다. */
function facesToString(faces) {
  return FACE_ORDER.map((f) => faces[f].map((c) => COLOR_TO_FACE[c] || c).join('')).join('');
}

/** 모든 면의 9칸이 각 면의 센터 색상과 일치하는지 확인한다. */
function isSolvedFaces(faces) {
  return FACE_ORDER.every((f) => faces[f].every((c) => c === FACE_COLOR[f]));
}

/** 6면 전체에서 색상별 등장 횟수를 집계한다. */
function countColors(faces) {
  const counts = {};
  for (const f of FACE_ORDER) {
    for (const c of faces[f]) counts[c] = (counts[c] || 0) + 1;
  }
  return counts;
}

/**
 * 기본 유효성 검사: 면 길이(9칸), 색상별 개수(9개), 센터 색상 고정 여부만 빠르게 확인한다.
 * (조각 유효성·꼬임·뒤집힘·순열 패리티 검사는 `color-input.js`의 `validateInputFaces`에서 수행.)
 */
function validateFaces(faces) {
  const errors = [];
  for (const f of FACE_ORDER) {
    if (!faces[f] || faces[f].length !== 9) errors.push(`${f}면 데이터가 올바르지 않습니다.`);
  }
  const counts = countColors(faces);
  for (const [color, n] of Object.entries(counts)) {
    if (n !== 9) errors.push(`색상 ${COLOR_NAME[color] || color} 개수가 ${n}개입니다(9개여야 함).`);
  }
  for (const f of FACE_ORDER) {
    const c = faces[f][4];
    if (c !== FACE_COLOR[f]) errors.push(`${f}면 센터 색상이 올바르지 않습니다.`);
  }
  return { ok: errors.length === 0, errors, counts };
}

/** 큐브 상태 객체(`{ faces, history, moveCount, lastSource? }`) 조작 파사드 */
const CubeCore = {
  /** 완성 상태의 새 큐브 상태 객체를 생성한다. */
  create() { return { faces: solvedFaces(), history: [], moveCount: 0 }; },
  /** 큐브 상태의 독립적인 깊은 복사본을 반환한다. */
  cloneState(state) { return { faces: clone(state.faces), history: [...state.history], moveCount: state.moveCount }; },
  /** 단일 이동을 논리 면 상태와 이력(`history`)에 함께 기록한다. */
  apply(state, move, source = 'user') {
    const m = normalizeMove(move);
    if (!m) return false;
    applyMoveToFaces(state.faces, m);
    state.history.push(m);
    state.moveCount++;
    state.lastSource = source;
    return true;
  },
  /** 이동 수열 전체를 순서대로 상태에 적용한다. */
  applyAlg(state, alg, source = 'solver') { for (const m of alg) this.apply(state, m, source); },
  /** 완성 상태 여부 */
  isSolved(state) { return isSolvedFaces(state.faces); },
  /** 기본 유효성 검사 */
  validate(state) { return validateFaces(state.faces); },
  /** URFDLB 54자 문자열 변환 */
  toFaceletString(state) { return facesToString(state.faces); },
  /** 상태를 완성 상태로 초기화하고 이력을 비운다. */
  reset(state) { state.faces = solvedFaces(); state.history = []; state.moveCount = 0; },
};

export {
  STORAGE_KEY,
  MOVE_DESCRIPTIONS,
  MOVE_BUTTON_LABELS,
  moveLabel,
  invertMove,
  normalizeMove,
  parseAlgorithm,
  moveDirKorean,
  clone,
  now,
  FACE_ORDER,
  FACE_COLOR,
  COLOR_NAME,
  solvedFaces,
  MOVE_CYCLES,
  applyCycle,
  applyMoveToFaces,
  applyAlgToFaces,
  COLOR_TO_FACE,
  facesToString,
  isSolvedFaces,
  countColors,
  validateFaces,
  CubeCore,
};
