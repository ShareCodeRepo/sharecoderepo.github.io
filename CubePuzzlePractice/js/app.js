/**
 * app.js
 * -----------------------------------------------------------------------------
 * 3×3 루빅스 큐브 마스터 메인 오케스트레이터 모듈.
 *
 * 각 책임은 하위 ES 모듈로 분리되어 있으며, 이 파일은 상태 소유 및 모듈 연결을 담당한다:
 * - `./cube-core.js`   : 54개 facelet 논리 상태(SSOT), 이동 변환/정규화, 기본 검증
 * - `./lessons.js`     : 초급 8단계(LBL) 및 CFOP 2-look 레슨 데이터
 * - `./renderer.js`    : Three.js 3D 렌더링, 애니메이션, 레이어 하이라이트, 면 방향 라벨
 * - `./solver.js`      : 초보자 8단계 분석/솔버, Web Worker 래퍼, Kociemba 어댑터
 * - `./color-input.js` : 실물 큐브 6면 색상 입력, 유효성 검증, 자동 채우기(확정/추정)
 * - `./help.js`        : `?` 버튼 및 탭별 상황 도움말 모달
 */
import {
  STORAGE_KEY,
  MOVE_DESCRIPTIONS,
  moveLabel,
  invertMove,
  normalizeMove,
  moveDirKorean,
  clone,
  now,
  applyMoveToFaces,
  validateFaces,
  CubeCore,
} from './cube-core.js';
import { initHelp } from './help.js';
import { LESSONS } from './lessons.js';
import { createCubeRenderer } from './renderer.js';
import { analyzeStage, createSolverApi } from './solver.js';
import { initColorInput } from './color-input.js';

/**
 * 전역 예외 핸들러: 콘솔에는 항상 기록하고, URL에 `?debug=1`이 있을 때만 화면 하단에 오류 박스를 표시한다.
 * 동일 메시지/위치의 반복 오류는 `__globalErrSeen` 맵으로 중복 출력 방지한다.
 */
// Global error display (visible debug overlay only with ?debug=1)
const DEBUG_ERRORS = /[?&]debug=1(?:&|$)/.test(location.search);
window.addEventListener('error', function (e) {
  try {
    var msg = e.message || (e.error && e.error.message) || String(e.error || e);
    if (e.message === 'Script error.' && !e.filename) msg += ' [cross-origin masked]';
    var loc = e.filename ? ' (' + e.filename + ':' + (e.lineno || 0) + ':' + (e.colno || 0) + ')' : '';
    var key = msg + '|' + (e.filename || '') + '|' + (e.lineno || 0);
    var seen = window.__globalErrSeen || (window.__globalErrSeen = {});
    if (seen[key]) { seen[key]++; return; }
    seen[key] = 1;
    var errLog = window.__errors || (window.__errors = []);
    if (errLog.length < 20) errLog.push(msg + loc);
    try { console.error('[global error] ' + msg + loc, e.error || ''); } catch (_) {}
    if (!DEBUG_ERRORS) return;
    var stack = (e.error && e.error.stack) ? '\n' + e.error.stack : '';
    var box = document.getElementById('fatal-error');
    if (!box) {
      box = document.createElement('div');
      box.id = 'fatal-error';
      box.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;background:#450a0a;color:#fecaca;border:1px solid #f87171;padding:10px;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap;max-height:40vh;overflow:auto';
      document.body.appendChild(box);
    }
    box.textContent += (box.textContent ? '\n\n' : '오류가 발생했습니다:\n') + msg + loc + stack;
  } catch (_) {}
});

// =========================================================================
// 0. Utilities
// =========================================================================
const $ = (id) => document.getElementById(id);
const STATE_JSON_FILENAME = 'rubiks-cube-state.json';

// =========================================================================
// 1. App State (logical + UI)
// =========================================================================
let animationSpeed = 1.0;
let mode = 'learn';
let isPlaying = false;
let playTimer = null;
let currentCourse = 'beginner';
let currentLesson = LESSONS.beginner[0];
let currentStep = 0;
let manualDirty = false;
let seqCheckEnabled = false;
let solutionQueue = [];
let solutionIndex = 0;
let solutionSource = '';
let solutionStages = [];
const collapsedSolveStages = new Set();
let autoCollapseSolveStages = false;
let _lastAutoCollapseActiveKey = undefined;
let activeSolveStage = 0;
let autoOn = false;
let autoTimer = null;

const cubeState = CubeCore.create();
const stats = { totalSolves: 0, bestTimeMs: null, avgTimeMs: null, totalMoves: 0, selfTest: null };

// practice tracking
let scrambled = [];
let restored = [];
let moveCount = 0;
let endedAt = null;
let scored = false;

function setOverlayStatus(text, busy = false) {
  $('overlay-status').textContent = text;
  $('status-dot').className = busy
    ? 'w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0'
    : 'w-2 h-2 rounded-full bg-emerald-400 shrink-0';
}

function showMoveIndicator(move) {
  $('big-move-symbol').textContent = move;
  $('big-move-desc').textContent = MOVE_DESCRIPTIONS[move] || move;
  const el = $('big-move-indicator');
  el.classList.remove('opacity-0', 'scale-95');
  el.classList.add('opacity-100', 'scale-100');
  clearTimeout(showMoveIndicator._t);
  showMoveIndicator._t = setTimeout(() => {
    el.classList.remove('opacity-100', 'scale-100');
    el.classList.add('opacity-0', 'scale-95');
  }, 750);
}

// =========================================================================
// 2. Modules (3D Renderer, Solver, Color Input)
// =========================================================================
const cubeRenderer = createCubeRenderer({
  $,
  container: $('cube-canvas-container'),
  getAnimationSpeed: () => animationSpeed,
  setOverlayStatus,
  showMoveIndicator,
});

const solverApi = createSolverApi({ $ });

const colorInputApi = initColorInput({
  $,
  getCubeState: () => cubeState,
  onApplyFaces: (faces) => {
    cubeState.faces = faces;
    cubeState.history = [];
    cubeState.moveCount = 0;
    scrambled = [];
    restored = [];
    solutionQueue = [];
    solutionIndex = 0;
    solutionStages = [];
    activeSolveStage = 0;
    cubeRenderer.buildCubeFromFaces(faces);
    updatePractice();
    updateCubeBadge();
    refreshLiveAnalysis();
    renderSolutionMoves(-1);
    saveState();
  },
  buildStatePayload,
  downloadStateJSON,
  applyLoadedStateJSON,
  getMode: () => mode,
  generateBeginnerSolution,
  stateJsonFilename: STATE_JSON_FILENAME,
});

// =========================================================================
// 3. Analysis / Logical Sync
// =========================================================================
function recommendLessonId(stageId) {
  const map = {
    b1: 'b1-cross',
    b2: 'b2-cross-edges',
    b3: 'b2-corners',
    b4: 'b3-second',
    b5: 'b4-yellow-cross',
    b6: 'b5-yellow-edges',
    b7: 'b6-corner-pos',
    b8: 'b7-corner-ori',
    done: 'b7-corner-ori',
  };
  return map[stageId] || 'b1-cross';
}

function refreshLiveAnalysis() {
  const st = analyzeStage(cubeState);
  const el = $('live-stage');
  const detail = $('live-stage-detail');
  const hint = $('live-stage-hint');
  if (el) el.textContent = `${st.label} (${st.progress})`;
  if (detail) detail.textContent = st.detail;
  if (hint) {
    const map = {
      b1: '목표: 흰색 십자가 모양을 만드세요.',
      b2: '목표: 흰색 십자가의 옆면 엣지 색을 센터와 맞추세요.',
      b3: '목표: 흰색 코너를 넣어 1층을 완성하세요.',
      b4: '목표: 2층 엣지를 삽입하세요.',
      b5: '목표: 노란 십자가를 만드세요.',
      b6: '목표: 노란 엣지(옆면 색)를 정렬하세요.',
      b7: '목표: 노란 코너 위치를 맞추세요.',
      b8: '목표: 노란 코너 방향을 맞추고 완성하세요.',
      done: '완성 상태입니다. 학습/연습을 다시 시작할 수 있습니다.',
    };
    const rec = recommendLessonId(st.id);
    const lesson = LESSONS.beginner.find((l) => l.id === rec);
    hint.textContent = (map[st.id] || '') + (lesson ? ` 추천 레슨: ${lesson.title}` : '');
  }
  return st;
}

function updateCubeBadge() {
  const solved = CubeCore.isSolved(cubeState);
  const badge = $('cube-state-badge');
  badge.textContent = solved ? '완성' : '미완성';
  badge.className =
    'text-[10px] px-2 py-0.5 rounded-full border ' +
    (solved ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30');
  try { refreshLiveAnalysis(); } catch (_) {}
  return solved;
}

function invalidateSolution() {
  if (!solutionQueue.length) return;
  // 수동 조작으로 큐브 상태가 바뀌어도 기존 풀이 목록은 유지한다.
  // (이전 풀이는 현재 상태에 더 맞을 수 없으므로 진행 하이라이트만 초기화)
  solutionIndex = 0;
  activeSolveStage = 0;
  renderSolutionMoves(-1);
  $('solve-stage-info').textContent = '';
  $('solve-status').textContent = '큐브 상태가 변경됨. 기존 풀이 결과를 유지합니다. 필요하면 "초보자 풀이 생성"을 다시 누르세요.';
}

function getExpectedSolutionMove() {
  if (mode !== 'solve' || !Array.isArray(solutionQueue) || solutionQueue.length === 0) return null;
  if (solutionIndex < 0 || solutionIndex >= solutionQueue.length) return null;
  return normalizeMove(solutionQueue[solutionIndex]);
}

function isSolutionFollowActive() {
  return !!getExpectedSolutionMove();
}

function noteSolutionMismatch(move) {
  const expected = getExpectedSolutionMove();
  const normalized = normalizeMove(move);
  if (!expected) return;
  $('solve-status').textContent = `풀이 순서 불일치: 다음 수는 ${moveLabel(expected)} (${MOVE_DESCRIPTIONS[expected] || expected}) 입니다. (입력: ${moveLabel(normalized)})`;
  setOverlayStatus('풀이 순서 불일치', false);
}

function advanceFollowedSolutionMove() {
  if (!solutionQueue.length) return;
  solutionIndex = Math.min(solutionQueue.length, solutionIndex + 1);
  const prevIdx = solutionIndex - 1;
  const ranges = flatStageRanges();
  const rg = ranges.find((x) => prevIdx >= x.start && prevIdx < x.end) || ranges[ranges.length - 1] || null;
  if (rg && !rg.tail) activeSolveStage = rg.idx;
  const stg = rg ? (rg.tail ? null : solutionStages[rg.idx]) : null;
  if (stg) $('solve-stage-info').textContent = '현재 단계: ' + stg.name + ' (' + Math.max(0, prevIdx - rg.start + 1) + '/' + (rg.end - rg.start) + ')';
  const done = solutionIndex >= solutionQueue.length && CubeCore.isSolved(cubeState);
  if (done && solutionStages.length) activeSolveStage = solutionStages.length;
  renderSolutionMoves(done ? -1 : prevIdx);
  if (done) {
    $('solve-status').textContent = '풀이 완료 (' + (solutionSource || 'beginner') + ')';
  } else {
    const next = getExpectedSolutionMove();
    if (next) $('solve-status').textContent = '다음 풀이 수: ' + moveLabel(next) + ' (' + (MOVE_DESCRIPTIONS[next] || next) + ')';
  }
}

function syncAfterLogicalMove(move, source = 'user') {
  if (source !== 'solver') invalidateSolution();
  CubeCore.apply(cubeState, move, source);
  updateCubeBadge();
  saveStateDebounced();
}

function resetAllLogical() {
  invalidateSolution();
  CubeCore.reset(cubeState);
  updateCubeBadge();
}

function loadCase() {
  manualDirty = false;
  cubeRenderer.buildCube();
  resetAllLogical();
  if (currentLesson.fromCase !== false) {
    const setup = [...currentLesson.moves].reverse().map(invertMove);
    setup.forEach((m) => {
      cubeRenderer.applyMoveVisual(m);
      CubeCore.apply(cubeState, m, 'setup');
    });
  }
  updateCubeBadge();
  renderLesson();
  setSeqCheckMsg('');
  setOverlayStatus('준비됨', false);
}

// =========================================================================
// 4. Lesson / UI
// =========================================================================
function getLessonMoves(lesson) {
  return lesson.moves.map(normalizeMove).filter(Boolean);
}

function setSeqCheckMsg(text, type = 'info') {
  const el = $('seq-check-msg');
  if (!el) return;
  if (!text) {
    el.textContent = '';
    el.className = 'text-[10px] mt-1.5 text-slate-400 hidden';
    return;
  }
  const cls = type === 'error' ? 'text-rose-300' : (type === 'ok' ? 'text-emerald-300' : 'text-slate-300');
  el.textContent = text;
  el.className = 'text-[10px] mt-1.5 ' + cls;
}

function handleLearnSequenceInput(move) {
  if (cubeRenderer.isAnimating) return;
  stopPlayback();
  const moves = getLessonMoves(currentLesson);
  if (!moves.length) {
    setSeqCheckMsg('이 레슨에는 확인할 동작 순서가 없습니다.', 'error');
    return;
  }
  if (currentStep >= moves.length) {
    setSeqCheckMsg('이미 마지막 단계까지 완료했습니다. 초기화를 눌러 다시 시작하세요.', 'info');
    return;
  }
  if (manualDirty || currentStep >= moves.length) { currentStep = 0; loadCase(); }
  const expected = moves[currentStep];
  if (normalizeMove(move) !== normalizeMove(expected)) {
    setSeqCheckMsg(`오류: 현재 ${currentStep + 1}단계는 ${moveLabel(expected)} (${MOVE_DESCRIPTIONS[expected] || expected}) 입니다. 입력: ${moveLabel(move)}`, 'error');
    setOverlayStatus('입력 불일치', false);
    return;
  }
  const idx = currentStep;
  renderSequence(idx);
  renderExplain(idx);
  cubeRenderer.animateMove(move, () => {
    syncAfterLogicalMove(move, 'lesson');
    currentStep++;
    renderSequence(-1);
    renderExplain(currentStep - 1);
    if (currentStep >= moves.length) {
      setSeqCheckMsg('모든 동작 순서를 정확히 입력했습니다.', 'ok');
      setOverlayStatus('순서 완료', false);
    } else {
      setSeqCheckMsg(`정답: ${moveLabel(move)} (${currentStep}/${moves.length})`, 'ok');
      setOverlayStatus('정답', false);
    }
    saveStateDebounced();
  }, move);
}

function renderLesson() {
  $('stage-title').textContent = `${currentLesson.stage} · ${currentLesson.title.replace(/^[^·]+·\s*/, '')}`;
  $('stage-goal').textContent = `목표: ${currentLesson.goal}`;
  $('stage-precondition').textContent = currentLesson.pre || '';
  $('case-badge').textContent = currentLesson.fromCase === false ? '실전 적용' : '사례 학습';
  $('overlay-title').textContent = currentLesson.title;
  $('overlay-tip').textContent = currentLesson.tip;
  $('stage-progress').textContent = `${LESSONS[currentCourse].findIndex((l) => l.id === currentLesson.id) + 1} / ${LESSONS[currentCourse].length}`;
  renderSequence(-1);
  renderExplain(-1);
  cubeRenderer.clearStaticHighlight();
}

function renderSequence(activeIdx = -1) {
  const moves = getLessonMoves(currentLesson);
  $('step-counter').textContent = `${currentStep} / ${moves.length} 단계`;
  const chips = $('sequence-chips');
  chips.innerHTML = '';
  moves.forEach((move, idx) => {
    const chip = document.createElement('span');
    let cls = 'px-2 py-1 rounded-md border font-mono text-xs font-bold transition-all duration-150 ';
    if (idx === activeIdx) cls += 'move-chip-active';
    else if (idx < currentStep) cls += 'move-chip-done';
    else cls += 'bg-slate-900 text-slate-200 border-slate-700';
    chip.className = cls;
    chip.textContent = moveLabel(move);
    const ko = document.createElement('small');
    ko.textContent = MOVE_DESCRIPTIONS[move] || '';
    ko.className = 'block font-sans font-normal text-[10px]';
    chip.appendChild(ko);
    chip.title = (currentLesson.explains && currentLesson.explains[move])
      ? `${MOVE_DESCRIPTIONS[move]} — ${currentLesson.explains[move]}`
      : (MOVE_DESCRIPTIONS[move] || move);
    chips.appendChild(chip);
  });
  $('btn-prev').disabled = currentStep === 0;
  $('btn-next').disabled = currentStep >= moves.length;
  const hi = activeIdx >= 0 ? moves[activeIdx] : moves[currentStep];
  if (hi) cubeRenderer.showStaticHighlight(hi);
  else cubeRenderer.clearStaticHighlight();
}

function renderExplain(idx) {
  const moves = getLessonMoves(currentLesson);
  if (idx < 0 || idx >= moves.length) {
    $('explain-move').textContent = '-';
    $('explain-text').textContent = `이 단계의 핵심: ${currentLesson.tip}`;
    $('explain-extra').textContent = `흔한 실수: ${currentLesson.common}\n반복 조건: ${currentLesson.repeat}`;
    return;
  }
  const move = moves[idx];
  const why = (currentLesson.explains && (currentLesson.explains[move] || currentLesson.explains[move[0]]))
    || '이 동작은 현재 단계의 알고리즘 일부입니다.';
  $('explain-move').textContent = move;
  $('explain-text').textContent =
`현재 동작: ${move}
의미: ${MOVE_DESCRIPTIONS[move] || move}
회전 면: ${move[0]}면
방향/각도: ${moveDirKorean(move)} / ${move.endsWith('2') ? '180°' : '90°'}

왜 이 동작을 하나요?
- ${why}

다음에 기대되는 변화:
- 알고리즘의 다음 상태로 진행되며, 단계 목표(${currentLesson.title})에 가까워집니다.`;
  $('explain-extra').textContent = `흔한 실수: ${currentLesson.common}\n반복 조건: ${currentLesson.repeat}`;
}

function populateStages() {
  const sel = $('stage-select');
  sel.innerHTML = '';
  LESSONS[currentCourse].forEach((l, i) => {
    const opt = document.createElement('option');
    opt.value = l.id;
    opt.textContent = `${i + 1}. ${l.title}`;
    sel.appendChild(opt);
  });
  sel.value = currentLesson.id;
}

function selectLesson(id) {
  const found = LESSONS[currentCourse].find((l) => l.id === id);
  if (!found) return;
  stopPlayback();
  stopAuto();
  currentLesson = found;
  currentStep = 0;
  solutionQueue = [];
  solutionIndex = 0;
  loadCase();
  renderLesson();
}

function setCourse(course) {
  currentCourse = course;
  currentLesson = LESSONS[course][0];
  populateStages();
  selectLesson(currentLesson.id);
  saveStateDebounced();
}

// =========================================================================
// 5. Playback
// =========================================================================
function stopPlayback() {
  isPlaying = false;
  clearTimeout(playTimer);
  updatePlayBtnUI();
}

function updatePlayBtnUI() {
  $('btn-play').textContent = isPlaying ? '일시정지' : '재생';
}

function playNextStep() {
  if (!isPlaying) return;
  const moves = getLessonMoves(currentLesson);
  if (currentStep >= moves.length) {
    stopPlayback();
    setOverlayStatus('재생 완료', false);
    return;
  }
  const idx = currentStep;
  const move = moves[idx];
  renderSequence(idx);
  renderExplain(idx);
  cubeRenderer.animateMove(move, () => {
    syncAfterLogicalMove(move, 'lesson');
    currentStep++;
    renderSequence(-1);
    renderExplain(currentStep - 1);
    if (isPlaying) playTimer = setTimeout(playNextStep, 220 / animationSpeed);
  }, move);
}

// =========================================================================
// 6. Practice
// =========================================================================
function resetScore(active) { moveCount = 0; endedAt = null; scored = active; }
function countMove() { if (!scored || endedAt !== null) return; moveCount++; }
function moveShortDesc(m) { return (MOVE_DESCRIPTIONS[m] || m).replace(/\s*\([^)]*\)/g, '').trim(); }

function renderMoveLists() {
  const rest = [...cubeState.history].reverse().map(invertMove);
  let restFiltered = [...rest];
  for (const m of restored) {
    const idx = restFiltered.indexOf(m);
    if (idx !== -1) restFiltered.splice(idx, 1);
  }
  const list = $('restore-list');
  let current = null;
  const combined = restored.concat(restFiltered);
  list.replaceChildren(...combined.map((m, i) => {
    const li = document.createElement('li');
    const done = i < restored.length;
    const isNext = i === restored.length;
    li.className = 'flex items-center gap-1 px-1 py-1 rounded border min-w-0 ' + (done ? 'text-slate-500' : (isNext ? 'text-white' : 'text-slate-200'));
    li.style.borderColor = isNext ? '#38bdf8' : '#1e293b';
    li.style.background = isNext ? '#0369a1' : (done ? 'rgba(2,6,23,.35)' : 'rgba(15,23,42,.5)');
    li.title = `${i + 1}. ${moveLabel(m)} ${MOVE_DESCRIPTIONS[m] || m}${done ? ' (완료)' : ''}`;
    if (isNext) current = li;
    const no = document.createElement('span');
    no.className = 'restore-no font-mono shrink-0 text-right';
    no.style.opacity = '.75';
    no.textContent = String(i + 1);
    const sym = document.createElement('span');
    sym.className = 'restore-sym font-mono font-bold shrink-0';
    sym.textContent = moveLabel(m);
    const desc = document.createElement('span');
    desc.className = 'restore-desc min-w-0';
    desc.textContent = moveShortDesc(m);
    li.append(no, sym, desc);
    if (done) {
      const chk = document.createElement('span');
      chk.className = 'restore-chk shrink-0 ml-auto';
      chk.style.color = '#34d399';
      chk.textContent = '✓';
      li.append(chk);
    }
    return li;
  }));
  if (current) list.scrollTop = Math.max(0, current.offsetTop - list.offsetTop - list.clientHeight / 2);
}

function updatePractice() {
  renderMoveLists();
  $('btn-auto-beginner').textContent = autoOn ? '일시정지' : '역순 자동 되돌리기';
  $('btn-auto-beginner').disabled = cubeState.history.length === 0 && !solutionQueue.length;
  $('btn-undo').disabled = cubeState.history.length === 0;
  updateCubeBadge();
}

function rememberUserMove(move) {
  restored.push(move);
  updatePractice();
}

function practiceTurn(move, done) {
  const expected = getExpectedSolutionMove();
  if (expected) {
    const normalized = normalizeMove(move);
    if (normalized !== expected) {
      noteSolutionMismatch(move);
      return;
    }
    cubeRenderer.animateMove(move, () => {
      applyMoveToFaces(cubeState.faces, move); // history에는 추가하지 않음 (정석 이력만 유지)
      rememberUserMove(move);
      updateCubeBadge();
      advanceFollowedSolutionMove();
      updatePractice();
      saveStateDebounced();
      if (done) done();
    }, move);
    return;
  }
  cubeRenderer.animateMove(move, () => {
    invalidateSolution();
    applyMoveToFaces(cubeState.faces, move); // history에는 추가하지 않음 (정석 이력만 유지)
    rememberUserMove(move);
    updateCubeBadge();
    updatePractice();
    saveStateDebounced();
    if (done) done();
  }, move);
}

function stopAuto() { autoOn = false; clearTimeout(autoTimer); updatePractice(); }

function undoOne(done) {
  if (cubeRenderer.isAnimating || cubeState.history.length === 0) return;
  const last = cubeState.history[cubeState.history.length - 1];
  const undo = invertMove(last);
  invalidateSolution();
  cubeRenderer.animateMove(undo, () => {
    cubeState.history.pop();
    cubeState.moveCount = Math.max(0, cubeState.moveCount - 1);
    applyMoveToFaces(cubeState.faces, undo);
    restored.push(undo);
    updateCubeBadge();
    updatePractice();
    saveStateDebounced();
    if (done) done();
  }, undo);
}

function autoStep() {
  if (!autoOn) return;
  if (cubeState.history.length === 0) { stopAuto(); setOverlayStatus('되돌리기 완료', false); return; }
  if (cubeRenderer.isAnimating) { autoTimer = setTimeout(autoStep, 100); return; }
  undoOne(() => { autoTimer = setTimeout(autoStep, 150 / animationSpeed); });
}

function scramble() {
  stopAuto();
  stopPlayback();
  cubeRenderer.buildCube();
  resetAllLogical();
  const faces = ['R', 'L', 'U', 'D', 'F', 'B'];
  let prev = '';
  scrambled = [];
  restored = [];
  while (scrambled.length < 20) {
    const face = faces[Math.floor(Math.random() * 6)];
    if (face === prev) continue;
    prev = face;
    scrambled.push(face + ['', "'", '2'][Math.floor(Math.random() * 3)]);
  }
  scrambled.forEach((m) => {
    cubeRenderer.applyMoveVisual(m);
    CubeCore.apply(cubeState, m, 'scramble');
  });
  resetScore(true);
  updatePractice();
  renderMoveLists();
  setOverlayStatus('섞기 완료', false);
  saveStateDebounced();
}

// =========================================================================
// 7. Solution Display & Playback
// =========================================================================
function setSolution(moves, source, note, stages = null) {
  solutionQueue = (moves || []).slice();
  solutionIndex = 0;
  solutionSource = source;
  collapsedSolveStages.clear();
  _lastAutoCollapseActiveKey = undefined;
  solutionStages = Array.isArray(stages)
    ? stages.map((st, i) => ({
        id: st.id || 's' + (i + 1),
        name: st.name || '단계 ' + (i + 1),
        goal: st.goal || '',
        moves: Array.isArray(st.moves) ? st.moves.slice() : [],
        ok: st.ok !== false,
        note: st.note || '',
      }))
    : [];
  activeSolveStage = 0;
  $('solve-status').textContent = note || '';
  $('solve-stage-info').textContent = solutionStages.length
    ? '단계별 풀이 ' + solutionStages.length + '개 단계'
    : (moves && moves.length ? '단계 정보 없음 (전체 수열만 표시)' : '');
  if ($('solve-explain')) $('solve-explain').textContent = '';
  renderSolutionMoves(-1);
}

function flatStageRanges() {
  const ranges = [];
  let pos = 0;
  for (let i = 0; i < solutionStages.length; i++) {
    const len = Math.min((solutionStages[i].moves || []).length, Math.max(0, solutionQueue.length - pos));
    ranges.push({ idx: i, start: pos, end: pos + len });
    pos += len;
  }
  if (pos < solutionQueue.length) ranges.push({ idx: solutionStages.length, start: pos, end: solutionQueue.length, tail: true });
  return ranges;
}

function stageForIndex(moveIndex) {
  const ranges = flatStageRanges();
  for (const r of ranges) { if (moveIndex >= r.start && moveIndex < r.end) return r; }
  return ranges[ranges.length - 1] || { idx: 0, start: 0, end: solutionQueue.length };
}

function renderSolutionMoves(highlightIndex = -1) {
  const host = $('solve-moves');
  const autoWrap = $('solve-auto-collapse-wrap');
  if (autoWrap) autoWrap.hidden = !(solutionQueue.length && solutionStages.length);
  if (!solutionQueue.length) {
    host.innerHTML = '<div class="text-slate-500">풀이 수열이 없습니다.</div>';
    return;
  }
  if (!solutionStages.length) {
    host.onclick = (ev) => {
      const el = ev.target && ev.target.closest ? ev.target.closest('.move-chip-click') : null;
      if (!el) return;
      const idx = Number(el.dataset.moveIdx);
      const m = solutionQueue[idx];
      if (m) {
        try {
          if (mode === 'solve') {
            renderSolveExplain(m, '풀이 수열 ' + (idx + 1) + '번째 동작');
          } else {
            renderExplainForMove(m, '풀이 수열 ' + (idx + 1) + '번째 동작');
          }
          $('solve-status').textContent = '미리보기: ' + (idx + 1) + '번째 ' + moveLabel(m) + ' (' + (MOVE_DESCRIPTIONS[m] || m) + ')';
        } catch (_e) {}
      }
    };
    host.innerHTML =
      '<div class="mb-1 text-slate-400">총 ' + solutionQueue.length + '수</div>' +
      '<div class="font-mono break-words leading-6">' +
      solutionQueue.map((m, i) => {
        const cls = i === highlightIndex ? 'move-chip-active' : (i < highlightIndex ? 'move-chip-done' : 'bg-slate-900 text-slate-300 border-slate-700');
        return '<span data-move-idx="' + i + '" class="move-chip-click inline-block px-1.5 py-0.5 mr-1 mb-1 rounded border text-[10px] cursor-pointer ' + cls + '">' + m + '</span>';
      }).join('') +
      '</div>';
    return;
  }
  host.onclick = null;
  const ranges = flatStageRanges();
  host.innerHTML = '';
  const total = document.createElement('div');
  total.className = 'text-slate-400 mb-1';
  total.textContent = '총 ' + solutionQueue.length + '수 · ' + solutionStages.length + '단계 (단계 제목을 클릭해 접기/펼치기)';
  host.appendChild(total);
  const highlightedRange = highlightIndex >= 0 ? (ranges.find((x) => highlightIndex >= x.start && highlightIndex < x.end) || null) : null;
  const activeIdx = highlightedRange ? (highlightedRange.tail ? solutionStages.length : highlightedRange.idx) : activeSolveStage;
  const activeStageKey = activeIdx < solutionStages.length ? String(activeIdx) : null;
  if (autoCollapseSolveStages && activeStageKey !== _lastAutoCollapseActiveKey) {
    collapsedSolveStages.clear();
    for (const r of ranges) {
      const key = r.tail ? 'tail' : String(r.idx);
      if (key !== activeStageKey) collapsedSolveStages.add(key);
    }
    _lastAutoCollapseActiveKey = activeStageKey;
  } else if (!autoCollapseSolveStages) {
    _lastAutoCollapseActiveKey = undefined;
  }
  ranges.forEach((r) => {
    const st = r.tail ? { name: '기타/남은 수열', goal: '단계 분류에 포함되지 않은 수열', ok: true } : solutionStages[r.idx];
    const stageKey = r.tail ? 'tail' : String(r.idx);
    const collapsed = collapsedSolveStages.has(stageKey);
    const wrap = document.createElement('div');
    wrap.className = 'border border-slate-700/70 rounded-md p-2 bg-slate-950/30';
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'collapse-head';
    head.title = '단계 접기/펼치기';
    head.setAttribute('aria-expanded', String(!collapsed));
    const title = document.createElement('div');
    title.className = 'text-[11px] font-semibold ' + (st.ok === false ? 'text-rose-300' : 'text-slate-200');
    title.textContent = st.name + ' (' + (r.end - r.start) + '수)';
    const badge = document.createElement('span');
    const active = !r.tail && r.idx === activeIdx && activeIdx < solutionStages.length;
    const done = !r.tail && !active && (r.idx < activeIdx || activeIdx >= solutionStages.length);
    badge.className =
      'text-[10px] px-1.5 py-0.5 rounded border ' +
      (active ? 'border-amber-400/60 text-amber-200 bg-amber-500/10'
        : (done ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10' : 'border-slate-700 text-slate-500'));
    badge.textContent = active ? '현재' : (st.ok === false ? '실패' : (done ? '완료' : '대기'));
    const icon = document.createElement('span');
    icon.className = 'text-[10px] text-slate-400';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = collapsed ? '▸' : '▾';
    const meta = document.createElement('span');
    meta.style.cssText = 'display:flex;align-items:center;gap:6px;flex-shrink:0';
    meta.append(badge, icon);
    head.append(title, meta);
    const body = document.createElement('div');
    body.id = 'solve-stage-body-' + stageKey;
    body.className = 'mt-1';
    body.hidden = collapsed;
    head.setAttribute('aria-controls', body.id);
    head.addEventListener('click', () => {
      const nowCollapsed = !collapsedSolveStages.has(stageKey);
      if (nowCollapsed) collapsedSolveStages.add(stageKey); else collapsedSolveStages.delete(stageKey);
      body.hidden = nowCollapsed;
      icon.textContent = nowCollapsed ? '▸' : '▾';
      head.setAttribute('aria-expanded', String(!nowCollapsed));
    });
    const goal = document.createElement('div');
    goal.className = 'text-[10px] text-slate-400 mb-1';
    goal.textContent = st.goal || '';
    const chips = document.createElement('div');
    chips.className = 'font-mono break-words leading-6';
    for (let i = r.start; i < r.end; i++) {
      const m = solutionQueue[i];
      if (m === undefined) continue;
      const sp = document.createElement('span');
      const cls = i === highlightIndex ? 'move-chip-active' : (i < highlightIndex ? 'move-chip-done' : 'bg-slate-900 text-slate-300 border-slate-700');
      sp.className = 'inline-block px-1.5 py-0.5 mr-1 mb-1 rounded border text-[10px] ' + cls;
      sp.textContent = moveLabel(m);
      sp.dataset.moveIdx = String(i);
      sp.classList.add('move-chip-click', 'cursor-pointer');
      sp.title = (MOVE_DESCRIPTIONS[m] || m) + ' (클릭해서 설명 보기)';
      sp.addEventListener('click', () => {
        try {
          renderExplainForMove(m, '풀이 수열 ' + (i + 1) + '번째 동작');
          $('solve-status').textContent = '미리보기: ' + (i + 1) + '번째 ' + moveLabel(m) + ' (' + (MOVE_DESCRIPTIONS[m] || m) + ')';
        } catch (_e) {}
      });
      chips.appendChild(sp);
    }
    if (r.end === r.start) {
      const none = document.createElement('span');
      none.className = 'text-slate-500';
      none.textContent = '(수열 없음)';
      chips.appendChild(none);
    }
    if (st.goal) body.appendChild(goal);
    body.appendChild(chips);
    wrap.appendChild(head);
    wrap.appendChild(body);
    host.appendChild(wrap);
  });
  const activeChip = host.querySelector('.move-chip-active');
  if (activeChip) activeChip.scrollIntoView({ block: 'nearest' });
}

async function playSolutionRange(endExclusive, label) {
  if (!solutionQueue.length) {
    $('solve-status').textContent = '재생할 풀이가 없습니다. 먼저 "초보자 풀이 생성" 또는 "Kociemba 요청"을 눌러주세요.';
    return;
  }
  if (cubeRenderer.isAnimating) {
    $('solve-status').textContent = '애니메이션 진행 중입니다. 잠시 후 다시 시도하세요.';
    return;
  }
  stopPlayback();
  stopAuto();
  isPlaying = true;
  updatePlayBtnUI();
  let stageStopped = false;
  try {
    while (isPlaying && solutionIndex < Math.min(endExclusive, solutionQueue.length)) {
      if (cubeRenderer.isAnimating) { await new Promise((r) => setTimeout(r, 60)); continue; }
      const mv = solutionQueue[solutionIndex++];
      renderSolveExplain(mv, '자동 풀이(' + solutionSource + ') ' + solutionIndex + '/' + solutionQueue.length);
      renderSolutionMoves(solutionIndex - 1);
      const rg = stageForIndex(solutionIndex - 1);
      const st = solutionStages[rg.idx];
      if (st) $('solve-stage-info').textContent = '현재 단계: ' + st.name + ' (' + (solutionIndex - rg.start) + '/' + (rg.end - rg.start) + ')';
      const played = await new Promise((resolve) => {
        const ok = cubeRenderer.animateMove(mv, () => { syncAfterLogicalMove(mv, 'solver'); updatePractice(); resolve(true); }, mv);
        if (!ok) { syncAfterLogicalMove(mv, 'solver'); updatePractice(); resolve(false); }
      });
      await new Promise((r) => setTimeout(r, (played ? 180 : 40) / animationSpeed));
      if (solutionIndex < solutionQueue.length && solutionStages.length && $('chk-stage-stop') && $('chk-stage-stop').checked) {
        const curRg = stageForIndex(solutionIndex - 1);
        if (solutionIndex >= curRg.end) {
          const nextSt = solutionStages[curRg.idx + 1];
          activeSolveStage = curRg.idx + 1;
          $('solve-stage-info').textContent = (solutionStages[curRg.idx] ? solutionStages[curRg.idx].name : '단계') + ' 완료' + (nextSt ? ' · 다음: ' + nextSt.name : '');
          $('solve-status').textContent = '단계 완료 (' + solutionIndex + '/' + solutionQueue.length + ') · "현재 단계 재생"으로 다음 단계를 진행하세요.';
          renderSolutionMoves(-1);
          stageStopped = true;
          isPlaying = false;
          break;
        }
      }
    }
    const allDoneNow = solutionIndex >= solutionQueue.length && CubeCore.isSolved(cubeState);
    if (allDoneNow && solutionStages.length) activeSolveStage = solutionStages.length;
    renderSolutionMoves(allDoneNow ? -1 : solutionIndex - 1);
    if (solutionIndex >= solutionQueue.length) {
      const done = CubeCore.isSolved(cubeState);
      $('solve-status').textContent = done ? ('풀이 완료 (' + solutionSource + ')') : ('풀이 재생 종료 (' + solutionSource + ') - 아직 미완성 상태입니다.');
      if (done) { cubeState.history = []; cubeState.moveCount = 0; scrambled = []; restored = []; }
    } else if (!stageStopped) {
      $('solve-status').textContent = (label || '재생 일시 정지') + ' (' + solutionIndex + '/' + solutionQueue.length + ')';
    }
  } finally {
    isPlaying = false;
    updatePlayBtnUI();
  }
}

async function playSolution() {
  return playSolutionRange(solutionQueue.length, '정지됨');
}

async function playCurrentStage() {
  if (!solutionStages.length) return playSolution();
  const ranges = flatStageRanges();
  let r = ranges.find((x) => solutionIndex >= x.start && solutionIndex < x.end);
  if (!r) r = ranges.find((x) => x.idx === activeSolveStage) || ranges[0];
  activeSolveStage = r.idx;
  $('solve-status').textContent = '선택한 단계 재생 중...';
  await playSolutionRange(r.end, '단계 재생 완료');
}

function fillExplainPanel(move, contextTitle) {
  $('explain-move').textContent = move;
  $('explain-text').textContent =
    '현재 동작: ' + move + '\n' +
    '의미: ' + (MOVE_DESCRIPTIONS[move] || move) + '\n' +
    '회전 면: ' + move[0] + '면\n' +
    '방향/각도: ' + moveDirKorean(move) + ' / ' + (move.endsWith('2') ? '180°' : '90°') + '\n\n' +
    '왜 이 동작을 하나요?\n- ' + contextTitle + '\n\n' +
    '다음에 기대되는 변화:\n- 해당 풀이 수열의 다음 상태로 진행됩니다.';
  $('explain-extra').textContent = '풀이 재생 중에는 현재 동작이 무엇을 의미하는지 중심으로 표시됩니다.';
}

function renderExplainForMove(move, contextTitle) {
  showPanel('learn');
  fillExplainPanel(move, contextTitle);
}

function renderSolveExplain(move, contextTitle) {
  fillExplainPanel(move, contextTitle);
  const el = $('solve-explain');
  if (el) el.textContent = '현재 동작: ' + move + ' · ' + (MOVE_DESCRIPTIONS[move] || move) + ' [' + moveDirKorean(move) + ']';
}

function syncActiveStageWithAnalysis(st) {
  if (!solutionStages.length) return;
  const idx = st.id === 'done' ? solutionStages.length : solutionStages.findIndex((x) => x.id === st.id);
  if (idx >= 0) { activeSolveStage = idx; renderSolutionMoves(-1); }
}

let _beginnerSolveSeq = 0;
async function generateBeginnerSolution(options = {}) {
  const runSeq = ++_beginnerSolveSeq;
  const target = CubeCore.cloneState(cubeState);
  const st = analyzeStage(target);
  $('solve-status').textContent = '상태 분석: ' + st.label + ' (' + st.progress + ') · 초보자 풀이 계산 중...';
  await new Promise((r) => setTimeout(r, 20));
  try {
    const res = await solverApi.solveByBeginnerState(target);
    if (runSeq !== _beginnerSolveSeq) return;
    const moves = (res && res.moves) || [];
    const stages = (res && res.stages) || [];
    setSolution(moves, res ? res.source : 'beginner', st.label + ' 기준 · ' + ((res && res.note) || ''), stages);
    syncActiveStageWithAnalysis(st);
    if (options.trigger === 'load') {
      $('color-input-status').textContent = 'JSON 파일에서 큐브 상태를 불러와 초보자 풀이를 자동으로 생성했습니다.';
    }
  } catch (e) {
    if (runSeq !== _beginnerSolveSeq) return;
    $('solve-status').textContent = '초보자 풀이 계산 실패: ' + (e && e.message ? e.message : e);
    if (options.trigger === 'load') {
      $('color-input-status').textContent = 'JSON 파일에서 불러왔지만 초보자 풀이 자동 생성에 실패했습니다: ' + (e && e.message ? e.message : e);
    }
  }
}

// =========================================================================
// 8. Storage / Stats / Self-Test
// =========================================================================
let saveTimer = null;
function saveStateDebounced() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 250); }

function buildStatePayload() {
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    settings: { animationSpeed },
    learning: { course: currentCourse, lessonId: currentLesson.id },
    practice: { faces: cubeState.faces, history: cubeState.history, scrambled, moveCount: cubeState.moveCount },
    stats,
  };
}

function downloadStateJSON(payload = buildStatePayload()) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = STATE_JSON_FILENAME;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveState() {
  try {
    const payload = buildStatePayload();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    $('storage-status').textContent = '저장됨: ' + new Date().toLocaleTimeString();
  } catch (e) {
    $('storage-status').textContent = '저장 실패: ' + e.message;
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (p.settings && typeof p.settings.animationSpeed === 'number') {
      animationSpeed = p.settings.animationSpeed;
      $('speed-slider').value = String(animationSpeed);
      $('speed-value').textContent = animationSpeed.toFixed(1) + 'x';
    }
    if (p.learning && p.learning.course && LESSONS[p.learning.course]) currentCourse = p.learning.course;
    if (p.learning && p.learning.lessonId) {
      const found = LESSONS[currentCourse].find((l) => l.id === p.learning.lessonId);
      if (found) currentLesson = found;
    }
    if (p.practice && p.practice.faces) {
      const v = validateFaces(p.practice.faces);
      if (v.ok) {
        cubeState.faces = p.practice.faces;
        cubeState.history = Array.isArray(p.practice.history) ? p.practice.history.filter(normalizeMove) : [];
        cubeState.moveCount = p.practice.moveCount || cubeState.history.length;
        scrambled = Array.isArray(p.practice.scrambled) ? p.practice.scrambled : [];
      }
    }
    if (p.stats) Object.assign(stats, p.stats);
    $('storage-status').textContent = '저장된 상태를 불러왔습니다.';
  } catch (e) {
    $('storage-status').textContent = '저장 데이터 로드 실패: ' + e.message;
  }
}

function exportState() {
  const data = localStorage.getItem(STORAGE_KEY) || JSON.stringify({ version: 1, cube: cubeState, stats });
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = STATE_JSON_FILENAME;
  a.click();
  URL.revokeObjectURL(a.href);
}

function importState(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const p = JSON.parse(String(reader.result));
      if (p.practice && p.practice.faces) {
        const v = validateFaces(p.practice.faces);
        if (!v.ok) throw new Error(v.errors.join(' / '));
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
      loadState();
      rebuildVisualFromLogical();
      renderLesson();
      updatePractice();
      renderStats();
      $('storage-status').textContent = '가져오기 완료';
    } catch (e) {
      $('storage-status').textContent = '가져오기 실패: ' + e.message;
    }
  };
  reader.readAsText(file);
}

function applyLoadedStateJSON(text) {
  const p = JSON.parse(String(text));
  let faces = p && p.practice && p.practice.faces;
  let payload = p;
  if (!faces && p && p.cube && p.cube.faces) {
    faces = p.cube.faces;
    payload = {
      version: p.version || 1,
      savedAt: p.savedAt || new Date().toISOString(),
      practice: { faces, history: Array.isArray(p.cube.history) ? p.cube.history : [], moveCount: p.cube.moveCount || 0, scrambled: [] },
      stats: p.stats,
    };
  }
  if (!faces) throw new Error('JSON 파일에 큐브 면 데이터(practice.faces)가 없습니다.');
  const v = validateFaces(faces);
  if (!v.ok) throw new Error(v.errors.join(' / '));
  stopPlayback();
  stopAuto();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  loadState();
  solutionQueue = [];
  solutionIndex = 0;
  solutionStages = [];
  activeSolveStage = 0;
  rebuildVisualFromLogical();
  renderLesson();
  updatePractice();
  renderStats();
  renderSolutionMoves(-1);
  colorInputApi.loadFaces(cubeState.faces);
}

function rebuildVisualFromLogical() {
  cubeRenderer.buildCubeFromFaces(cubeState.faces);
  updateCubeBadge();
}

function renderStats() {
  const lines = [
    `총 완료 횟수: ${stats.totalSolves}`,
    `최고 기록: ${stats.bestTimeMs == null ? '-' : (stats.bestTimeMs / 1000).toFixed(1) + '초'}`,
    `평균 기록: ${stats.avgTimeMs == null ? '-' : (stats.avgTimeMs / 1000).toFixed(1) + '초'}`,
    `누적 이동 수: ${stats.totalMoves}`,
    `현재 논리 이동 수: ${cubeState.moveCount}`,
    `코어 자가진단: ${stats.selfTest || '미실행'}`,
  ];
  $('stats-box').innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
}

function selfTest() {
  const results = [];
  const t1 = CubeCore.create(); ['R', 'R', 'R', 'R'].forEach((m) => CubeCore.apply(t1, m)); results.push(['R4 복원', CubeCore.isSolved(t1)]);
  const t2 = CubeCore.create(); ['U', 'U', 'U', 'U'].forEach((m) => CubeCore.apply(t2, m)); results.push(['U4 복원', CubeCore.isSolved(t2)]);
  const t3 = CubeCore.create(); ['R', "R'"].forEach((m) => CubeCore.apply(t3, m)); results.push(["R R' 복원", CubeCore.isSolved(t3)]);
  const t4 = CubeCore.create(); ['R2', 'R2'].forEach((m) => CubeCore.apply(t4, m)); results.push(['R2 R2 복원', CubeCore.isSolved(t4)]);
  const t5 = CubeCore.create();
  const seq = [];
  const faces = ['R', 'U', 'F', 'L', 'D', 'B'];
  for (let i = 0; i < 25; i++) seq.push(faces[i % 6] + ['', "'", '2'][i % 3]);
  seq.forEach((m) => CubeCore.apply(t5, m));
  const inv = [...seq].reverse().map(invertMove);
  inv.forEach((m) => CubeCore.apply(t5, m));
  results.push(['25수 섞기+역수열 복원', CubeCore.isSolved(t5)]);
  const ok = results.every((r) => r[1]);
  stats.selfTest = (ok ? '통과' : '실패') + ' (' + results.map((r) => `${r[0]}:${r[1] ? 'OK' : 'NG'}`).join(', ') + ')';
  renderStats();
  saveStateDebounced();
  $('storage-status').textContent = '자가진단 ' + (ok ? '통과' : '실패');
  return ok;
}

// =========================================================================
// 9. UI Wiring
// =========================================================================
/** 우측 패널 탭을 전환하고 각 탭의 UI 상태/도움말 버튼을 동기화한다. */
function showPanel(tab) {
  const tabChanged = mode !== tab;
  mode = tab;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  $('panel-learn').hidden = tab !== 'learn';
  $('panel-practice').hidden = tab !== 'practice';
  $('panel-solve').hidden = tab !== 'solve';
  $('panel-stats').hidden = tab !== 'stats';
  $('manual-rotate-card').hidden = true;
  if (tab === 'practice') updatePractice();
  if (tab === 'stats') renderStats();
  setOverlayStatus('대기 중', false);
  helpApi.updateHelpButton(tab, tabChanged);
  if (helpApi.helpOpen) helpApi.renderHelpModal(tab);
}

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => {
  stopPlayback();
  stopAuto();
  showPanel(btn.dataset.tab);
  if (btn.dataset.tab === 'learn') { renderLesson(); setOverlayStatus('학습 모드', false); }
  if (btn.dataset.tab === 'practice') { $('overlay-title').textContent = '자유 연습'; $('overlay-tip').textContent = '섞기 후 직접 돌리거나 역순 되돌리기를 사용하세요. 논리 상태와 3D가 동기화됩니다.'; }
  if (btn.dataset.tab === 'solve') { $('overlay-title').textContent = '자동 풀이'; $('overlay-tip').textContent = '현재 큐브 상태를 분석해 풀이 수열을 생성합니다.'; }
  if (btn.dataset.tab === 'stats') { $('overlay-title').textContent = '통계/저장'; $('overlay-tip').textContent = '학습 기록과 저장 상태를 확인합니다.'; }
}));

// Course / stage
$('course-select').addEventListener('change', (e) => setCourse(e.target.value));
$('stage-select').addEventListener('change', (e) => selectLesson(e.target.value));

// Solve panel
$('btn-analyze').addEventListener('click', () => {
  const st = analyzeStage(cubeState);
  $('solve-status').textContent = '현재 상태: ' + st.label + ' (' + st.progress + ') - ' + st.detail;
  $('solve-stage-info').textContent = '추천: ' + recommendLessonId(st.id);
  syncActiveStageWithAnalysis(st);
  colorInputApi.loadFaces(cubeState.faces);
  $('color-input-status').textContent = '현재 큐브 상태를 실물 큐브 입력에 반영했습니다. (' + st.label + ')';
});
$('btn-solve-beginner').addEventListener('click', async () => { await generateBeginnerSolution(); });
$('chk-auto-collapse').addEventListener('change', (e) => {
  autoCollapseSolveStages = !!e.target.checked;
  _lastAutoCollapseActiveKey = undefined;
  if (!autoCollapseSolveStages) collapsedSolveStages.clear();
  renderSolutionMoves(-1);
});
$('btn-solve-kociemba').addEventListener('click', async () => {
  $('solve-status').textContent = 'Kociemba 풀이 요청 중...';
  const res = await solverApi.solveByKociemba(cubeState);
  setSolution(res.moves, res.source, res.note, null);
});
$('btn-solve-play').addEventListener('click', () => { playSolution(); });
$('btn-solve-stage').addEventListener('click', () => { playCurrentStage(); });
$('btn-solve-stop').addEventListener('click', () => {
  isPlaying = false;
  stopPlayback();
  stopAuto();
  $('solve-status').textContent = '정지됨';
});

// Playback
$('btn-play').addEventListener('click', () => {
  if (isPlaying) { stopPlayback(); return; }
  if (cubeRenderer.isAnimating) return;
  const moves = getLessonMoves(currentLesson);
  if (manualDirty || currentStep >= moves.length) { currentStep = 0; loadCase(); }
  isPlaying = true;
  updatePlayBtnUI();
  playNextStep();
});
$('btn-next').addEventListener('click', () => {
  stopPlayback();
  if (cubeRenderer.isAnimating) return;
  const moves = getLessonMoves(currentLesson);
  if (currentStep >= moves.length) return;
  if (manualDirty) loadCase();
  const idx = currentStep;
  const move = moves[idx];
  renderSequence(idx);
  renderExplain(idx);
  cubeRenderer.animateMove(move, () => {
    syncAfterLogicalMove(move, 'lesson');
    currentStep++;
    renderSequence(-1);
    renderExplain(currentStep - 1);
    saveStateDebounced();
  }, move);
});
$('btn-prev').addEventListener('click', () => {
  stopPlayback();
  if (cubeRenderer.isAnimating || currentStep <= 0) return;
  const prevIdx = currentStep - 1;
  const undo = invertMove(getLessonMoves(currentLesson)[prevIdx]);
  renderSequence(prevIdx);
  renderExplain(prevIdx);
  cubeRenderer.animateMove(undo, () => {
    if (cubeState.history.length && cubeState.history[cubeState.history.length - 1] === getLessonMoves(currentLesson)[prevIdx]) {
      cubeState.history.pop();
      cubeState.moveCount = Math.max(0, cubeState.moveCount - 1);
      applyMoveToFaces(cubeState.faces, undo);
    } else {
      syncAfterLogicalMove(undo, 'lesson-undo');
    }
    currentStep--;
    renderSequence(-1);
    renderExplain(Math.max(0, currentStep - 1));
    updateCubeBadge();
    saveStateDebounced();
  }, undo);
});
$('btn-reset').addEventListener('click', () => { stopPlayback(); currentStep = 0; loadCase(); });

$('btn-reset-camera').addEventListener('click', () => cubeRenderer.resetCamera());
$('tip-overlay').addEventListener('click', () => { $('tip-overlay').classList.toggle('expanded'); });
$('speed-slider').addEventListener('input', (e) => {
  animationSpeed = parseFloat(e.target.value);
  $('speed-value').textContent = animationSpeed.toFixed(1) + 'x';
  saveStateDebounced();
});
cubeRenderer.registerFaceDirElements(document.querySelectorAll('#face-direction-labels .face-dir-label'));
$('chk-face-labels').addEventListener('change', (e) => cubeRenderer.setShowFaceDirectionLabels(e.target.checked));
$('chk-seq-check').addEventListener('change', (e) => {
  seqCheckEnabled = !!e.target.checked;
  if (!seqCheckEnabled) setSeqCheckMsg('');
  else {
    const moves = getLessonMoves(currentLesson);
    if (currentStep >= moves.length) setSeqCheckMsg('이미 완료된 상태입니다. 초기화 후 다시 시도하세요.', 'info');
    else setSeqCheckMsg(`입력 확인 모드: ${currentStep + 1}단계 ${moveLabel(moves[currentStep])} 입력을 기다리는 중`, 'info');
  }
});

// Manual moves
document.querySelectorAll('.manual-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (cubeRenderer.isAnimating) return;
    const move = normalizeMove(btn.dataset.move);
    if (!move) return;
    stopPlayback();
    if (mode === 'practice') {
      stopAuto();
      countMove();
      practiceTurn(move, () => {
        if (scored && endedAt === null && CubeCore.isSolved(cubeState)) {
          endedAt = now();
          stats.totalSolves++;
          stats.totalMoves += moveCount;
          saveState();
          renderStats();
        }
        updatePractice();
      });
    } else {
      const expected = getExpectedSolutionMove();
      if (expected) {
        const normalized = normalizeMove(move);
        if (normalized !== expected) { noteSolutionMismatch(move); return; }
        cubeRenderer.animateMove(move, () => {
          applyMoveToFaces(cubeState.faces, move); // history에는 추가하지 않음
          rememberUserMove(move);
          updateCubeBadge();
          advanceFollowedSolutionMove();
          updatePractice();
        }, move);
        return;
      }
      manualDirty = true;
      currentStep = 0;
      renderSequence(-1);
      cubeRenderer.animateMove(move, () => {
        syncAfterLogicalMove(move, 'manual');
        if (mode === 'learn') renderExplainForMove(move, '수동 조작');
        updatePractice();
      }, move);
    }
  });
  const move = btn.dataset.move;
  btn.title = MOVE_DESCRIPTIONS[move] || move;
  btn.setAttribute('aria-label', MOVE_DESCRIPTIONS[move] || move);
});

// Canvas face buttons
function markLastFaceButton(btn) {
  document.querySelectorAll('.cube-face-btn.selected').forEach((el) => el.classList.remove('selected'));
  if (btn) btn.classList.add('selected');
}

function handleCanvasMove(move, btn) {
  if (btn) markLastFaceButton(btn);
  if (cubeRenderer.isAnimating) return;
  if (mode === 'learn' && seqCheckEnabled) {
    handleLearnSequenceInput(move);
    return;
  }
  practiceTurn(move);
}

const CANVAS_FACE_BINDINGS = [
  ['btn-face-l-up', "L'"], ['btn-face-l-down', 'L'], ['btn-face-l2', 'L2'],
  ['btn-face-r-up', 'R'], ['btn-face-r-down', "R'"], ['btn-face-r2', 'R2'],
  ['btn-face-u-left', 'U'], ['btn-face-u-right', "U'"], ['btn-face-u2', 'U2'],
  ['btn-face-b-up', 'B'], ['btn-face-b-down', "B'"], ['btn-face-b2', 'B2'],
  ['btn-face-f-up', "F'"], ['btn-face-f-down', 'F'], ['btn-face-f2', 'F2'],
  ['btn-face-d-left', "D'"], ['btn-face-d-right', 'D'], ['btn-face-d2', 'D2'],
];
CANVAS_FACE_BINDINGS.forEach(([id, move]) => {
  $(id).addEventListener('click', (e) => handleCanvasMove(move, e.currentTarget));
});

// Practice controls
$('btn-scramble').addEventListener('click', () => { scramble(); showPanel('practice'); });
$('btn-undo').addEventListener('click', () => { stopAuto(); undoOne(); });
$('btn-solved').addEventListener('click', () => {
  stopAuto();
  stopPlayback();
  cubeRenderer.buildCube();
  resetAllLogical();
  scrambled = [];
  restored = [];
  solutionQueue = [];
  resetScore(false);
  updatePractice();
  setOverlayStatus('완성 상태로 초기화', false);
  saveStateDebounced();
});
$('btn-auto-beginner').addEventListener('click', () => {
  if (autoOn) { stopAuto(); return; }
  autoOn = true;
  updatePractice();
  autoStep();
});

// Stats / storage
$('btn-export').addEventListener('click', exportState);
$('btn-import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) importState(f);
  e.target.value = '';
});
$('btn-reset-stats').addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  stats.totalSolves = 0;
  stats.bestTimeMs = null;
  stats.avgTimeMs = null;
  stats.totalMoves = 0;
  stats.selfTest = null;
  renderStats();
  $('storage-status').textContent = '저장 데이터를 초기화했습니다.';
});
$('btn-selftest').addEventListener('click', selfTest);

// Help modal
const helpApi = initHelp({
  $,
  LESSONS,
  getLessonMoves,
  CubeCore,
  analyzeStage,
  STORAGE_KEY,
  moveLabel,
  MOVE_DESCRIPTIONS,
  state: {
    get currentLesson() { return currentLesson; },
    get currentCourse() { return currentCourse; },
    get currentStep() { return currentStep; },
    get cubeState() { return cubeState; },
    get mode() { return mode; },
    get solutionQueue() { return solutionQueue; },
    get solutionStages() { return solutionStages; },
    get activeSolveStage() { return activeSolveStage; },
    get solutionSource() { return solutionSource; },
    get solutionIndex() { return solutionIndex; },
    get stats() { return stats; },
    get moveCount() { return moveCount; },
    get scrambled() { return scrambled; },
    get scored() { return scored; },
    get autoOn() { return autoOn; },
  },
});

// Keyboard
document.addEventListener('keydown', (e) => {
  if (!$('help-modal').hidden) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('select, input, textarea')) return;
  if (e.key === '?') { e.preventDefault(); helpApi.openHelp(mode); return; }
  const face = /^Key([RULFDB])$/.exec(e.code);
  let target = null;
  if (face) {
    const mv = face[1] + (e.shiftKey ? "'" : '');
    target = document.querySelector(`.manual-btn[data-move="${mv}"]`);
  } else if (e.code === 'Space') {
    target = mode === 'practice' ? $('btn-auto-beginner') : $('btn-play');
  } else if (e.code === 'ArrowLeft') {
    target = mode === 'practice' ? $('btn-undo') : $('btn-prev');
  } else if (e.code === 'ArrowRight' && mode !== 'practice') {
    target = $('btn-next');
  }
  if (!target) return;
  e.preventDefault();
  if (!e.repeat) target.click();
});
document.addEventListener('keyup', (e) => { if (e.code === 'Space' && e.target.matches('button')) e.preventDefault(); });

// =========================================================================
// 10. Init
// =========================================================================
/**
 * 앱 진입점 (`window.load`):
 * 1) 저장 상태 복원 → 2) 3D 렌더러 초기화 → 3) 논리/3D 동기화
 * 4) 단계 목록·레슨·연습·통계 렌더링 → 5) 코어 자가진단 실행 → 6) 렌더 루프 시작
 */
function init() {
  loadState();
  try {
    cubeRenderer.init();
  } catch (err) {
    console.error(err);
    const box = document.getElementById('fatal-error') || document.createElement('div');
    box.id = 'fatal-error';
    box.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;background:#450a0a;color:#fecaca;border:1px solid #f87171;padding:10px;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap;max-height:40vh;overflow:auto';
    box.textContent = '3D 초기화 오류:\n' + (err && err.message ? err.message : String(err)) + '\n\nUI는 표시되지만 3D 큐브는 비활성화됩니다.';
    document.body.appendChild(box);
  }
  if (cubeState.history.length > 0 || !CubeCore.isSolved(cubeState)) {
    rebuildVisualFromLogical();
  } else {
    cubeRenderer.buildCube();
    resetAllLogical();
  }
  populateStages();
  $('course-select').value = currentCourse;
  $('stage-select').value = currentLesson.id;
  renderLesson();
  updatePractice();
  renderStats();
  showPanel('learn');
  try { selfTest(); } catch (err) { stats.selfTest = '실패: ' + err.message; renderStats(); }
  try { colorInputApi.renderColorInputFaces(clone(cubeState.faces)); } catch (err) { console.error(err); }
  cubeRenderer.startLoop();
}

window.addEventListener('load', init);
