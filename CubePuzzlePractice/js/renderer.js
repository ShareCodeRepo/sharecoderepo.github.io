/**
 * renderer.js
 * -----------------------------------------------------------------------------
 * Three.js 기반 3×3 루빅스 큐브 3D 렌더러 및 회전 애니메이션 모듈.
 *
 * - 27개 큐비(`cubies`) 생성 및 논리 면 상태(`faces`)로부터 직접 3D 재구성
 * - 레이어 단위 피벗 회전 애니메이션(ease-in-out cubic) 및 시안색 회전 레이어 외곽선
 * - 학습 단계용 정적 레이어 하이라이트(주황색 외곽선)
 * - 카메라 투영 기반 면 방향 라벨(`U/D/R/L/F/B`) 오버레이 업데이트
 * - WebGL context lost / restored 및 ResizeObserver 반응형 크기 조정 처리
 */
import { normalizeMove, now } from './cube-core.js';

/** 초기/초기화 시 기본 카메라 좌표 */
const DEFAULT_CAM_POS = { x: 5.6, y: 4.6, z: 6.4 };
/** 큐비 한 변 길이 / 인접 큐비 중심 간격 */
const CUBIE_SIZE = 0.96;
const SPACING = 1.02;
/** 큐비 내부 바디 색상 (슬레이트 다크) */
const CORE_COLOR = 0x0f172a;
/** 완성 큐브의 방향별 기본 스티커 색상 (cube-core.js의 FACE_COLOR와 일치) */
const STICKER_COLORS = {
  right: 0x2563eb,
  left: 0x16a34a,
  up: 0xf8fafc,
  down: 0xfacc15,
  front: 0xef4444,
  back: 0xf97316,
};
/** 논리 색상 문자 → 3D 스티커 16진수 색상 매핑 */
const STICKER_HEX = {
  Y: 0xfacc15,
  G: 0x16a34a,
  R: 0xef4444,
  W: 0xf8fafc,
  B: 0x2563eb,
  O: 0xf97316,
};
/** 카메라 기준 가시성 판정에 사용하는 6면 법선 벡터 */
const FACE_DIR_DEFS = [
  { key: 'U', normal: [0, 1, 0] },
  { key: 'D', normal: [0, -1, 0] },
  { key: 'R', normal: [1, 0, 0] },
  { key: 'L', normal: [-1, 0, 0] },
  { key: 'F', normal: [0, 0, 1] },
  { key: 'B', normal: [0, 0, -1] },
];

/**
 * 표준 이동 기호(`R`, `U'`, `F2` 등)를 3D 회전 축(`axis`), 레이어 인덱스(`-1|1`), 회전 각도(`rad`)로 변환한다.
 * @param {string} move
 * @returns {{ axis: 'x'|'y'|'z', layer: number, angle: number } | null}
 */
export function parseMoveSpec(move) {
  const m = normalizeMove(move);
  if (!m) return null;
  const base = m[0];
  const mod = m.slice(1);
  let angle = -Math.PI / 2;
  if (mod === "'") angle = Math.PI / 2;
  else if (mod === '2') angle = -Math.PI;
  switch (base) {
    case 'R': return { axis: 'x', layer: 1, angle };
    case 'L': return { axis: 'x', layer: -1, angle: -angle };
    case 'U': return { axis: 'y', layer: 1, angle };
    case 'D': return { axis: 'y', layer: -1, angle: -angle };
    case 'F': return { axis: 'z', layer: 1, angle };
    case 'B': return { axis: 'z', layer: -1, angle: -angle };
    default: return null;
  }
}

/**
 * Three.js 큐브 렌더러 인스턴스를 생성한다.
 * 앱 상태와 느슨하게 결합하기 위해 속도 조회·오버레이 상태 표시·큰 동작 표시 콜백을 주입받는다.
 */
export function createCubeRenderer({ $, container, getAnimationSpeed, setOverlayStatus, showMoveIndicator }) {
  let scene = null;
  let camera = null;
  let renderer = null;
  let controls = null;
  let cubeRoot = null;
  let cubies = [];
  let isAnimating = false;
  let animFrameId = 0;
  let disposeOutline = () => {};
  let staticHighlight = null;
  let threeReady = false;
  let contextLost = false;
  let showFaceDirectionLabels = true;
  let materialsMap = null;
  let cubieGeo = null;

  const _faceDirEls = {};
  const _faceDirAnchor = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
  const _faceDirToCam = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;

  function clearStaticHighlight() {
    if (staticHighlight) {
      try {
        cubeRoot.remove(staticHighlight);
        staticHighlight.geometry.dispose();
        staticHighlight.material.dispose();
      } catch (_) {}
      staticHighlight = null;
    }
  }

  function showStaticHighlight(move) {
    clearStaticHighlight();
    if (!threeReady) return;
    const spec = parseMoveSpec(move);
    if (!spec) return;
    const size = { x: 3 * SPACING, y: 3 * SPACING, z: 3 * SPACING };
    size[spec.axis] = SPACING;
    const box = new THREE.BoxGeometry(size.x + 0.12, size.y + 0.12, size.z + 0.12);
    staticHighlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: 0xf59e0b })
    );
    staticHighlight.position[spec.axis] = spec.layer * SPACING;
    cubeRoot.add(staticHighlight);
    box.dispose();
  }

  function updateFaceDirectionLabels() {
    if (!threeReady || !camera || !renderer) return;
    const host = $('face-direction-labels');
    if (!host || host.hidden) return;
    const w = container.clientWidth || renderer.domElement.clientWidth;
    const h = container.clientHeight || renderer.domElement.clientHeight;
    if (!w || !h || !_faceDirAnchor || !_faceDirToCam) return;
    for (const def of FACE_DIR_DEFS) {
      const el = _faceDirEls[def.key];
      if (!el) continue;
      const nx = def.normal[0], ny = def.normal[1], nz = def.normal[2];
      const anchor = _faceDirAnchor.set(nx * 1.58, ny * 1.58, nz * 1.58);
      if (cubeRoot) cubeRoot.localToWorld(anchor);
      const toCam = _faceDirToCam.copy(camera.position).sub(anchor).normalize();
      const facing = toCam.x * nx + toCam.y * ny + toCam.z * nz;
      if (facing <= 0.06) { el.style.display = 'none'; continue; }
      anchor.project(camera);
      const x = (anchor.x * 0.5 + 0.5) * w;
      const y = (-anchor.y * 0.5 + 0.5) * h;
      if (anchor.z > 1 || x < -24 || x > w + 24 || y < -24 || y > h + 24) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = 'flex';
      el.style.left = Math.max(14, Math.min(w - 14, x)) + 'px';
      el.style.top = Math.max(14, Math.min(h - 14, y)) + 'px';
      el.style.opacity = facing > 0.28 ? '1' : '0.6';
    }
  }

  /** 둥근 사각형 스티커와 은은한 상단 하이라이트 그라디언트가 그려진 캔버스 텍스처를 생성한다. */
  function createStickerTexture(hexColor) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, 256, 256);
    const pad = 18, r = 32, w = 256 - pad * 2, h = 256 - pad * 2;
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + w - r, pad);
    ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
    ctx.lineTo(pad + w, pad + h - r);
    ctx.quadraticCurveTo(pad + w, pad + h, pad + w - r, pad + h);
    ctx.lineTo(pad + r, pad + h);
    ctx.quadraticCurveTo(pad, pad + h, pad, pad + h - r);
    ctx.lineTo(pad, pad + r);
    ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();
    ctx.fillStyle = '#' + new THREE.Color(hexColor).getHexString();
    ctx.fill();
    const grad = ctx.createLinearGradient(0, pad, 0, pad + h);
    grad.addColorStop(0, 'rgba(255,255,255,0.18)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = grad;
    ctx.fill();
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    return tex;
  }

  function init() {
    if (typeof THREE === 'undefined') {
      throw new Error('Three.js를 불러오지 못했습니다. 인터넷 연결 또는 CDN 차단을 확인하세요.');
    }
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(
      40,
      Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
      0.1,
      100
    );
    camera.position.set(DEFAULT_CAM_POS.x, DEFAULT_CAM_POS.y, DEFAULT_CAM_POS.z);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(Math.max(container.clientWidth, 1), Math.max(container.clientHeight, 1));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.appendChild(renderer.domElement);
    renderer.domElement.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); contextLost = true; }, false);
    renderer.domElement.addEventListener('webglcontextrestored', () => { contextLost = false; }, false);
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 14;

    scene.add(new THREE.AmbientLight(0xffffff, 0.78));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.8);
    keyLight.position.set(8, 12, 10);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.4);
    fillLight.position.set(-10, -4, -8);
    scene.add(fillLight);

    cubeRoot = new THREE.Group();
    scene.add(cubeRoot);
    cubieGeo = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
    materialsMap = {
      core: new THREE.MeshStandardMaterial({ color: CORE_COLOR, roughness: 0.45, metalness: 0.15 }),
      right: new THREE.MeshStandardMaterial({ map: createStickerTexture(STICKER_COLORS.right), roughness: 0.25 }),
      left: new THREE.MeshStandardMaterial({ map: createStickerTexture(STICKER_COLORS.left), roughness: 0.25 }),
      up: new THREE.MeshStandardMaterial({ map: createStickerTexture(STICKER_COLORS.up), roughness: 0.25 }),
      down: new THREE.MeshStandardMaterial({ map: createStickerTexture(STICKER_COLORS.down), roughness: 0.25 }),
      front: new THREE.MeshStandardMaterial({ map: createStickerTexture(STICKER_COLORS.front), roughness: 0.25 }),
      back: new THREE.MeshStandardMaterial({ map: createStickerTexture(STICKER_COLORS.back), roughness: 0.25 }),
    };
    new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(entry.contentRect.width, 1);
        const h = Math.max(entry.contentRect.height, 1);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        if (!contextLost && renderer) renderer.setSize(w, h);
      }
    }).observe(container);
    threeReady = true;
  }

  function buildCube() {
    if (!threeReady) return;
    cancelAnimationFrame(animFrameId);
    isAnimating = false;
    disposeOutline();
    clearStaticHighlight();
    cubeRoot.clear();
    cubies = [];
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          const mats = [
            x === 1 ? materialsMap.right : materialsMap.core,
            x === -1 ? materialsMap.left : materialsMap.core,
            y === 1 ? materialsMap.up : materialsMap.core,
            y === -1 ? materialsMap.down : materialsMap.core,
            z === 1 ? materialsMap.front : materialsMap.core,
            z === -1 ? materialsMap.back : materialsMap.core,
          ];
          const mesh = new THREE.Mesh(cubieGeo, mats);
          mesh.position.set(x * SPACING, y * SPACING, z * SPACING);
          cubeRoot.add(mesh);
          cubies.push(mesh);
        }
      }
    }
  }

  /**
   * 54개 논리 스티커 상태(`faces`)에서 3D 큐브의 27개 큐비 재질을 직접 재구성한다.
   * 이동 이력 재생과 무관하게 항상 논리 상태(SSOT)와 3D 화면을 일치시키기 위해 사용한다.
   */
  function buildCubeFromFaces(faces) {
    buildCube();
    if (!threeReady || !cubeRoot) return;
    const matCache = {};
    const matFor = (c) => {
      const hex = STICKER_HEX[c];
      if (hex === undefined) return materialsMap.core;
      if (!matCache[hex]) matCache[hex] = new THREE.MeshStandardMaterial({ map: createStickerTexture(hex), roughness: 0.25 });
      return matCache[hex];
    };
    for (const mesh of cubies) {
      const gx = Math.round(mesh.position.x / SPACING);
      const gy = Math.round(mesh.position.y / SPACING);
      const gz = Math.round(mesh.position.z / SPACING);
      const mats = [0, 1, 2, 3, 4, 5].map(() => materialsMap.core);
      if (gx === 1) mats[0] = matFor(faces.R[(1 - gy) * 3 + (1 - gz)]);
      if (gx === -1) mats[1] = matFor(faces.L[(1 - gy) * 3 + (gz + 1)]);
      if (gy === 1) mats[2] = matFor(faces.U[(gz + 1) * 3 + (gx + 1)]);
      if (gy === -1) mats[3] = matFor(faces.D[(1 - gz) * 3 + (gx + 1)]);
      if (gz === 1) mats[4] = matFor(faces.F[(1 - gy) * 3 + (gx + 1)]);
      if (gz === -1) mats[5] = matFor(faces.B[(1 - gy) * 3 + (1 - gx)]);
      mesh.material = mats;
    }
  }

  /**
   * 회전 애니메이션이 끝난 피벗 그룹의 자식 큐비들을 `cubeRoot`로 재부착(attach)하고
   * 부동소수점 오차를 제거하기 위해 좌표를 `SPACING` 격자에 반올림 스냅한다.
   */
  function finishTurn(pivot) {
    pivot.updateMatrixWorld();
    [...pivot.children].forEach((c) => {
      cubeRoot.attach(c);
      c.position.divideScalar(SPACING).round().multiplyScalar(SPACING);
    });
    cubeRoot.remove(pivot);
  }

  function applyMoveVisual(move) {
    if (!threeReady) return;
    const spec = parseMoveSpec(move);
    if (!spec) return;
    const pivot = new THREE.Group();
    cubeRoot.add(pivot);
    cubies.filter((c) => Math.round(c.position[spec.axis] / SPACING) === spec.layer).forEach((c) => pivot.attach(c));
    pivot.rotation[spec.axis] = spec.angle;
    finishTurn(pivot);
  }

  /**
   * 지정한 이동을 3D 레이어 회전 애니메이션으로 재생한다.
   * WebGL 초기화 실패 시에는 논리 콜백만 즉시 실행하는 폴백으로 동작한다.
   */
  function animateMove(move, onComplete, displayMove = move) {
    const spec = parseMoveSpec(move);
    if (!spec) return false;
    if (!threeReady) {
      showMoveIndicator(displayMove);
      if (onComplete) onComplete();
      return true;
    }
    if (isAnimating) return false;
    isAnimating = true;
    showMoveIndicator(displayMove);
    setOverlayStatus(`${displayMove} 회전 중`, true);
    const pivot = new THREE.Group();
    cubeRoot.add(pivot);
    cubies.filter((c) => Math.round(c.position[spec.axis] / SPACING) === spec.layer).forEach((c) => pivot.attach(c));
    const size = { x: 3 * SPACING, y: 3 * SPACING, z: 3 * SPACING };
    size[spec.axis] = SPACING;
    const box = new THREE.BoxGeometry(size.x + 0.08, size.y + 0.08, size.z + 0.08);
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: 0x22d3ee })
    );
    outline.position[spec.axis] = spec.layer * SPACING;
    cubeRoot.add(outline);
    box.dispose();
    disposeOutline = () => {
      cubeRoot.remove(outline);
      outline.geometry.dispose();
      outline.material.dispose();
      disposeOutline = () => {};
    };
    const isDouble = Math.abs(spec.angle) > Math.PI * 0.75;
    const duration = (isDouble ? 500 : 360) / getAnimationSpeed();
    const start = now();
    function step(t) {
      const elapsed = t - start;
      let p = Math.min(elapsed / duration, 1);
      p = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      pivot.rotation[spec.axis] = spec.angle * p;
      if (elapsed < duration) {
        animFrameId = requestAnimationFrame(step);
      } else {
        pivot.rotation[spec.axis] = spec.angle;
        disposeOutline();
        finishTurn(pivot);
        isAnimating = false;
        setOverlayStatus('대기 중', false);
        if (onComplete) onComplete();
      }
    }
    animFrameId = requestAnimationFrame(step);
    return true;
  }

  function resetCamera() {
    if (!threeReady) return;
    camera.position.set(DEFAULT_CAM_POS.x, DEFAULT_CAM_POS.y, DEFAULT_CAM_POS.z);
    controls.target.set(0, 0, 0);
    controls.update();
  }

  function registerFaceDirElements(elements) {
    elements.forEach((el) => { _faceDirEls[el.dataset.face] = el; });
  }

  function setShowFaceDirectionLabels(enabled) {
    showFaceDirectionLabels = !!enabled;
    const host = $('face-direction-labels');
    if (host) {
      host.hidden = !showFaceDirectionLabels;
      host.setAttribute('aria-hidden', showFaceDirectionLabels ? 'false' : 'true');
    }
    if (showFaceDirectionLabels) updateFaceDirectionLabels();
  }

  function startLoop() {
    function loop() {
      requestAnimationFrame(loop);
      if (threeReady && !contextLost && !document.hidden) {
        controls.update();
        renderer.render(scene, camera);
        if (showFaceDirectionLabels) updateFaceDirectionLabels();
      }
    }
    loop();
  }

  return {
    init,
    buildCube,
    buildCubeFromFaces,
    applyMoveVisual,
    animateMove,
    showStaticHighlight,
    clearStaticHighlight,
    resetCamera,
    registerFaceDirElements,
    setShowFaceDirectionLabels,
    updateFaceDirectionLabels,
    startLoop,
    get isAnimating() { return isAnimating; },
    get isReady() { return threeReady; },
  };
}
