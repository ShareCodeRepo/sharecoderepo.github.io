// Pure constants and cube core logic (no DOM)
    const STORAGE_KEY = 'rubiks-cube-master:v1';
    const MOVE_DESCRIPTIONS = {
      "R":"오른쪽 올리기","R'":"오른쪽 내리기","R2":"오른쪽 두 번",
      "L":"왼쪽 내리기","L'":"왼쪽 올리기","L2":"왼쪽 두 번",
      "U":"윗면 왼쪽으로","U'":"윗면 오른쪽으로","U2":"윗면 두 번",
      "D":"아랫면 오른쪽으로","D'":"아랫면 왼쪽으로","D2":"아랫면 두 번",
      "F":"앞면 시계 방향","F'":"앞면 반시계 방향","F2":"앞면 두 번",
      "B":"뒷면 반시계 방향(뒤에서 볼 때)","B'":"뒷면 시계 방향(뒤에서 볼 때)","B2":"뒷면 두 번"
    };

    // 캔버스 버튼 표기와 동일한 방향 라벨
    const MOVE_BUTTON_LABELS = {
      "R":"R↑","R'":"R↓","R2":"R2",
      "L":"L↓","L'":"L↑","L2":"L2",
      "U":"U←","U'":"U→","U2":"U2",
      "D":"D→","D'":"D←","D2":"D2",
      "F":"F→","F'":"F←","F2":"F2",
      "B":"B←","B'":"B→","B2":"B2"
    };
    function moveLabel(move){ return MOVE_BUTTON_LABELS[move] || move; }
    function invertMove(move){ if (move.endsWith('2')) return move; if (move.endsWith("'")) return move[0]; return move + "'"; }
    function normalizeMove(move){ const m=String(move).trim().toUpperCase().replace(/′/g,"'"); return /^[RUFLDB][2']?$/.test(m)?m:null; }
    function parseAlgorithm(text){ return String(text||'').trim().split(/\s+/).filter(Boolean).map(normalizeMove).filter(Boolean); }
    function moveDirKorean(move){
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
    function clone(obj){ return JSON.parse(JSON.stringify(obj)); }
    function now(){ return performance.now(); }

    // =========================================================================
    // 1. Core CubeState (54 facelets) - SSOT
    // Faces: U,R,F,D,L,B each 9 stickers (0-8 row-major, looking at face)
    // Colors: U=Y, R=G, F=R, D=W, L=B, B=O
    // =========================================================================
    const FACE_ORDER = ['U','R','F','D','L','B'];
    const FACE_COLOR = { U:'W', R:'G', F:'R', D:'Y', L:'B', B:'O' };
    const COLOR_NAME = { Y:'노랑', G:'초록', R:'빨강', W:'흰색', B:'파랑', O:'주황' };

    function solvedFaces(){
      const faces = {}; for (const f of FACE_ORDER) faces[f]=Array(9).fill(FACE_COLOR[f]); return faces;
    }

    // Rotation cycles for clockwise quarter turns.
    // Each cycle is [ [face,index], ... ] meaning a <- b <- c <- d <- a
    const MOVE_CYCLES = {
      U: [
        [['U',0],['U',6],['U',8],['U',2]], [['U',1],['U',3],['U',7],['U',5]],
        [['F',0],['R',0],['B',0],['L',0]], [['F',1],['R',1],['B',1],['L',1]], [['F',2],['R',2],['B',2],['L',2]]
      ],
      D: [
        [['D',0],['D',6],['D',8],['D',2]], [['D',1],['D',3],['D',7],['D',5]],
        [['F',6],['L',6],['B',6],['R',6]], [['F',7],['L',7],['B',7],['R',7]], [['F',8],['L',8],['B',8],['R',8]]
      ],
      F: [
        [['F',0],['F',6],['F',8],['F',2]], [['F',1],['F',3],['F',7],['F',5]],
        [['U',6],['L',8],['D',2],['R',0]], [['U',7],['L',5],['D',1],['R',3]], [['U',8],['L',2],['D',0],['R',6]]
      ],
      B: [
        [['B',0],['B',6],['B',8],['B',2]], [['B',1],['B',3],['B',7],['B',5]],
        [['U',0],['R',2],['D',8],['L',6]], [['U',1],['R',5],['D',7],['L',3]], [['U',2],['R',8],['D',6],['L',0]]
      ],
      R: [
        [['R',0],['R',6],['R',8],['R',2]], [['R',1],['R',3],['R',7],['R',5]],
        [['U',2],['F',2],['D',2],['B',6]], [['U',5],['F',5],['D',5],['B',3]], [['U',8],['F',8],['D',8],['B',0]]
      ],
      L: [
        [['L',0],['L',6],['L',8],['L',2]], [['L',1],['L',3],['L',7],['L',5]],
        [['U',0],['B',8],['D',0],['F',0]], [['U',3],['B',5],['D',3],['F',3]], [['U',6],['B',2],['D',6],['F',6]]
      ]
    };

    function applyCycle(faces, cycle){
      const vals = cycle.map(([f,i]) => faces[f][i]);
      for (let i=0;i<cycle.length;i++){
        const [f,idx] = cycle[i];
        const from = (i+1) % cycle.length; // i gets value from i+1? we want a<-b<-c<-d<-a
        faces[f][idx] = vals[from];
      }
    }
    function applyMoveToFaces(faces, move){
      const m = normalizeMove(move); if(!m) return false;
      const base = m[0]; const turns = m.endsWith('2') ? 2 : (m.endsWith("'") ? 3 : 1);
      for (let t=0;t<turns;t++) for (const cyc of MOVE_CYCLES[base]) applyCycle(faces, cyc);
      return true;
    }
    function applyAlgToFaces(faces, alg){ for (const mv of alg) applyMoveToFaces(faces, mv); }

    const COLOR_TO_FACE = { W:'U', G:'R', R:'F', Y:'D', B:'L', O:'B' };
    function facesToString(faces){ return FACE_ORDER.map(f=>faces[f].map(c=>COLOR_TO_FACE[c]||c).join('')).join(''); }
    function isSolvedFaces(faces){ return FACE_ORDER.every(f => faces[f].every(c => c===FACE_COLOR[f])); }

    function countColors(faces){
      const counts = {}; for (const f of FACE_ORDER) for (const c of faces[f]) counts[c]=(counts[c]||0)+1; return counts;
    }
    function validateFaces(faces){
      const errors = [];
      for (const f of FACE_ORDER){ if (!faces[f] || faces[f].length!==9) errors.push(`${f}면 데이터가 올바르지 않습니다.`); }
      const counts = countColors(faces);
      for (const [color, n] of Object.entries(counts)) if (n!==9) errors.push(`색상 ${COLOR_NAME[color]||color} 개수가 ${n}개입니다(9개여야 함).`);
      for (const f of FACE_ORDER){ const c = faces[f][4]; if (c !== FACE_COLOR[f]) errors.push(`${f}면 센터 색상이 올바르지 않습니다.`); }
      // basic parity/orientation validation is possible but simplified here; center+count catches most input errors.
      return { ok: errors.length===0, errors, counts };
    }

    const CubeCore = {
      create(){ return { faces: solvedFaces(), history: [], moveCount: 0 }; },
      cloneState(state){ return { faces: clone(state.faces), history: [...state.history], moveCount: state.moveCount }; },
      apply(state, move, source='user'){
        const m = normalizeMove(move); if(!m) return false;
        applyMoveToFaces(state.faces, m);
        state.history.push(m);
        state.moveCount++;
        state.lastSource = source;
        return true;
      },
      applyAlg(state, alg, source='solver'){ for(const m of alg) this.apply(state,m,source); },
      isSolved(state){ return isSolvedFaces(state.faces); },
      validate(state){ return validateFaces(state.faces); },
      toFaceletString(state){ return facesToString(state.faces); },
      reset(state){ state.faces = solvedFaces(); state.history=[]; state.moveCount=0; },
    };

export { STORAGE_KEY, MOVE_DESCRIPTIONS, MOVE_BUTTON_LABELS, moveLabel, invertMove, normalizeMove, parseAlgorithm, moveDirKorean, clone, now, FACE_ORDER, FACE_COLOR, COLOR_NAME, solvedFaces, MOVE_CYCLES, applyCycle, applyMoveToFaces, applyAlgToFaces, COLOR_TO_FACE, facesToString, isSolvedFaces, countColors, validateFaces, CubeCore };
