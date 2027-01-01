    // Global error display (visible debug overlay only with ?debug=1)
    const DEBUG_ERRORS = /[?&]debug=1(?:&|$)/.test(location.search);
    window.addEventListener('error', function(e){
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
        try { console.error('[global error] ' + msg + loc, e.error || ''); } catch(_) {}
        if (!DEBUG_ERRORS) return;
        var stack = (e.error && e.error.stack) ? '\n' + e.error.stack : '';
        var box = document.getElementById('fatal-error');
        if(!box){ box=document.createElement('div'); box.id='fatal-error'; box.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;background:#450a0a;color:#fecaca;border:1px solid #f87171;padding:10px;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap;max-height:40vh;overflow:auto'; document.body.appendChild(box); }
        box.textContent += (box.textContent ? '\n\n' : '오류가 발생했습니다:\n') + msg + loc + stack;
      } catch(_) {}
    });
    // =========================================================================
    // 0. Utilities
    // =========================================================================
    const $ = (id) => document.getElementById(id);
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

    // =========================================================================
    // 2. Lesson Data (Beginner 8 + CFOP outline) with explain metadata
    // =========================================================================
    const LESSONS = {
      beginner: [
        { id:'b1-cross', stage:'1/8', stageNum:1, title:'흰색 십자가 모양', goal:'흰색 엣지 4개를 흰색 센터 주변(윗면)에 십자가 모양으로 맞춥니다. 옆면 색은 아직 맞지 않아도 됩니다.', pre:'흰색 센터를 위(U)로 두고 시작합니다.', fromCase:true, moves:['F2'], tip:'흰색 엣지를 하나씩 위 흰색 면으로 올려 십자가 모양을 만듭니다. 옆면 색은 다음 단계에서 맞춥니다.', explains:{ "F2":"앞면을 180° 돌려 앞쪽 윗줄 흰색 엣지를 위 흰색 면으로 보냅니다." }, common:'윗면에 흰색 십자가 모양만 보이면 1단계 완료입니다. 옆면 색이 안 맞아도 괜찮습니다.', repeat:'윗면 흰색 엣지 4개가 십자가 모양이 될 때까지 반복합니다.' },
        { id:'b2-cross-edges', stage:'2/8', stageNum:2, title:'흰색 십자가 엣지 맞추기', goal:'흰색 십자가 모양을 유지하면서 옆면 엣지 색을 센터와 일치시킵니다.', pre:'1단계 흰색 십자가 모양이 완성되어 있어야 합니다.', fromCase:true, moves:['U'], tip:'흰색 십자가 모양을 만든 뒤 윗면을 돌려 엣지 옆면 색을 센터와 맞춥니다. 한 번에 안 맞으면 엣지를 윗층으로 빼서 다시 넣습니다.', explains:{ "U":"윗면을 왼쪽으로 돌려 흰색 십자가 엣지의 옆면 색을 센터에 맞춥니다." }, common:'흰색만 맞고 옆면 색이 센터와 다르면 아직 2단계가 완료되지 않은 것입니다.', repeat:'흰색 엣지 4개의 옆면 색이 센터와 모두 맞을 때까지 반복합니다.' },
        { id:'b2-corners', stage:'3/8', stageNum:3, title:'흰색 코너', goal:'흰색 코너 4개를 넣어 1층(흰색 면)을 완성합니다.', pre:'2단계 흰색 십자가 엣지 맞추기까지 완료되어 있어야 합니다.', fromCase:true, moves:['R','U',"R'","U'"], tip:'흰색 코너를 목표 자리 바로 위(윗층)로 가져온 뒤 오른손 공식을 반복합니다. (R U R\' U\')', explains:{ "R":"오른쪽 면을 올려 코너를 윗층으로 빼서 방향을 바꿀 준비를 합니다.","U":"윗면을 왼쪽으로 돌려 코너 위치를 맞춥니다.","R'":"오른쪽 면을 내려 코너를 다시 위층으로 넣습니다.","U'":"윗면을 오른쪽으로 돌려 윗층을 원래 정렬에 가깝게 복원합니다." }, common:'코너가 제자리에 있어도 방향이 틀릴 수 있습니다. 흰색이 위를 볼 때까지 같은 공식을 반복합니다. 공식 중 큐브 전체를 돌리지 마세요.', repeat:'흰색이 위로 향할 때까지 1~5회 반복.' },
        { id:'b3-second', stage:'4/8', stageNum:4, title:'두 번째 층 엣지', goal:'윗층 엣지를 왼쪽/오른쪽으로 삽입해 두 번째 층을 완성합니다.', pre:'흰색 1층이 완성되어 있어야 합니다. (노란색 없는 엣지 사용)', fromCase:true, moves:['U','R',"U'","R'","U'","F'","U","F"], tip:'앞면 색과 센터를 맞춘 뒤, 엣지가 가야 할 방향(오른쪽/왼쪽)에 따라 공식을 씁니다. (오른쪽 삽입 예시)', explains:{ "U":"윗면을 왼쪽으로 돌려 엣지를 삽입 준비 위치로 보냅니다.","R":"오른쪽 면을 올립니다.","U'":"윗면을 오른쪽으로 돌려 엣지를 분리/연결 위치로 맞춥니다.","R'":"오른쪽 면을 내립니다.","F'":"앞면을 반시계 방향으로 돌려 엣지를 자리로 넣습니다.","F":"앞면을 시계 방향으로 돌려 앞면을 복원합니다." }, common:'노란색이 포함된 엣지는 2층용이 아닙니다. 먼저 윗층에서 노란색 없는 엣지를 찾으세요.', repeat:'2층 엣지 4개가 모두 맞을 때까지.' },
        { id:'b4-yellow-cross', stage:'5/8', stageNum:5, title:'노란 십자가', goal:'아랫면(노란색)에 십자가를 만듭니다. (점 → ㄱ → ㅡ → 십자)', pre:'2층까지 완성되어야 합니다. (흰색 면은 위)', fromCase:true, moves:['B','R','D',"R'","D'","B'"], tip:'노란색(아랫면) 기준으로 점/ㄱ/ㅡ 모양에 따라 같은 공식을 반복합니다. 앱 매핑(흰색=위, 노란색=아래)에 맞춘 수식입니다.', explains:{ "B":"뒷면을 시계 방향으로 돌려 공식을 시작합니다.","R":"오른쪽 면을 올립니다.","D":"아랫면을 오른쪽으로 돌립니다.","R'":"오른쪽 면을 내립니다.","D'":"아랫면을 왼쪽으로 돌립니다.","B'":"뒷면을 반시계 방향으로 돌려 마무리합니다." }, common:'모양이 안 맞아도 같은 공식을 반복하면 점→ㄱ→ㅡ→십자로 진행됩니다. (노란색은 아랫면)', repeat:'아랫면 노란 십자가가 보일 때까지 반복.' },
        { id:'b5-yellow-edges', stage:'6/8', stageNum:6, title:'노란 엣지 정렬', goal:'노란 십자는 유지한 채, 아랫면 엣지의 옆면 색을 센터와 맞춥니다.', pre:'노란 십자가가 완성되어 있어야 합니다. (흰색 면은 위)', fromCase:true, moves:['R','D',"R'",'D','R','D2',"R'",'D'], tip:'맞는 옆면이 2개면 그 위치를 기준으로 잡고 실행합니다. 1개만 맞으면 먼저 한 번 실행해 2개를 만듭니다. (앱 매핑: 노란색=아래)', explains:{ "R":"오른쪽 면을 올립니다.","D":"아랫면을 오른쪽으로 돌립니다.","R'":"오른쪽 면을 내립니다.","D2":"아랫면을 두 번(180°) 돌립니다." }, common:'큐브를 잡는 방향이 중요합니다. 맞는 면의 위치 기준을 먼저 확인하세요.', repeat:'옆면 4개가 모두 맞을 때까지 1~2회.' },
        { id:'b6-corner-pos', stage:'7/8', stageNum:7, title:'노란 코너 위치', goal:'아랫면 코너 4개의 위치를 맞춥니다(방향은 아직 틀려도 됨).', pre:'노란 십자와 옆면 엣지 정렬이 완료되어 있어야 합니다. (흰색 면은 위)', fromCase:true, moves:['D','R',"D'","L'",'D',"R'","D'",'L'], tip:'이미 위치가 맞는 코너가 있으면 그 코너를 앞-오른쪽-아래에 두고 실행합니다. (앱 매핑: 노란색=아래)', explains:{ "D":"아랫면을 오른쪽으로 돌립니다.","R":"오른쪽 면을 올립니다.","D'":"아랫면을 왼쪽으로 돌립니다.","L'":"왼쪽 면을 올립니다.","R'":"오른쪽 면을 내립니다.","L":"왼쪽 면을 내립니다." }, common:'위치가 맞다는 것은 색 조합이 맞다는 뜻입니다. 노란색이 아래를 보지 않아도 됩니다.', repeat:'4개 코너 위치가 모두 맞을 때까지.' },
        { id:'b7-corner-ori', stage:'8/8', stageNum:8, title:'노란 코너 방향/완성', goal:'마지막 코너 방향을 맞춰 큐브를 완성합니다. (노란색=아랫면)', pre:'전제: 모든 코너가 제자리(위치)임. 흰색 면은 위.', moves:["R'","U'","R","U","R'","U'","R","U","D","R'","U'","R","U","R'","U'","R","U","R'","U'","R","U","R'","U'","R","U","D'"], tip:'앱 매핑(흰색=위, 노란색=아래) 기준입니다. 완성되지 않은 코너를 앞-오른쪽-아래 위치에 두고, 노란색이 아래를 볼 때까지 R\' U\' R U를 반복합니다. 코너 하나가 맞으면 큐브 전체를 돌리지 말고 D만 돌려 다음 코너를 가져옵니다.', explains:{ "D":"아랫면을 오른쪽으로 돌려 다음 코너를 작업 위치로 가져옵니다.", "D'":"아랫면을 왼쪽으로 돌려 아랫층을 제자리로 맞춥니다.", "R'":"오른쪽 면을 내립니다.","U'":"윗면을 오른쪽으로 돌립니다.","R":"오른쪽 면을 올립니다.","U":"윗면을 왼쪽으로 돌립니다." }, common:'중간에 큐브가 흐트러져 보여도 정상입니다. 같은 자리에 코너가 돌아가며 마지막에 맞습니다. 절대 큐브 전체를 돌리지 마세요.', repeat:'현재 코너가 맞으면 D로 다음 코너만 이동, 전체 완성까지 반복.' }
      ],
      cfop: [
        { id:'c-cross', stage:'C', title:'Cross · 흰색 십자가(효율)', goal:'초급 1·2단계와 같지만 최소 회전으로 십자가를 만듭니다.', pre:'하단 흰색 기준.', moves:['F2','U','R',"U'","R'","F2"], tip:'4개 엣지를 계획적으로 배치합니다. D면을 활용해 회전 수를 줄입니다.', explains:{ "F2":"앞면 180°.","U":"윗면 정렬.","R":"오른쪽 면.","U'":"윗면 복원.","R'":"오른쪽 복원.","F2":"앞면 180° 복원." }, common:'한 조각씩 넣다가 이미 맞춘 조각을 깨지 않도록 순서를 계획하세요.', repeat:'십자가 완성까지.' },
        { id:'c-f2l', stage:'F2L', title:'F2L · 기본 삽입 (오른쪽)', goal:'코너+엣지 페어를 만들어 1·2층을 동시에 완성합니다.', pre:'크로스 완성.', moves:['U','R',"U'","R'"], tip:'기본 F2L은 코너와 엣지를 페어링한 뒤 슬롯에 삽입합니다. (초급 3·4단계의 결합)', explains:{ "U":"페어 정렬","R":"슬롯 열기","U'":"페어 결합","R'":"슬롯 닫기" }, common:'페어가 안 맞으면 다시 윗층으로 분리해 페어링합니다.', repeat:'4슬롯 완료까지.' },
        { id:'c-oll2', stage:'OLL', title:'OLL 2-look · 노란 십자가/면', goal:'2-look OLL: 먼저 아랫면 노란 십자가, 다음 아랫면 전체를 노란색으로 만듭니다. (앱 매핑: 흰색=위, 노란색=아래)', pre:'F2L 완료.', moves:['B','R','D',"R'","D'","B'"], tip:'2-look은 OLL을 2단계로 나눠 공식 수를 줄입니다. (십자 공식 + 코너 방향 공식). 앱 매핑에 맞게 D(아랫면) 기준입니다.', explains:{ "B":"뒷면 준비","R":"오른손 4동작","D":"아랫면 조정","R'":"복원","D'":"복원","B'":"뒷면 복원" }, common:'전체 OLL 57개 전에 2-look(소수 공식)부터 익히세요. 노란색은 아랫면(D)입니다.', repeat:'십자/면 완성까지.' },
        { id:'c-pll2', stage:'PLL', title:'PLL 2-look · 위치 정렬', goal:'2-look PLL: 코너 위치 후 엣지 위치를 맞춥니다. (앱 매핑: 흰색=위, 노란색=아래)', pre:'OLL 완료.', moves:['R','D',"R'",'D','R','D2',"R'"], tip:'2-look PLL은 코너 치환(A-perm 계열)과 엣지 치환(U-perm 계열)으로 나눕니다. 앱 매핑에 맞게 D(아랫면) 기준입니다.', explains:{ "R":"치환 시작","D":"아랫면 정렬","R'":"복원","D2":"180도 정렬" }, common:'전체 PLL 21개는 2-look 숙달 후 확장합니다. 노란색은 아랫면(D)입니다.', repeat:'완성까지.' }
      ]
    };

    // =========================================================================
    // 3. Three.js renderer (기존 엔진 유지/개선)
    // =========================================================================
    const container = $('cube-canvas-container');
    let scene, camera, renderer, controls, cubeRoot;
    let cubies = [];
    let isAnimating = false; let animFrameId = 0; let disposeOutline = () => {};
    let staticHighlight = null;
    function clearStaticHighlight(){ if(staticHighlight){ try{ cubeRoot.remove(staticHighlight); staticHighlight.geometry.dispose(); staticHighlight.material.dispose(); }catch(_){ } staticHighlight=null; } }
    function showStaticHighlight(move){
      clearStaticHighlight();
      if(!threeReady) return;
      const spec=parseMoveSpec(move); if(!spec) return;
      const size={x:3*SPACING,y:3*SPACING,z:3*SPACING}; size[spec.axis]=SPACING;
      const box=new THREE.BoxGeometry(size.x+0.12,size.y+0.12,size.z+0.12);
      staticHighlight=new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({color:0xf59e0b}));
      staticHighlight.position[spec.axis]=spec.layer*SPACING;
      cubeRoot.add(staticHighlight); box.dispose();
    }
    let threeReady = false;
    let contextLost = false;
    const DEFAULT_CAM_POS = { x:5.6, y:4.6, z:6.4 };
    let showFaceDirectionLabels = true;
    const FACE_DIR_DEFS = [
      { key:'U', normal:[0,1,0] },
      { key:'D', normal:[0,-1,0] },
      { key:'R', normal:[1,0,0] },
      { key:'L', normal:[-1,0,0] },
      { key:'F', normal:[0,0,1] },
      { key:'B', normal:[0,0,-1] }
    ];
    const _faceDirEls = {};
    const _faceDirAnchor = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
    const _faceDirToCam = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
    function updateFaceDirectionLabels(){
      if (!threeReady || !camera || !renderer) return;
      const host = $('face-direction-labels');
      if (!host || host.hidden) return;
      const w = container.clientWidth || renderer.domElement.clientWidth;
      const h = container.clientHeight || renderer.domElement.clientHeight;
      if (!w || !h || !_faceDirAnchor || !_faceDirToCam) return;
      for (const def of FACE_DIR_DEFS){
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
        if (anchor.z > 1 || x < -24 || x > w + 24 || y < -24 || y > h + 24) { el.style.display = 'none'; continue; }
        el.style.display = 'flex';
        el.style.left = Math.max(14, Math.min(w - 14, x)) + 'px';
        el.style.top = Math.max(14, Math.min(h - 14, y)) + 'px';
        el.style.opacity = facing > 0.28 ? '1' : '0.6';
      }
    }
    const CUBIE_SIZE = 0.96; const SPACING = 1.02; const CORE_COLOR = 0x0f172a;
    const STICKER_COLORS = { right:0x16a34a, left:0x2563eb, up:0xf8fafc, down:0xfacc15, front:0xef4444, back:0xf97316 };
    let materialsMap = null;
    let cubieGeo = null;

    function initThree(){
      if (typeof THREE === 'undefined') throw new Error('Three.js를 불러오지 못했습니다. 인터넷 연결 또는 CDN 차단을 확인하세요.');
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(40, Math.max(container.clientWidth,1)/Math.max(container.clientHeight,1), 0.1, 100);
      camera.position.set(DEFAULT_CAM_POS.x, DEFAULT_CAM_POS.y, DEFAULT_CAM_POS.z);
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setSize(Math.max(container.clientWidth,1), Math.max(container.clientHeight,1));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
      container.appendChild(renderer.domElement);
      renderer.domElement.addEventListener('webglcontextlost', (ev)=>{ ev.preventDefault(); contextLost = true; }, false);
      renderer.domElement.addEventListener('webglcontextrestored', ()=>{ contextLost = false; }, false);
      controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false; controls.minDistance = 4.2; controls.maxDistance = 14;

      scene.add(new THREE.AmbientLight(0xffffff, 0.78));
      const keyLight = new THREE.DirectionalLight(0xffffff, 0.8); keyLight.position.set(8,12,10); scene.add(keyLight);
      const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.4); fillLight.position.set(-10,-4,-8); scene.add(fillLight);
      cubeRoot = new THREE.Group(); scene.add(cubeRoot);
      cubieGeo = new THREE.BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE);
      materialsMap = {
        core:new THREE.MeshStandardMaterial({ color:CORE_COLOR, roughness:0.45, metalness:0.15 }),
        right:new THREE.MeshStandardMaterial({ map:createStickerTexture(STICKER_COLORS.right), roughness:0.25 }),
        left:new THREE.MeshStandardMaterial({ map:createStickerTexture(STICKER_COLORS.left), roughness:0.25 }),
        up:new THREE.MeshStandardMaterial({ map:createStickerTexture(STICKER_COLORS.up), roughness:0.25 }),
        down:new THREE.MeshStandardMaterial({ map:createStickerTexture(STICKER_COLORS.down), roughness:0.25 }),
        front:new THREE.MeshStandardMaterial({ map:createStickerTexture(STICKER_COLORS.front), roughness:0.25 }),
        back:new THREE.MeshStandardMaterial({ map:createStickerTexture(STICKER_COLORS.back), roughness:0.25 })
      };
      new ResizeObserver(entries => { for (const entry of entries){ const w=Math.max(entry.contentRect.width,1), h=Math.max(entry.contentRect.height,1); camera.aspect=w/h; camera.updateProjectionMatrix(); if (!contextLost && renderer) renderer.setSize(w,h); } }).observe(container);
      threeReady = true;
    }

    function createStickerTexture(hexColor) {
      const canvas = document.createElement('canvas'); canvas.width=256; canvas.height=256; const ctx=canvas.getContext('2d');
      ctx.fillStyle='#0b1120'; ctx.fillRect(0,0,256,256);
      const pad=18,r=32,w=256-pad*2,h=256-pad*2;
      ctx.beginPath(); ctx.moveTo(pad+r,pad); ctx.lineTo(pad+w-r,pad); ctx.quadraticCurveTo(pad+w,pad,pad+w,pad+r); ctx.lineTo(pad+w,pad+h-r); ctx.quadraticCurveTo(pad+w,pad+h,pad+w-r,pad+h); ctx.lineTo(pad+r,pad+h); ctx.quadraticCurveTo(pad,pad+h,pad,pad+h-r); ctx.lineTo(pad,pad+r); ctx.quadraticCurveTo(pad,pad,pad+r,pad); ctx.closePath();
      ctx.fillStyle='#'+new THREE.Color(hexColor).getHexString(); ctx.fill();
      const grad=ctx.createLinearGradient(0,pad,0,pad+h); grad.addColorStop(0,'rgba(255,255,255,0.18)'); grad.addColorStop(0.5,'rgba(255,255,255,0)'); grad.addColorStop(1,'rgba(0,0,0,0.08)'); ctx.fillStyle=grad; ctx.fill();
      const tex=new THREE.CanvasTexture(canvas); tex.anisotropy=4; return tex;
    }

    function buildCube(){
      if (!threeReady) return;
      cancelAnimationFrame(animFrameId); isAnimating=false; disposeOutline(); clearStaticHighlight(); cubeRoot.clear(); cubies=[];
      for (let x=-1;x<=1;x++) for (let y=-1;y<=1;y++) for (let z=-1;z<=1;z++) {
        const mats=[ x===1?materialsMap.right:materialsMap.core, x===-1?materialsMap.left:materialsMap.core, y===1?materialsMap.up:materialsMap.core, y===-1?materialsMap.down:materialsMap.core, z===1?materialsMap.front:materialsMap.core, z===-1?materialsMap.back:materialsMap.core ];
        const mesh=new THREE.Mesh(cubieGeo,mats); mesh.position.set(x*SPACING,y*SPACING,z*SPACING); cubeRoot.add(mesh); cubies.push(mesh);
      }
    }

    const STICKER_HEX = { Y:0xfacc15, G:0x16a34a, R:0xef4444, W:0xf8fafc, B:0x2563eb, O:0xf97316 };
    function buildCubeFromFaces(faces){
      buildCube();
      if (!threeReady || !cubeRoot) return;
      const matCache={};
      const matFor = (c)=>{
        const hex = STICKER_HEX[c];
        if (hex === undefined) return materialsMap.core;
        if (!matCache[hex]) matCache[hex] = new THREE.MeshStandardMaterial({ map:createStickerTexture(hex), roughness:0.25 });
        return matCache[hex];
      };
      for (const mesh of cubies){
        const gx = Math.round(mesh.position.x/SPACING), gy = Math.round(mesh.position.y/SPACING), gz = Math.round(mesh.position.z/SPACING);
        const mats = [0,1,2,3,4,5].map(()=>materialsMap.core);
        if (gx ===  1) mats[0] = matFor(faces.R[(1-gy)*3 + (1-gz)]);
        if (gx === -1) mats[1] = matFor(faces.L[(1-gy)*3 + (gz+1)]);
        if (gy ===  1) mats[2] = matFor(faces.U[(gz+1)*3 + (gx+1)]);
        if (gy === -1) mats[3] = matFor(faces.D[(1-gz)*3 + (gx+1)]);
        if (gz ===  1) mats[4] = matFor(faces.F[(1-gy)*3 + (gx+1)]);
        if (gz === -1) mats[5] = matFor(faces.B[(1-gy)*3 + (1-gx)]);
        mesh.material = mats;
      }
    }

    function parseMoveSpec(move){
      const m=normalizeMove(move); if(!m) return null;
      const base=m[0]; const mod=m.slice(1);
      let angle = -Math.PI/2; if (mod==="'") angle = Math.PI/2; else if (mod==='2') angle = -Math.PI;
      switch(base){
        case 'R': return {axis:'x',layer:1,angle:angle};
        case 'L': return {axis:'x',layer:-1,angle:-angle};
        case 'U': return {axis:'y',layer:1,angle:angle};
        case 'D': return {axis:'y',layer:-1,angle:-angle};
        case 'F': return {axis:'z',layer:1,angle:angle};
        case 'B': return {axis:'z',layer:-1,angle:-angle};
      }
      return null;
    }
    function finishTurn(pivot){
      pivot.updateMatrixWorld();
      [...pivot.children].forEach(c=>{ cubeRoot.attach(c); c.position.divideScalar(SPACING).round().multiplyScalar(SPACING); });
      cubeRoot.remove(pivot);
    }
    function applyMoveVisual(move){
      if (!threeReady) return;
      const spec=parseMoveSpec(move); if(!spec) return;
      const pivot=new THREE.Group(); cubeRoot.add(pivot);
      cubies.filter(c=>Math.round(c.position[spec.axis]/SPACING)===spec.layer).forEach(c=>pivot.attach(c));
      pivot.rotation[spec.axis]=spec.angle; finishTurn(pivot);
    }
    function animateMove(move, onComplete, displayMove=move){
      const spec=parseMoveSpec(move); if(!spec) return false;
      if (!threeReady) { // 논리만 적용하는 폴백
        showMoveIndicator(displayMove); if(onComplete) onComplete(); return true;
      }
      if (isAnimating) return false;
      isAnimating=true; showMoveIndicator(displayMove); setOverlayStatus(`${displayMove} 회전 중`, true);
      const pivot=new THREE.Group(); cubeRoot.add(pivot);
      cubies.filter(c=>Math.round(c.position[spec.axis]/SPACING)===spec.layer).forEach(c=>pivot.attach(c));
      const size={x:3*SPACING,y:3*SPACING,z:3*SPACING}; size[spec.axis]=SPACING;
      const box=new THREE.BoxGeometry(size.x+0.08,size.y+0.08,size.z+0.08);
      const outline=new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({color:0x22d3ee}));
      outline.position[spec.axis]=spec.layer*SPACING; cubeRoot.add(outline); box.dispose();
      disposeOutline = ()=>{ cubeRoot.remove(outline); outline.geometry.dispose(); outline.material.dispose(); disposeOutline=()=>{}; };
      const isDouble = Math.abs(spec.angle) > Math.PI*0.75;
      const duration = (isDouble ? 500 : 360) / animationSpeed;
      const start = now();
      function step(t){
        const elapsed = t-start; let p=Math.min(elapsed/duration,1); p = p<0.5 ? 4*p*p*p : 1-Math.pow(-2*p+2,3)/2;
        pivot.rotation[spec.axis]=spec.angle*p;
        if (elapsed < duration){ animFrameId=requestAnimationFrame(step); }
        else { pivot.rotation[spec.axis]=spec.angle; disposeOutline(); finishTurn(pivot); isAnimating=false; setOverlayStatus('대기 중', false); if(onComplete) onComplete(); }
      }
      animFrameId=requestAnimationFrame(step);
      return true;
    }

    // =========================================================================
    // 4. App State (logical + UI)
    // =========================================================================
    let animationSpeed = 1.0;
    let mode = 'learn';
    let isPlaying = false; let playTimer = null;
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
    let autoOn = false; let autoTimer = null;

    const cubeState = CubeCore.create();
    const stats = { totalSolves:0, bestTimeMs:null, avgTimeMs:null, totalMoves:0, selfTest:null };

    // practice tracking
    let scrambled = []; let restored = [];
    let moveCount=0, endedAt=null, scored=false;

    function setOverlayStatus(text, busy=false){
      $('overlay-status').textContent = text;
      $('status-dot').className = busy ? 'w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0' : 'w-2 h-2 rounded-full bg-emerald-400 shrink-0';
    }
    function showMoveIndicator(move){
      $('big-move-symbol').textContent = move;
      $('big-move-desc').textContent = MOVE_DESCRIPTIONS[move] || move;
      const el=$('big-move-indicator'); el.classList.remove('opacity-0','scale-95'); el.classList.add('opacity-100','scale-100');
      clearTimeout(showMoveIndicator._t); showMoveIndicator._t=setTimeout(()=>{ el.classList.remove('opacity-100','scale-100'); el.classList.add('opacity-0','scale-95'); }, 750);
    }

    let lastAnalysis = null;
    function recommendLessonId(stageId){
      const map = { b1:'b1-cross', b2:'b2-cross-edges', b3:'b2-corners', b4:'b3-second', b5:'b4-yellow-cross', b6:'b5-yellow-edges', b7:'b6-corner-pos', b8:'b7-corner-ori', done:'b7-corner-ori' };
      return map[stageId] || 'b1-cross';
    }
    function refreshLiveAnalysis(){
      const st = analyzeStage(cubeState);
      lastAnalysis = st;
      const el=$('live-stage'); const detail=$('live-stage-detail'); const hint=$('live-stage-hint');
      if(el) el.textContent = `${st.label} (${st.progress})`;
      if(detail) detail.textContent = st.detail;
      if(hint) {
        const map = { b1:'목표: 흰색 십자가 모양을 만드세요.', b2:'목표: 흰색 십자가의 옆면 엣지 색을 센터와 맞추세요.', b3:'목표: 흰색 코너를 넣어 1층을 완성하세요.', b4:'목표: 2층 엣지를 삽입하세요.', b5:'목표: 노란 십자가를 만드세요.', b6:'목표: 노란 엣지(옆면 색)를 정렬하세요.', b7:'목표: 노란 코너 위치를 맞추세요.', b8:'목표: 노란 코너 방향을 맞추고 완성하세요.', done:'완성 상태입니다. 학습/연습을 다시 시작할 수 있습니다.' };
        const rec = recommendLessonId(st.id);
        const lesson = LESSONS.beginner.find(l=>l.id===rec);
        hint.textContent = (map[st.id] || '') + (lesson ? ` 추천 레슨: ${lesson.title}` : '');
      }
      return st;
    }

    function updateCubeBadge(){
      const solved = CubeCore.isSolved(cubeState);
      const badge = $('cube-state-badge');
      badge.textContent = solved ? '완성' : '미완성';
      badge.className = 'text-[10px] px-2 py-0.5 rounded-full border ' + (solved ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30');
      try { refreshLiveAnalysis(); } catch(_) {}
      return solved;
    }

    function invalidateSolution(){
      if (!solutionQueue.length) return;
      // 수동 조작으로 큐브 상태가 바뀌어도 기존 풀이 목록은 유지한다.
      // (이전 풀이는 현재 상태와 안 맞을 수 있으므로 진행 하이라이트만 초기화)
      solutionIndex=0; activeSolveStage=0;
      renderSolutionMoves(-1);
      $('solve-stage-info').textContent='';
      $('solve-status').textContent='큐브 상태가 변경됨. 기존 풀이 목록은 유지됩니다. 필요하면 "초보자 풀이 생성"을 다시 누르세요.';
    }
    function syncAfterLogicalMove(move, source='user'){
      if (source!=='solver') invalidateSolution();
      CubeCore.apply(cubeState, move, source);
      updateCubeBadge();
      saveStateDebounced();
    }

    function resetAllLogical(){ invalidateSolution(); CubeCore.reset(cubeState); updateCubeBadge(); }

    function loadCase(){
      manualDirty=false; buildCube(); resetAllLogical();
      // fromCase: apply inverse of solution in reverse to create the case state.
      if (currentLesson.fromCase !== false) {
        const setup = [...currentLesson.moves].reverse().map(invertMove);
        setup.forEach(m => { applyMoveVisual(m); CubeCore.apply(cubeState, m, 'setup'); });
      }
      updateCubeBadge();
      renderLesson();
      setSeqCheckMsg('');
      setOverlayStatus('준비됨', false);
    }

    // =========================================================================
    // 5. Lesson/UI
    // =========================================================================
    function getLessonMoves(lesson){ return lesson.moves.map(normalizeMove).filter(Boolean); }

    function setSeqCheckMsg(text, type='info'){
      const el = $('seq-check-msg');
      if(!el) return;
      if(!text){ el.textContent=''; el.className='text-[10px] mt-1.5 text-slate-400 hidden'; return; }
      const cls = type==='error' ? 'text-rose-300' : (type==='ok' ? 'text-emerald-300' : 'text-slate-300');
      el.textContent = text;
      el.className = 'text-[10px] mt-1.5 ' + cls;
    }

    function handleLearnSequenceInput(move){
      if (isAnimating) return;
      stopPlayback();
      const moves = getLessonMoves(currentLesson);
      if (!moves.length){
        setSeqCheckMsg('이 레슨에는 확인할 동작 순서가 없습니다.', 'error');
        return;
      }
      if (currentStep >= moves.length){
        setSeqCheckMsg('이미 마지막 단계까지 완료했습니다. 초기화를 눌러 다시 시작하세요.', 'info');
        return;
      }
      if (manualDirty || currentStep >= moves.length){ currentStep=0; loadCase(); }
      const expected = moves[currentStep];
      if (normalizeMove(move) !== normalizeMove(expected)){
        setSeqCheckMsg(`오류: 현재 ${currentStep+1}단계는 ${moveLabel(expected)} (${MOVE_DESCRIPTIONS[expected] || expected}) 입니다. 입력: ${moveLabel(move)}`, 'error');
        setOverlayStatus('입력 불일치', false);
        return;
      }
      const idx = currentStep;
      renderSequence(idx); renderExplain(idx);
      animateMove(move, ()=>{
        syncAfterLogicalMove(move,'lesson');
        currentStep++;
        renderSequence(-1);
        renderExplain(currentStep-1);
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

    function renderLesson(){
      $('stage-title').textContent = `${currentLesson.stage} · ${currentLesson.title.replace(/^[^·]+·\s*/,'')}`;
      $('stage-goal').textContent = `목표: ${currentLesson.goal}`;
      $('stage-precondition').textContent = currentLesson.pre || '';
      $('case-badge').textContent = currentLesson.fromCase === false ? '실전 적용' : '사례 학습';
      $('overlay-title').textContent = currentLesson.title;
      $('overlay-tip').textContent = currentLesson.tip;
      $('stage-progress').textContent = `${LESSONS[currentCourse].findIndex(l=>l.id===currentLesson.id)+1} / ${LESSONS[currentCourse].length}`;
      renderSequence(-1);
      renderExplain(-1);
      clearStaticHighlight();
    }

    function renderSequence(activeIdx=-1){
      const moves = getLessonMoves(currentLesson);
      $('step-counter').textContent = `${currentStep} / ${moves.length} 단계`;
      const chips = $('sequence-chips'); chips.innerHTML='';
      moves.forEach((move, idx) => {
        const chip=document.createElement('span');
        let cls='px-2 py-1 rounded-md border font-mono text-xs font-bold transition-all duration-150 ';
        if (idx===activeIdx) cls+='move-chip-active'; else if (idx < currentStep) cls+='move-chip-done'; else cls+='bg-slate-900 text-slate-200 border-slate-700';
        chip.className=cls; chip.textContent=moveLabel(move);
        const ko=document.createElement('small'); ko.textContent=MOVE_DESCRIPTIONS[move]||''; ko.className='block font-sans font-normal text-[10px]'; chip.appendChild(ko);
        chip.title = (currentLesson.explains && currentLesson.explains[move]) ? `${MOVE_DESCRIPTIONS[move]} — ${currentLesson.explains[move]}` : (MOVE_DESCRIPTIONS[move]||move);
        chips.appendChild(chip);
      });
      $('btn-prev').disabled = currentStep===0;
      $('btn-next').disabled = currentStep>=moves.length;
      const hi = (activeIdx>=0 ? moves[activeIdx] : moves[currentStep]);
      if (hi) showStaticHighlight(hi); else clearStaticHighlight();
    }

    function renderExplain(idx){
      const moves=getLessonMoves(currentLesson);
      if (idx < 0 || idx >= moves.length){
        $('explain-move').textContent = '-';
        $('explain-text').textContent = `이 단계의 핵심: ${currentLesson.tip}`;
        $('explain-extra').textContent = `흔한 실수: ${currentLesson.common}\n반복 조건: ${currentLesson.repeat}`;
        return;
      }
      const move=moves[idx];
      const why = (currentLesson.explains && (currentLesson.explains[move] || currentLesson.explains[move[0]])) || '이 동작은 현재 단계의 알고리즘 일부입니다.';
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

    function populateStages(){
      const sel=$('stage-select'); sel.innerHTML='';
      LESSONS[currentCourse].forEach((l,i)=>{
        const opt=document.createElement('option'); opt.value=l.id; opt.textContent=`${i+1}. ${l.title}`; sel.appendChild(opt);
      });
      sel.value=currentLesson.id;
    }

    function selectLesson(id){
      const found = LESSONS[currentCourse].find(l=>l.id===id); if(!found) return;
      stopPlayback(); stopAuto();
      currentLesson=found; currentStep=0; solutionQueue=[]; solutionIndex=0;
      loadCase(); renderLesson();
    }

    function setCourse(course){
      currentCourse = course;
      currentLesson = LESSONS[course][0];
      populateStages();
      selectLesson(currentLesson.id);
      saveStateDebounced();
    }

    // =========================================================================
    // 6. Playback
    // =========================================================================
    function stopPlayback(){ isPlaying=false; clearTimeout(playTimer); updatePlayBtnUI(); }
    function updatePlayBtnUI(){ $('btn-play').textContent = isPlaying ? '일시정지' : '재생'; }

    function playNextStep(){
      if(!isPlaying) return;
      const moves=getLessonMoves(currentLesson);
      if (currentStep >= moves.length){ stopPlayback(); setOverlayStatus('재생 완료', false); return; }
      const idx=currentStep; const move=moves[idx]; renderSequence(idx); renderExplain(idx);
      animateMove(move, ()=>{ syncAfterLogicalMove(move,'lesson'); currentStep++; renderSequence(-1); renderExplain(currentStep-1); if(isPlaying) playTimer=setTimeout(playNextStep, 220/animationSpeed); }, move);
    }

    // =========================================================================
    // 7. Practice / Solve
    // =========================================================================
    function resetScore(active){ moveCount=0; endedAt=null; scored=active; }
    function countMove(){ if(!scored || endedAt!==null) return; moveCount++; }

    function moveShortDesc(m){ return (MOVE_DESCRIPTIONS[m] || m).replace(/\s*\([^)]*\)/g, '').trim(); }
    function renderMoveLists(){
      const rest = [...cubeState.history].reverse().map(invertMove);
      let restFiltered = [...rest];
      for (const m of restored) { const idx = restFiltered.indexOf(m); if (idx !== -1) restFiltered.splice(idx, 1); }
      const list=$('restore-list');
      let current=null;
      const combined = restored.concat(restFiltered);
      list.replaceChildren(...combined.map((m,i)=>{
        const li=document.createElement('li');
        const done=i<restored.length;
        const isNext=i===restored.length;
        li.className='flex items-center gap-1 px-1 py-1 rounded border min-w-0 ' + (done ? 'text-slate-500' : (isNext ? 'text-white' : 'text-slate-200'));
        li.style.borderColor = isNext ? '#38bdf8' : '#1e293b';
        li.style.background = isNext ? '#0369a1' : (done ? 'rgba(2,6,23,.35)' : 'rgba(15,23,42,.5)');
        li.title = `${i+1}. ${moveLabel(m)} ${MOVE_DESCRIPTIONS[m]||m}${done?' (완료)':''}`;
        if(isNext) current=li;
        const no=document.createElement('span');
        no.className='restore-no font-mono shrink-0 text-right';
        no.style.opacity='.75'; no.textContent=String(i+1);
        const sym=document.createElement('span');
        sym.className='restore-sym font-mono font-bold shrink-0';
        sym.textContent=moveLabel(m);
        const desc=document.createElement('span');
        desc.className='restore-desc min-w-0';
        desc.textContent=moveShortDesc(m);
        li.append(no, sym, desc);
        if(done){
          const chk=document.createElement('span');
          chk.className='restore-chk shrink-0 ml-auto';
          chk.style.color='#34d399';
          chk.textContent='✓';
          li.append(chk);
        }
        return li;
      }));
      if(current) list.scrollTop = Math.max(0, current.offsetTop - list.offsetTop - list.clientHeight/2);
    }
    function updatePractice(){
      renderMoveLists();
      $('btn-auto-beginner').textContent = autoOn ? '일시정지' : '역순 자동 되돌리기';
      $('btn-auto-beginner').disabled = cubeState.history.length===0 && !solutionQueue.length;
      $('btn-undo').disabled = cubeState.history.length===0;
      updateCubeBadge();
    }

    function rememberUserMove(move){
      // 수동 회전 이동을 restore-list 체크용 restored에 추가하여,
      // 수동 버튼을 되돌리기 수열을 보면서 누를 때 체크 표시가 단계별로 누적되도록 함.
      restored.push(move);
      updatePractice();
    }

    function practiceTurn(move, done){
      animateMove(move, ()=>{
        invalidateSolution();
        applyMoveToFaces(cubeState.faces, move); // history에는 추가하지 않음 (섞기 이력만 보존)
        rememberUserMove(move);
        updateCubeBadge(); updatePractice(); saveStateDebounced();
        if(done) done();
      }, move);
    }

    function stopAuto(){ autoOn=false; clearTimeout(autoTimer); updatePractice(); }

    function undoOne(done){
      if(isAnimating || cubeState.history.length===0) return;
      const last = cubeState.history[cubeState.history.length-1];
      const undo = invertMove(last);
      invalidateSolution();
      animateMove(undo, ()=>{
        // logical undo: pop last and apply inverse (keeps state consistent)
        cubeState.history.pop();
        cubeState.moveCount = Math.max(0, cubeState.moveCount-1);
        applyMoveToFaces(cubeState.faces, undo); // apply inverse logically
        restored.push(undo);
        updateCubeBadge(); updatePractice(); saveStateDebounced();
        if(done) done();
      }, undo);
    }

    function autoStep(){
      if(!autoOn) return;
      if(cubeState.history.length===0){ stopAuto(); setOverlayStatus('되돌리기 완료', false); return; }
      if(isAnimating){ autoTimer=setTimeout(autoStep, 100); return; }
      undoOne(()=>{ autoTimer=setTimeout(autoStep, 150/animationSpeed); });
    }

    function scramble(){
      stopAuto(); stopPlayback(); buildCube(); resetAllLogical();
      const faces=['R','L','U','D','F','B']; let prev=''; scrambled=[]; restored=[];
      while(scrambled.length < 20){ const f=faces[Math.floor(Math.random()*6)]; if(f===prev) continue; prev=f; scrambled.push(f + ["","'","2"][Math.floor(Math.random()*3)]); }
      scrambled.forEach(m=>{ applyMoveVisual(m); CubeCore.apply(cubeState,m,'scramble'); });
      resetScore(true); updatePractice(); renderMoveLists(); setOverlayStatus('섞기 완료', false); saveStateDebounced();
    }

    // =========================================================================
    // 8. State-based solver (Beginner basic + Kociemba adapter)
    // =========================================================================
    // =========================================================================
    // 7.5 Beginner Stage Analyzer / Solver (state-based)
    // =========================================================================
    function f(state, face, idx){ return state.faces[face][idx]; }
    function cloneState(state){ return { faces: clone(state.faces), history: [...state.history], moveCount: state.moveCount||0 }; }
    function applySeq(state, seq, source='solver'){ for(const m of seq){ applyMoveToFaces(state.faces,m); state.history.push(m); state.moveCount=(state.moveCount||0)+1; state.lastSource=source; } return state; }
    function solved(state){ return CubeCore.isSolved(state); }

    function whiteCrossShapeDone(s){
      return f(s,'U',1)==='W'&&f(s,'U',3)==='W'&&f(s,'U',5)==='W'&&f(s,'U',7)==='W';
    }
    function whiteCrossDone(s){
      if(!whiteCrossShapeDone(s)) return false;
      return f(s,'F',1)==='R'&&f(s,'R',1)==='G'&&f(s,'B',1)==='O'&&f(s,'L',1)==='B';
    }
    function whiteCornersDone(s){
      if(!whiteCrossDone(s)) return false;
      const u = f(s,'U',0)==='W'&&f(s,'U',2)==='W'&&f(s,'U',6)==='W'&&f(s,'U',8)==='W';
      const sides = f(s,'F',0)==='R'&&f(s,'F',2)==='R'&&f(s,'R',0)==='G'&&f(s,'R',2)==='G'&&f(s,'B',0)==='O'&&f(s,'B',2)==='O'&&f(s,'L',0)==='B'&&f(s,'L',2)==='B';
      return u && sides;
    }
    function middleLayerDone(s){
      if(!whiteCornersDone(s)) return false;
      return f(s,'F',3)==='R'&&f(s,'F',5)==='R'&&f(s,'R',3)==='G'&&f(s,'R',5)==='G'&&f(s,'B',3)==='O'&&f(s,'B',5)==='O'&&f(s,'L',3)==='B'&&f(s,'L',5)==='B';
    }
    function yellowCrossDone(s){
      if(!middleLayerDone(s)) return false;
      return f(s,'D',1)==='Y'&&f(s,'D',3)==='Y'&&f(s,'D',5)==='Y'&&f(s,'D',7)==='Y';
    }
    function yellowEdgesAligned(s){
      if(!yellowCrossDone(s)) return false;
      return f(s,'F',7)==='R'&&f(s,'R',7)==='G'&&f(s,'B',7)==='O'&&f(s,'L',7)==='B';
    }
    function yellowCornersPositioned(s){
      if(!yellowEdgesAligned(s)) return false;
      const check = (faceA,idxA,faceB,idxB,ca,cb,cc) => {
        const set=[f(s,faceA,idxA), f(s,faceB,idxB), f(s,'D',cc)].sort().join('');
        return set === [ca,cb,'Y'].sort().join('');
      };
      return check('F',8,'R',6,'R','G',2) && check('R',8,'B',6,'G','O',8) && check('B',8,'L',6,'O','B',6) && check('L',8,'F',6,'B','R',0);
    }
    function yellowCornersOriented(s){
      if(!yellowCornersPositioned(s)) return false;
      return f(s,'D',0)==='Y'&&f(s,'D',2)==='Y'&&f(s,'D',6)==='Y'&&f(s,'D',8)==='Y';
    }

    function analyzeStage(state){
      if (solved(state)) return { id:'done', label:'완성', progress:'8/8', detail:'큐브가 완성되었습니다.' };
      if (yellowCornersOriented(state)) return { id:'b8', label:'8단계 마무리', progress:'8/8', detail:'노란 코너 방향/최종 정렬만 남았습니다.' };
      if (yellowCornersPositioned(state)) return { id:'b8', label:'8단계 · 노란 코너 방향', progress:'7/8', detail:'코너 위치는 맞고 방향을 맞추면 됩니다.' };
      if (yellowEdgesAligned(state)) return { id:'b7', label:'7단계 · 노란 코너 위치', progress:'6/8', detail:'노란 엣지 정렬 완료, 코너 위치를 맞출 차례입니다.' };
      if (yellowCrossDone(state)) return { id:'b6', label:'6단계 · 노란 엣지 정렬', progress:'5/8', detail:'노란 십자가 완료, 옆면 엣지 정렬이 필요합니다.' };
      if (middleLayerDone(state)) return { id:'b5', label:'5단계 · 노란 십자가', progress:'4/8', detail:'2층까지 완료, 윗면 노란 십자가를 만들 차례입니다.' };
      if (whiteCornersDone(state)) return { id:'b4', label:'4단계 · 두 번째 층', progress:'3/8', detail:'1층 완료, 2층 엣지를 삽입할 차례입니다.' };
      if (whiteCrossDone(state)) return { id:'b3', label:'3단계 · 흰색 코너', progress:'2/8', detail:'흰십자가 완료, 흰색 코너를 넣을 차례입니다.' };
      if (whiteCrossShapeDone(state)) return { id:'b2', label:'2단계 · 흰색 십자가 엣지 맞추기', progress:'1/8', detail:'흰색 십자가 모양 완료, 옆면 엣지 색을 센터와 맞출 차례입니다.' };
      return { id:'b1', label:'1단계 · 흰색 십자가 모양', progress:'0/8', detail:'흰색 십자가 모양부터 만드세요.' };
    }

    function tryAlgorithms(state, candidates, acceptFn, maxLen=60){
      // candidates: array of move arrays
      for (const seq of candidates){
        const t = cloneState(state);
        applySeq(t, seq);
        if (acceptFn(t)) return seq;
      }
      return null;
    }

    function solveYellowCross(state){
      const alg = parseAlgorithm("B R D R' D' B'");
      const out=[];
      for(let i=0;i<6;i++){
        if (yellowCrossDone(state)) return out;
        const seq = alg.slice();
        applySeq(state, seq); out.push(...seq);
      }
      return yellowCrossDone(state) ? out : null;
    }
    function solveYellowEdges(state){
      const alg = parseAlgorithm("R D R' D R D2 R' D");
      const out=[];
      for(let i=0;i<6;i++){
        if (yellowEdgesAligned(state)) return out;
        // try D rotations to find matching position
        let moved=false;
        for(let d=0;d<4;d++){
          const t=cloneState(state); const seq=[]; for(let k=0;k<d;k++){seq.push('D');}
          seq.push(...alg);
          applySeq(t, seq);
          if (yellowEdgesAligned(t) || (countAlignedYellowEdges(t) > countAlignedYellowEdges(state))){
            applySeq(state, seq); out.push(...seq); moved=true; break;
          }
        }
        if(!moved){ applySeq(state,alg); out.push(...alg); }
      }
      return yellowEdgesAligned(state) ? out : null;
    }
    function countAlignedYellowEdges(s){
      let n=0; if(f(s,'F',7)==='R')n++; if(f(s,'R',7)==='G')n++; if(f(s,'B',7)==='O')n++; if(f(s,'L',7)==='B')n++; return n;
    }
    function solveYellowCornerPos(state){
      const alg = parseAlgorithm("D R D' L' D R' D' L");
      const out=[];
      for(let i=0;i<12;i++){
        if (yellowCornersPositioned(state)) return out;
        applySeq(state, alg); out.push(...alg);
        // rotate D to help
        for(let d=0;d<4;d++){
          const t=cloneState(state); applySeq(t, ['D']); if (yellowCornersPositioned(t)) { applySeq(state,['D']); out.push('D'); break; }
        }
      }
      return yellowCornersPositioned(state) ? out : null;
    }
    function solveYellowCornerOri(state){
      const alg = parseAlgorithm("R' U' R U");
      const out=[];
      for(let corner=0; corner<4; corner++){
        let guard=0;
        while(f(state,'D',2)!=='Y' && guard++<6){ applySeq(state, alg); out.push(...alg); }
        if (solved(state)) return out;
        applySeq(state,['D']); out.push('D');
      }
      // final D align
      for(let i=0;i<4;i++){ if(solved(state)) return out; applySeq(state,['D']); out.push('D'); }
      return solved(state) ? out : null;
    }

    function optimizeMoves(moves){
      const turns=m=>m.endsWith('2')?2:m.endsWith("'")?3:1;
      const name=(face,t)=> face + ['','','2',"'"][t];
      const opposite={U:'D',D:'U',R:'L',L:'R',F:'B',B:'F'};
      let out = moves.slice();
      let changed = true;
      let guard = 0;
      while(changed && guard++ < 20){
        changed = false;
        // 1) 같은 면 연속 회전 합치기/상쇄
        const next = [];
        for(const m of out){
          const last = next[next.length-1];
          if(last && last[0]===m[0]){
            next.pop();
            const t=(turns(last)+turns(m))%4;
            if(t) next.push(name(m[0], t));
            changed = true;
          } else next.push(m);
        }
        out = next;
        // 2) 반대면(서로 교환 가능한 면) 사이에 낀 같은 면 회전 합치기/상쇄
        outer:
        for(let i=0;i<out.length;i++){
          const a = out[i];
          const o = opposite[a[0]];
          for(let j=i+1;j<out.length;j++){
            const b = out[j];
            let allOpp = true;
            for(let k=i+1;k<j;k++){ if(out[k][0]!==o){ allOpp=false; break; } }
            if(b[0]===a[0] && allOpp){
              const t=(turns(a)+turns(b))%4;
              const merged = t ? [name(a[0], t)] : [];
              out = out.slice(0,i).concat(merged, out.slice(i+1,j), out.slice(j+1));
              changed = true;
              break outer;
            }
          }
        }
      }
      return out;
    }

    function solveBeginnerByStages(state){
      const SOLVED = 'URFDLB'.split('').map(c=>c.repeat(9)).join('');
      const PERM = {};
      for (const b of 'URFDLB') for (const x of ['',"'",'2']){
        const faces={}; FACE_ORDER.forEach((k,n)=>faces[k]=[...Array(9).keys()].map(i=>n*9+i));
        applyMoveToFaces(faces,b+x); PERM[b+x]=FACE_ORDER.flatMap(k=>faces[k]);
      }
      const run=(st,seq)=>{ for(const m of seq){ const p=PERM[m]; st=p.map(i=>st[i]); } return st; };
      // 조각별 facelet 번호 (URFDLB 순서)
      // 흰색(U, 위) / 노랑(D, 아래) 기준
      const CROSS_SHAPE=[[7],[5],[1],[3]];
      const CROSS=[[7,19],[5,10],[1,46],[3,37]];
      const CORNERS=[[8,20,9],[6,18,38],[0,47,36],[2,45,11]];
      const MIDDLE=[[23,12],[21,41],[50,39],[48,14]];
      const TOP_EDGES=[[32,16],[34,25],[30,43],[28,52]];
      const TOP_CORNERS=[[29,26,15],[27,24,44],[33,42,53],[35,51,17]];
      const ok=(st,piece)=>piece.every(i=>st[i]===SOLVED[i]);
      const all=(st,list)=>list.every(p=>ok(st,p));

      let cur=CubeCore.toFaceletString(state).split('');
      const moves=[];
      const stages=[];
      const stageNames=['1단계 흰색 십자가 모양','2단계 흰색 십자가 엣지 맞추기','3단계 흰색 코너','4단계 두 번째 층','5단계 노란 십자가','6단계 노란 엣지 정렬','7단계 노란 코너 위치','8단계 노란 코너 방향'];
      const stageGoals=[
        '흰색 엣지 4개를 흰색 센터 주변(윗면)에 십자가 모양으로 맞춥니다.',
        '흰색 십자가 모양을 유지하며 옆면 엣지 색을 센터와 맞춥니다.',
        '흰색 코너 4개를 넣어 1층을 완성합니다.',
        '2층 엣지 4개를 삽입합니다.',
        '윗면에 노란 십자가를 만듭니다.',
        '노란 십자 옆면 색을 센터와 맞춥니다.',
        '노란 코너의 위치를 맞춥니다.',
        '노란 코너 방향을 맞춰 완성합니다.'
      ];
      function beginStage(i){ stages.push({id:'b'+(i+1), name:stageNames[i], goal:stageGoals[i], moves:[], start:moves.length}); }
      function endStage(i, okStage, note){ const stg=stages[i]; stg.moves=moves.slice(stg.start); stg.ok=okStage; if(note) stg.note=note; }

      const commit=(seq)=>{ cur=run(cur,seq); moves.push(...seq); };
      function search(macros, goal, maxDepth){
        for(let depth=0; depth<=maxDepth; depth++){
          const path=[];
          const dfs=(st,d,last)=>{
            if(d===0) return goal(st);
            for(const mc of macros){
              if(mc.length===1 && last===mc[0][0]) continue;
              path.push(mc);
              if(dfs(run(st,mc), d-1, mc.length===1?mc[0][0]:'')) return true;
              path.pop();
            }
            return false;
          };
          if(dfs(cur,depth,'')){ commit(path.flat()); return true; }
        }
        return false;
      }
      function addPieces(macros, keep, pieces, maxDepth){
        for(;;){
          const done=pieces.filter(p=>ok(cur,p));
          if(done.length===pieces.length) return true;
          if(!search(macros, st=>all(st,keep) && all(st,done) && pieces.filter(p=>ok(st,p)).length>done.length, maxDepth)) return false;
        }
      }
      const Y={F:'R',R:'B',B:'L',L:'F',U:'U',D:'D'};
      const rotations=(alg)=>{ const out=[alg.split(' ')]; for(let i=0;i<3;i++) out.push(out[i].map(m=>Y[m[0]]+m.slice(1))); return out; };
      const Dm=[['D'],["D'"],['D2']];
      const all18=Object.keys(PERM).map(m=>[m]);
      const triggers=[];
      for(const x of ['R','L','F','B']) for(const u of ['D',"D'",'D2']) triggers.push([x,u,x+"'"],[x+"'",u,x]);

      const steps = [
        ()=>addPieces(all18, [], CROSS_SHAPE, 7),
        ()=>addPieces(all18, CROSS_SHAPE, CROSS, 7),
        ()=>addPieces(Dm.concat(triggers), CROSS, CORNERS, 4),
        ()=>{ const F2=CROSS.concat(CORNERS); const inserts=rotations("D L D' L' D' F' D F").concat(rotations("D' R' D R D F D' F'")); return addPieces(Dm.concat(inserts), F2, MIDDLE, 5); },
        ()=>{ const F2L=CROSS.concat(CORNERS).concat(MIDDLE); return search(Dm.concat(rotations("F' R' D' R D F")), st=>all(st,F2L) && [28,30,32,34].every(i=>st[i]==='D'), 7); },
        ()=>{ const F2L=CROSS.concat(CORNERS).concat(MIDDLE); return search(Dm.concat(rotations("R' D' R D' R' D2 R")), st=>all(st,F2L) && all(st,TOP_EDGES), 8); },
        ()=>{ const F2L=CROSS.concat(CORNERS).concat(MIDDLE); const placed=(st,p)=>p.map(i=>st[i]).sort().join('')===p.map(i=>SOLVED[i]).sort().join(''); return search(Dm.concat(rotations("D' R' D L D' R D L'")), st=>all(st,F2L) && all(st,TOP_EDGES) && TOP_CORNERS.every(p=>placed(st,p)), 8); },
        ()=>{ for(let c=0;c<4;c++){ for(let n=0; cur[29]!=='D' && n<6; n++) commit(['R','U',"R'","U'"]); commit(["D'"]); } for(let i=0;i<3 && cur.join('')!==SOLVED;i++) commit(["D'"]); return cur.join('')===SOLVED; }
      ];

      const optimizeStages = ()=>{
        const out=[]; 
        for(const stg of stages){ stg.moves = optimizeMoves(stg.moves||[]); out.push(...stg.moves); }
        return out;
      };
      for(let i=0;i<steps.length;i++){
        beginStage(i);
        const okStep = !!steps[i]();
        endStage(i, okStep, okStep? '' : '이 단계에서 계산에 실패했습니다.');
        if(!okStep){
          const outMoves = optimizeStages();
          return {ok:false, moves:outMoves, stages, note:stageNames[i]+' 풀이 계산에 실패했습니다. 여기까지의 수열을 확인할 수 있습니다.'};
        }
      }

      const outMoves = optimizeStages();
      return {ok: cur.join('')===SOLVED, moves:outMoves, stages, note:(cur.join('')===SOLVED?('초보자 8단계 풀이 ('+outMoves.length+'수)'): '풀이 생성 후 검증에 실패했습니다.')};
    }

    // Beginner solver worker (UI freeze mitigation)
    let _beginnerWorker=null, _beginnerWorkerFailed=false, _beginnerReqId=0;
    const _beginnerPending=new Map();
    function getBeginnerWorker(){
      if(_beginnerWorkerFailed) return null;
      if(_beginnerWorker) return _beginnerWorker;
      try {
        _beginnerWorker = new Worker('./vendor/beginner-worker.js?v=' + encodeURIComponent(document.getElementById('app-version')?.textContent||''));
        _beginnerWorker.onmessage = (e)=>{
          const data=e.data||{};
          if(data.type==='solved'){ const p=_beginnerPending.get(data.id); if(p){ _beginnerPending.delete(data.id); p.resolve(data.result); } }
          else if(data.type==='error'){ const p=_beginnerPending.get(data.id); if(p){ _beginnerPending.delete(data.id); p.reject(new Error(data.error||'beginner worker error')); } }
        };
        _beginnerWorker.onerror = ()=>{ _beginnerWorkerFailed=true; for(const [id,p] of _beginnerPending){ p.reject(new Error('beginner worker error')); _beginnerPending.delete(id);} try{_beginnerWorker.terminate();}catch(_){} _beginnerWorker=null; };
        return _beginnerWorker;
      } catch(_) { _beginnerWorkerFailed=true; _beginnerWorker=null; return null; }
    }
    async function solveBeginnerByStagesAsync(state){
      const w=getBeginnerWorker();
      if(w){
        try {
          const id=++_beginnerReqId;
          return await new Promise((resolve,reject)=>{
            const timeout=setTimeout(()=>{ _beginnerPending.delete(id); reject(new Error('beginner worker timeout')); }, 60000);
            _beginnerPending.set(id,{resolve:(v)=>{clearTimeout(timeout); resolve(v);}, reject:(e)=>{clearTimeout(timeout); reject(e);} });
            w.postMessage({type:'solve', id, state:{faces: JSON.parse(JSON.stringify(state.faces)), history:(state.history||[]).slice(), moveCount:state.moveCount||0}});
          });
        } catch(_) {
          try { $('solve-stage-info').textContent = '워커를 사용할 수 없어 메인 스레드에서 계산합니다. (잠시 화면이 멈출 수 있음 · 로컬 서버 실행 권장)'; } catch(_e) {}
        }
      } else {
        try { $('solve-stage-info').textContent = '워커를 사용할 수 없어 메인 스레드에서 계산합니다. (잠시 화면이 멈출 수 있음 · 로컬 서버 실행 권장)'; } catch(_e) {}
      }
      await new Promise(r=>setTimeout(r,10));
      return solveBeginnerByStages(state);
    }

    async function solveByBeginnerState(state){
      if (CubeCore.isSolved(state)) return { ok:true, source:'beginner', moves:[], stages:[], note:'이미 완성 상태입니다.' };
      const staged = await solveBeginnerByStagesAsync(state);
      // 단계별 풀이 결과가 있으면 이력 역추적보다 우선해서 반환 (단계별 표시 보존)
      if (staged && staged.stages && staged.stages.length > 0) {
        const moves = (staged.moves||[]).slice();
        const test = cloneState(state); applySeq(test, moves);
        const solvedNow = solved(test);
        return { ok:solvedNow, source:'beginner-stage', moves, stages: staged.stages, note: solvedNow ? staged.note || '' : staged.note || '단계별 풀이 계산 중 일부 단계가 실패했습니다.' };
      }
      if (staged && staged.ok && (staged.moves||[]).length >= 0) {
        const test = cloneState(state); applySeq(test, staged.moves||[]);
        if (solved(test)) return { ok:true, source:'beginner-stage', moves: staged.moves||[], stages: staged.stages || [], note: staged.note || '' };
      }
      if (state.history.length > 0) {
        const moves = [...state.history].reverse().map(invertMove);
        const test = cloneState(state); applySeq(test, moves);
        if (solved(test)) return { ok:true, source:'beginner-history', moves, stages:[], note:'단계해법 실패로 이력 역추적 풀이를 사용했습니다.' };
      }
      return { ok:false, source:'beginner-stage', moves: (staged && staged.moves) || [], stages: (staged && staged.stages) || [], note: (staged && staged.note) || '초보자 단계해법 계산 실패. Kociemba를 사용하세요.' };
    }

    // Optional adapter: cube.js (worker first, main-thread fallback)
    let _cubeWorker = null;
    let _cubeWorkerReady = false;
    let _cubeWorkerFailed = false;
    let _cubeWorkerInitPromise = null;
    let _solveReqId = 0;
    const _solvePending = new Map();

    function getCubeWorker(){
      if (_cubeWorkerFailed) return null;
      if (_cubeWorker) return _cubeWorker;
      try {
        _cubeWorker = new Worker('./vendor/solver-worker.js?v=' + encodeURIComponent(document.getElementById('app-version')?.textContent||''));
        _cubeWorker.onmessage = (e) => {
          const data = e.data || {};
          if (data.type === 'ready') { _cubeWorkerReady = true; return; }
          if (data.type === 'solved') { const p = _solvePending.get(data.id); if (p) { _solvePending.delete(data.id); p.resolve(String(data.solution || '')); } return; }
          if (data.type === 'error') {
            if (data.id && _solvePending.has(data.id)) { const p = _solvePending.get(data.id); _solvePending.delete(data.id); p.reject(new Error(data.error || 'worker error')); }
            else { _cubeWorkerFailed = true; try { _cubeWorker.terminate(); } catch(_) {} _cubeWorker = null; }
          }
        };
        _cubeWorker.onerror = () => { _cubeWorkerFailed = true; for (const [id,p] of _solvePending) { p.reject(new Error('solver worker error')); _solvePending.delete(id); } try { _cubeWorker && _cubeWorker.terminate(); } catch(_) {} _cubeWorker = null; };
        return _cubeWorker;
      } catch (e) { _cubeWorkerFailed = true; _cubeWorker = null; return null; }
    }

    async function initCubeWorker(){
      const w = getCubeWorker();
      if (!w) return false;
      if (_cubeWorkerReady) return true;
      if (_cubeWorkerInitPromise) return _cubeWorkerInitPromise;
      _cubeWorkerInitPromise = new Promise((resolve) => {
        const timeout = setTimeout(()=>{ _cubeWorkerFailed = true; try{w.terminate();}catch(_){} _cubeWorker=null; resolve(false); }, 15000);
        const onMsg = (e) => {
          const data = e.data || {};
          if (data.type === 'ready') { clearTimeout(timeout); w.removeEventListener('message', onMsg); _cubeWorkerReady = true; resolve(true); }
          if (data.type === 'error' && !data.id) { clearTimeout(timeout); w.removeEventListener('message', onMsg); _cubeWorkerFailed = true; try{w.terminate();}catch(_){} _cubeWorker=null; resolve(false); }
        };
        w.addEventListener('message', onMsg);
        try { w.postMessage({ type:'init' }); } catch(_) { clearTimeout(timeout); _cubeWorkerFailed=true; resolve(false); }
      });
      return _cubeWorkerInitPromise;
    }

    async function solveWithWorker(facelets){
      const ok = await initCubeWorker();
      const w = getCubeWorker();
      if (!ok || !w) throw new Error('worker unavailable');
      const id = ++_solveReqId;
      return await new Promise((resolve, reject) => {
        const timeout = setTimeout(()=>{ _solvePending.delete(id); reject(new Error('solver timeout')); }, 60000);
        _solvePending.set(id, { resolve:(v)=>{ clearTimeout(timeout); resolve(v); }, reject:(e)=>{ clearTimeout(timeout); reject(e); } });
        w.postMessage({ type:'solve', id, facelets });
      });
    }

    function ensureCubeJsAdapter(){
      if (window.KociembaSolver && typeof window.KociembaSolver.solve === 'function') return window.KociembaSolver;
      if (window.Cube && typeof window.Cube.fromString === 'function') {
        window.KociembaSolver = {
          async solve(facelets){
            try {
              const res = await solveWithWorker(facelets);
              return String(res || '').trim().split(/\s+/).filter(Boolean);
            } catch (_) {
              if (!window.Cube._solverReady) {
                $('solve-status').textContent = '솔버 초기화 중(첫 실행 시 잠시 걸릴 수 있음)...';
                await new Promise(r=>setTimeout(r, 20));
                if (typeof window.Cube.initSolver === 'function') window.Cube.initSolver();
                window.Cube._solverReady = true;
              }
              const c = window.Cube.fromString(facelets);
              const result = c.solve();
              return String(result || '').trim().split(/\s+/).filter(Boolean);
            }
          }
        };
        return window.KociembaSolver;
      }
      return null;
    }

    async function solveByKociemba(state){
      if (CubeCore.isSolved(state)) return { ok:true, source:'kociemba', moves:[], note:'이미 완성 상태입니다.' };
      const facelets = CubeCore.toFaceletString(state);
      const validation = CubeCore.validate(state);
      if(!validation.ok) return { ok:false, source:'kociemba', moves:[], note:'큐브 상태가 유효하지 않습니다: ' + validation.errors.join(' / ') };
      const solver = ensureCubeJsAdapter() || window.KociembaSolver;
      if (solver && typeof solver.solve === 'function'){
        try {
          $('solve-status').textContent = 'Kociemba/cube.js 풀이 계산 중... (첫 실행은 테이블 계산으로 조금 걸릴 수 있음)';
          const res = await solver.solve(facelets);
          const moves = Array.isArray(res) ? res.map(normalizeMove).filter(Boolean) : parseAlgorithm(String(res));
          const test = CubeCore.cloneState(state); CubeCore.applyAlg(test, moves, 'solver');
          if (!CubeCore.isSolved(test)) return { ok:false, source:'kociemba/cube.js', moves, note:'Kociemba/cube.js 결과를 검증했지만 완성되지 않았습니다. (facelet 매핑/라이브러리 호환 확인 필요)' };
          return { ok:true, source:'kociemba/cube.js', moves, note:`풀이 ${moves.length}수 (워커 우선)` };
        } catch(e){
          const msg = (e && e.message) ? e.message : String(e);
          return { ok:false, source:'kociemba', moves:[], note:'Kociemba/cube.js 실행 오류: ' + msg };
        }
      }
      return { ok:false, source:'kociemba', moves:[], note:'Kociemba 어댑터가 없습니다. vendor/cube.js, vendor/solve.js를 확인하거나 window.KociembaSolver.solve(facelets)를 등록하세요.' };
    }

    function setSolution(moves, source, note, stages=null){
      solutionQueue = (moves||[]).slice();
      solutionIndex=0;
      solutionSource=source;
      collapsedSolveStages.clear();
      _lastAutoCollapseActiveKey = undefined;
      solutionStages = Array.isArray(stages) ? stages.map((st,i)=>({
        id: st.id || ('s'+(i+1)),
        name: st.name || ('단계 '+(i+1)),
        goal: st.goal || '',
        moves: Array.isArray(st.moves) ? st.moves.slice() : [],
        ok: st.ok !== false,
        note: st.note || ''
      })) : [];
      activeSolveStage = 0;
      $('solve-status').textContent = note || '';
      $('solve-stage-info').textContent = solutionStages.length ? ('단계별 풀이 ' + solutionStages.length + '개 단계') : (moves && moves.length ? '단계 정보 없음 (전체 수열만 표시)' : '');
      if($('solve-explain')) $('solve-explain').textContent = '';
      renderSolutionMoves(-1);
    }

    function flatStageRanges(){
      const ranges=[]; let pos=0;
      for(let i=0;i<solutionStages.length;i++){
        const len=Math.min((solutionStages[i].moves||[]).length, Math.max(0, solutionQueue.length-pos));
        ranges.push({idx:i, start:pos, end:pos+len});
        pos+=len;
      }
      // if stages don't cover all moves, add tail
      if(pos < solutionQueue.length) ranges.push({idx:solutionStages.length, start:pos, end:solutionQueue.length, tail:true});
      return ranges;
    }
    function stageForIndex(moveIndex){
      const ranges=flatStageRanges();
      for(const r of ranges){ if(moveIndex>=r.start && moveIndex<r.end) return r; }
      return ranges[ranges.length-1] || {idx:0,start:0,end:solutionQueue.length};
    }
    function renderSolutionMoves(highlightIndex=-1){
      const host=$('solve-moves');
      const autoWrap=$('solve-auto-collapse-wrap');
      if(autoWrap) autoWrap.hidden = !(solutionQueue.length && solutionStages.length);
      if(!solutionQueue.length){ host.innerHTML='<div class="text-slate-500">풀이 수열이 없습니다.</div>'; return; }
      if(!solutionStages.length){
        host.onclick = (ev)=>{ const el = ev.target && ev.target.closest ? ev.target.closest('.move-chip-click') : null; if(!el) return; const idx=Number(el.dataset.moveIdx); const m=solutionQueue[idx]; if(m){ try { if(mode==='solve'){ renderSolveExplain(m, '풀이 수열 '+(idx+1)+'번째 동작'); $('solve-status').textContent='미리보기: '+(idx+1)+'번째 '+moveLabel(m)+' ('+(MOVE_DESCRIPTIONS[m]||m)+')'; } else { renderExplainForMove(m, '풀이 수열 '+(idx+1)+'번째 동작'); $('solve-status').textContent='미리보기: '+(idx+1)+'번째 '+moveLabel(m)+' ('+(MOVE_DESCRIPTIONS[m]||m)+')'; } } catch(_e){} } };
        host.innerHTML = '<div class="mb-1 text-slate-400">총 '+solutionQueue.length+'수</div>' +
          '<div class="font-mono break-words leading-6">' + solutionQueue.map((m,i)=>{
            const cls = i===highlightIndex ? 'move-chip-active' : (i<highlightIndex ? 'move-chip-done' : 'bg-slate-900 text-slate-300 border-slate-700');
            return '<span data-move-idx="'+i+'" class="move-chip-click inline-block px-1.5 py-0.5 mr-1 mb-1 rounded border text-[10px] cursor-pointer '+cls+'">'+m+'</span>';
          }).join('') + '</div>';
        return;
      }
      host.onclick = null;
      const ranges=flatStageRanges();
      host.innerHTML='';
      const total=document.createElement('div');
      total.className='text-slate-400 mb-1';
      total.textContent='총 '+solutionQueue.length+'수 · '+solutionStages.length+'단계 (단계 제목을 클릭해 접기/펼치기)';
      host.appendChild(total);
      const highlightedRange = highlightIndex>=0 ? (ranges.find(x=>highlightIndex>=x.start && highlightIndex<x.end) || null) : null;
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
      ranges.forEach((r)=>{
        const st = r.tail ? {name:'기타/남은 수열', goal:'단계 분류에 포함되지 않은 수열', ok:true} : solutionStages[r.idx];
        const stageKey = r.tail ? 'tail' : String(r.idx);
        const collapsed = collapsedSolveStages.has(stageKey);
        const wrap=document.createElement('div');
        wrap.className='border border-slate-700/70 rounded-md p-2 bg-slate-950/30';
        const head=document.createElement('button');
        head.type='button';
        head.className='collapse-head';
        head.title='단계 접기/펼치기';
        head.setAttribute('aria-expanded', String(!collapsed));
        const title=document.createElement('div');
        title.className='text-[11px] font-semibold ' + (st.ok===false ? 'text-rose-300' : 'text-slate-200');
        title.textContent = st.name + ' (' + (r.end-r.start) + '수)';
        const badge=document.createElement('span');
        const active = !r.tail && r.idx===activeIdx && activeIdx < solutionStages.length;
        const done = !r.tail && !active && (r.idx < activeIdx || activeIdx >= solutionStages.length);
        badge.className='text-[10px] px-1.5 py-0.5 rounded border ' + (active ? 'border-amber-400/60 text-amber-200 bg-amber-500/10' : (done ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10' : 'border-slate-700 text-slate-500'));
        badge.textContent = active ? '현재' : (st.ok===false ? '실패' : (done ? '완료' : '대기'));
        const icon=document.createElement('span');
        icon.className='text-[10px] text-slate-400';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = collapsed ? '▸' : '▾';
        const meta=document.createElement('span');
        meta.style.cssText='display:flex;align-items:center;gap:6px;flex-shrink:0';
        meta.append(badge, icon);
        head.append(title, meta);
        const body=document.createElement('div');
        body.id = 'solve-stage-body-' + stageKey;
        body.className='mt-1';
        body.hidden = collapsed;
        head.setAttribute('aria-controls', body.id);
        head.addEventListener('click', ()=>{
          const nowCollapsed = !collapsedSolveStages.has(stageKey);
          if (nowCollapsed) collapsedSolveStages.add(stageKey); else collapsedSolveStages.delete(stageKey);
          body.hidden = nowCollapsed;
          icon.textContent = nowCollapsed ? '▸' : '▾';
          head.setAttribute('aria-expanded', String(!nowCollapsed));
        });
        const goal=document.createElement('div');
        goal.className='text-[10px] text-slate-400 mb-1';
        goal.textContent=st.goal || '';
        const chips=document.createElement('div');
        chips.className='font-mono break-words leading-6';
        for(let i=r.start;i<r.end;i++){
          const m=solutionQueue[i];
          if(m===undefined) continue;
          const sp=document.createElement('span');
          const cls = i===highlightIndex ? 'move-chip-active' : (i<highlightIndex ? 'move-chip-done' : 'bg-slate-900 text-slate-300 border-slate-700');
          sp.className='inline-block px-1.5 py-0.5 mr-1 mb-1 rounded border text-[10px] '+cls;
          sp.textContent=moveLabel(m);
          sp.dataset.moveIdx = String(i);
          sp.classList.add('move-chip-click','cursor-pointer');
          sp.title = (MOVE_DESCRIPTIONS[m]||m) + ' (클릭해서 설명 보기)';
          sp.addEventListener('click', ()=>{ try { renderExplainForMove(m, '풀이 수열 '+(i+1)+'번째 동작'); $('solve-status').textContent = '미리보기: '+(i+1)+'번째 '+moveLabel(m)+' ('+(MOVE_DESCRIPTIONS[m]||m)+')'; } catch(_e){} });
          chips.appendChild(sp);
        }
        if(r.end===r.start){ const none=document.createElement('span'); none.className='text-slate-500'; none.textContent='(수열 없음)'; chips.appendChild(none); }
        if(st.goal) body.appendChild(goal);
        body.appendChild(chips);
        wrap.appendChild(head); wrap.appendChild(body);
        host.appendChild(wrap);
      });
      // scroll active into view
      const activeChip = host.querySelector('.move-chip-active');
      if(activeChip) activeChip.scrollIntoView({block:'nearest'});
    }

    async function playSolutionRange(endExclusive, label){
      if (!solutionQueue.length) { $('solve-status').textContent='재생할 풀이가 없습니다. 먼저 "초보자 풀이 생성" 또는 "Kociemba 요청"을 눌러주세요.'; return; }
      if (isAnimating) { $('solve-status').textContent='애니메이션 진행 중입니다. 잠시 후 다시 시도하세요.'; return; }
      stopPlayback(); stopAuto();
      isPlaying=true; updatePlayBtnUI();
      let stageStopped=false;
      try {
        while (isPlaying && solutionIndex < Math.min(endExclusive, solutionQueue.length)){
          if (isAnimating){ await new Promise(r=>setTimeout(r,60)); continue; }
          const mv = solutionQueue[solutionIndex++];
          renderSolveExplain(mv, '자동 풀이('+solutionSource+') '+solutionIndex+'/'+solutionQueue.length);
          renderSolutionMoves(solutionIndex-1);
          const rg = stageForIndex(solutionIndex-1);
          const st = solutionStages[rg.idx];
          if(st) $('solve-stage-info').textContent = '현재 단계: ' + st.name + ' (' + (solutionIndex-rg.start) + '/' + (rg.end-rg.start) + ')';
          const played = await new Promise(resolve => {
            const ok = animateMove(mv, ()=>{ syncAfterLogicalMove(mv,'solver'); updatePractice(); resolve(true); }, mv);
            if (!ok) { syncAfterLogicalMove(mv,'solver'); updatePractice(); resolve(false); }
          });
          await new Promise(r=>setTimeout(r, (played ? 180 : 40) / animationSpeed));
          if (solutionIndex < solutionQueue.length && solutionStages.length && $('chk-stage-stop') && $('chk-stage-stop').checked) {
            const rg = stageForIndex(solutionIndex - 1);
            if (solutionIndex >= rg.end) {
              const nextSt = solutionStages[rg.idx + 1];
              activeSolveStage = rg.idx + 1;
              $('solve-stage-info').textContent = (solutionStages[rg.idx] ? solutionStages[rg.idx].name : '단계') + ' 완료' + (nextSt ? ' · 다음: ' + nextSt.name : '');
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
        if (solutionIndex >= solutionQueue.length){
          const done = CubeCore.isSolved(cubeState);
          $('solve-status').textContent = done ? ('풀이 완료 ('+solutionSource+')') : ('풀이 재생 종료 ('+solutionSource+') - 아직 미완성 상태입니다.');
          if (done) { cubeState.history = []; cubeState.moveCount = 0; scrambled = []; restored = []; }
        } else if (!stageStopped) {
          $('solve-status').textContent = (label||'재생 일시 정지') + ' ('+solutionIndex+'/'+solutionQueue.length+')';
        }
      } finally {
        isPlaying=false; updatePlayBtnUI();
      }
    }

    async function playSolution(){
      return playSolutionRange(solutionQueue.length, '정지됨');
    }

    async function playCurrentStage(){
      if(!solutionStages.length){
        // no stages: play all
        return playSolution();
      }
      const ranges=flatStageRanges();
      let r = ranges.find(x=>solutionIndex>=x.start && solutionIndex < x.end);
      if(!r) r = ranges.find(x=>x.idx===activeSolveStage) || ranges[0];
      activeSolveStage = r.idx;
      $('solve-status').textContent = '선택한 단계 재생 중...';
      await playSolutionRange(r.end, '단계 재생 완료');
    }

    function fillExplainPanel(move, contextTitle){
      $('explain-move').textContent = move;
      $('explain-text').textContent =
'현재 동작: '+move+'\n'+
'의미: '+(MOVE_DESCRIPTIONS[move] || move)+'\n'+
'회전 면: '+move[0]+'면\n'+
'방향/각도: '+moveDirKorean(move)+' / '+(move.endsWith('2') ? '180°' : '90°')+'\n\n'+
'왜 이 동작을 하나요?\n- '+contextTitle+'\n\n'+
'다음에 기대되는 변화:\n- 해당 풀이 수열의 다음 상태로 진행됩니다.';
      $('explain-extra').textContent = '풀이 재생 중에는 현재 동작이 무엇을 의미하는지 중심으로 표시됩니다.';
    }
    function renderExplainForMove(move, contextTitle){
      showPanel('learn');
      fillExplainPanel(move, contextTitle);
    }
    function renderSolveExplain(move, contextTitle){
      fillExplainPanel(move, contextTitle);
      const el=$('solve-explain');
      if(el) el.textContent = '현재 동작: ' + move + ' · ' + (MOVE_DESCRIPTIONS[move] || move) + ' [' + moveDirKorean(move) + ']';
    }

    // Solve panel
    function syncActiveStageWithAnalysis(st){
      if(!solutionStages.length) return;
      const idx = st.id === 'done' ? solutionStages.length : solutionStages.findIndex(x=>x.id===st.id);
      if(idx>=0){ activeSolveStage = idx; renderSolutionMoves(-1); }
    }
    $('btn-analyze').addEventListener('click', ()=>{
      const st = analyzeStage(cubeState);
      $('solve-status').textContent = '현재 상태: '+st.label+' ('+st.progress+') - '+st.detail;
      $('solve-stage-info').textContent = '추천: ' + (recommendLessonId(st.id));
      syncActiveStageWithAnalysis(st);
      _inputUndoStack=[]; renderColorInputFaces(clone(cubeState.faces));
      $('color-input-status').textContent = '현재 큐브 상태를 실물 큐브 입력에 반영했습니다. (' + st.label + ')';
    });
    let _beginnerSolveSeq = 0;
    async function generateBeginnerSolution(options={}){
      const runSeq = ++_beginnerSolveSeq;
      const target = cloneState(cubeState);
      const st = analyzeStage(target);
      $('solve-status').textContent = '상태 분석: '+st.label+' ('+st.progress+') · 초보자 풀이 계산 중...';
      await new Promise(r=>setTimeout(r, 20));
      try {
        const res = await solveByBeginnerState(target);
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
    $('btn-solve-beginner').addEventListener('click', async ()=>{
      await generateBeginnerSolution();
    });
    $('chk-auto-collapse').addEventListener('change', e=>{
      autoCollapseSolveStages = !!e.target.checked;
      _lastAutoCollapseActiveKey = undefined;
      if (!autoCollapseSolveStages) collapsedSolveStages.clear();
      renderSolutionMoves(-1);
    });
    $('btn-solve-kociemba').addEventListener('click', async ()=>{
      $('solve-status').textContent='Kociemba 풀이 요청 중...';
      const res = await solveByKociemba(cubeState); setSolution(res.moves, res.source, res.note, null);
    });
    $('btn-solve-play').addEventListener('click', ()=>{ playSolution(); });
    $('btn-solve-stage').addEventListener('click', ()=>{ playCurrentStage(); });
    $('btn-solve-stop').addEventListener('click', ()=>{ isPlaying=false; stopPlayback(); stopAuto(); $('solve-status').textContent='정지됨'; });

    // Real cube input
    $('btn-color-load').addEventListener('click', ()=>{ _inputUndoStack=[]; renderColorInputFaces(clone(cubeState.faces)); $('color-input-status').textContent='현재 큐브 상태를 입력판에 불러왔습니다.'; });
    $('btn-color-reset').addEventListener('click', ()=>{ _inputUndoStack=[]; renderColorInputFaces(makeSolvedFaces()); $('color-input-status').textContent='완성 상태로 초기화했습니다.'; });
    $('btn-color-check').addEventListener('click', ()=>{ const v=validateInputFaces(getInputFaces()); $('color-input-status').textContent = v.ok ? '검사 통과: 색상/조각/꼬임/순열이 모두 올바릅니다.' : ('검사 실패: ' + v.errors.join(' / ')); });
    $('btn-color-apply').addEventListener('click', ()=>{ if(applyInputFaces()) _inputUndoStack=[]; });
    $('btn-color-undo').addEventListener('click', ()=>{
      const last=_inputUndoStack.pop();
      if(!last){ $('color-input-status').textContent='되돌릴 변경이 없습니다.'; return; }
      const el=document.querySelector('#color-input-grid [data-face="'+last.face+'"][data-idx="'+last.idx+'"]');
      if(!el) return;
      setCellColor(el, last.color);
      updateColorPaletteCounts();
      $('color-input-status').textContent='마지막 변경을 되돌렸습니다.' + (last.color ? ' ('+paintColorName(last.color)+' '+getInputColorCounts()[last.color]+'/9)' : '');
    });
    $('btn-color-toggle').addEventListener('click', ()=>{
      const body=$('color-input-body');
      const willCollapse = !body.hidden;
      body.hidden = willCollapse;
      $('btn-color-toggle').setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
      $('color-toggle-icon').textContent = willCollapse ? '▸' : '▾';
    });
    $('btn-color-save').addEventListener('click', ()=>{
      try {
        const payload = buildStatePayload();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        downloadStateJSON(payload);
        $('color-input-status').textContent='실물 큐브 입력 상태를 JSON 파일로 저장했습니다. ('+STATE_JSON_FILENAME+')';
      } catch(e) {
        $('color-input-status').textContent='저장 실패: '+e.message;
      }
    });
    $('btn-color-load-saved').addEventListener('click', ()=>{ $('color-json-file').click(); });
    $('color-json-file').addEventListener('change', e=>{
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const reader = new FileReader();
      reader.onload = ()=>{
        try {
          applyLoadedStateJSON(String(reader.result));
          $('color-input-status').textContent='JSON 파일에서 실물 큐브 입력 상태를 불러왔습니다. 초보자 풀이를 자동으로 생성하는 중...';
          if (mode === 'solve') generateBeginnerSolution({trigger:'load'});
        } catch(err) {
          $('color-input-status').textContent='불러오기 실패: '+(err && err.message ? err.message : err);
        }
      };
      reader.onerror = ()=>{ $('color-input-status').textContent='불러오기 실패: 파일을 읽을 수 없습니다.'; };
      reader.readAsText(f);
    });

let saveTimer=null;
    function saveStateDebounced(){ clearTimeout(saveTimer); saveTimer=setTimeout(saveState, 250); }
    const STATE_JSON_FILENAME = 'rubiks-cube-state.json';
    function buildStatePayload(){
      return { version:1, savedAt:new Date().toISOString(), settings:{animationSpeed}, learning:{course:currentCourse, lessonId:currentLesson.id}, practice:{faces:cubeState.faces, history:cubeState.history, scrambled, moveCount:cubeState.moveCount}, stats };
    }
    function downloadStateJSON(payload = buildStatePayload()){
      const blob = new Blob([JSON.stringify(payload, null, 2)], {type:'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = STATE_JSON_FILENAME;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(url), 1000);
    }
    function saveState(){
      try{
        const payload = buildStatePayload();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        $('storage-status').textContent = '저장됨: ' + new Date().toLocaleTimeString();
      }catch(e){ $('storage-status').textContent = '저장 실패: ' + e.message; }
    }
    function loadState(){
      try{
        const raw = localStorage.getItem(STORAGE_KEY); if(!raw) return;
        const p = JSON.parse(raw);
        if (p.settings && typeof p.settings.animationSpeed==='number') { animationSpeed=p.settings.animationSpeed; $('speed-slider').value=String(animationSpeed); $('speed-value').textContent=animationSpeed.toFixed(1)+'x'; }
        if (p.learning && p.learning.course && LESSONS[p.learning.course]) currentCourse=p.learning.course;
        if (p.learning && p.learning.lessonId){ const found=LESSONS[currentCourse].find(l=>l.id===p.learning.lessonId); if(found) currentLesson=found; }
        if (p.practice && p.practice.faces){ const v=validateFaces(p.practice.faces); if(v.ok){ cubeState.faces=p.practice.faces; cubeState.history=Array.isArray(p.practice.history)?p.practice.history.filter(normalizeMove):[]; cubeState.moveCount=p.practice.moveCount||cubeState.history.length; scrambled=Array.isArray(p.practice.scrambled)?p.practice.scrambled:[]; } }
        if (p.stats) Object.assign(stats, p.stats);
        $('storage-status').textContent = '저장된 상태를 불러왔습니다.';
      }catch(e){ $('storage-status').textContent = '저장 데이터 로드 실패: ' + e.message; }
    }
    function exportState(){ const data=localStorage.getItem(STORAGE_KEY) || JSON.stringify({version:1,cube:cubeState,stats}); const blob=new Blob([data],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='rubiks-cube-state.json'; a.click(); URL.revokeObjectURL(a.href); }
    function importState(file){ const reader=new FileReader(); reader.onload=()=>{ try{ const p=JSON.parse(String(reader.result)); if(p.practice && p.practice.faces){ const v=validateFaces(p.practice.faces); if(!v.ok) throw new Error(v.errors.join(' / ')); } localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); loadState(); rebuildVisualFromLogical(); renderLesson(); updatePractice(); renderStats(); $('storage-status').textContent='가져오기 완료'; }catch(e){ $('storage-status').textContent='가져오기 실패: '+e.message; } }; reader.readAsText(file); }
    function applyLoadedStateJSON(text){
      const p = JSON.parse(String(text));
      let faces = p && p.practice && p.practice.faces;
      let payload = p;
      // 예전/대체 형식({cube:{faces,...}})도 허용
      if (!faces && p && p.cube && p.cube.faces){
        faces = p.cube.faces;
        payload = { version:p.version||1, savedAt:p.savedAt||new Date().toISOString(), practice:{ faces, history:Array.isArray(p.cube.history)?p.cube.history:[], moveCount:p.cube.moveCount||0, scrambled:[] }, stats:p.stats };
      }
      if (!faces) throw new Error('JSON 파일에 큐브 면 데이터(practice.faces)가 없습니다.');
      const v = validateFaces(faces);
      if (!v.ok) throw new Error(v.errors.join(' / '));
      stopPlayback(); stopAuto();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      loadState();
      solutionQueue=[]; solutionIndex=0; solutionStages=[]; activeSolveStage=0;
      rebuildVisualFromLogical();
      renderLesson();
      updatePractice();
      renderStats();
      renderSolutionMoves(-1);
      _inputUndoStack=[];
      renderColorInputFaces(clone(cubeState.faces));
    }

    // =========================================================================
    // 10. Visual sync / helpers
    // =========================================================================
    function rebuildVisualFromLogical(){
      // 논리 면 상태(54 스티커)에서 3D를 직접 구성: 이동 이력 재생과 무관하게 항상 일치
      buildCubeFromFaces(cubeState.faces);
      updateCubeBadge();
    }

    function renderStats(){
      const lines = [
        `총 완료 횟수: ${stats.totalSolves}`,
        `최고 기록: ${stats.bestTimeMs==null ? '-' : (stats.bestTimeMs/1000).toFixed(1)+'초'}`,
        `평균 기록: ${stats.avgTimeMs==null ? '-' : (stats.avgTimeMs/1000).toFixed(1)+'초'}`,
        `누적 이동 수: ${stats.totalMoves}`,
        `현재 논리 이동 수: ${cubeState.moveCount}`,
        `코어 자가진단: ${stats.selfTest || '미실행'}`
      ];
      $('stats-box').innerHTML = lines.map(l=>`<div>${l}</div>`).join('');
    }

    function selfTest(){
      const results=[];
      const t1 = CubeCore.create(); ['R','R','R','R'].forEach(m=>CubeCore.apply(t1,m)); results.push(['R4 복원', CubeCore.isSolved(t1)]);
      const t2 = CubeCore.create(); ['U','U','U','U'].forEach(m=>CubeCore.apply(t2,m)); results.push(['U4 복원', CubeCore.isSolved(t2)]);
      const t3 = CubeCore.create(); ['R',"R'"].forEach(m=>CubeCore.apply(t3,m)); results.push(["R R' 복원", CubeCore.isSolved(t3)]);
      const t4 = CubeCore.create(); ['R2','R2'].forEach(m=>CubeCore.apply(t4,m)); results.push(['R2 R2 복원', CubeCore.isSolved(t4)]);
      const t5 = CubeCore.create(); const seq=[]; const faces=['R','U','F','L','D','B']; for(let i=0;i<25;i++){ seq.push(faces[i%6]+["","'","2"][i%3]); }
      seq.forEach(m=>CubeCore.apply(t5,m)); const inv=[...seq].reverse().map(invertMove); inv.forEach(m=>CubeCore.apply(t5,m)); results.push(['25수 섞기+역수열 복원', CubeCore.isSolved(t5)]);
      const ok = results.every(r=>r[1]);
      stats.selfTest = (ok?'통과':'실패') + ' (' + results.map(r=>`${r[0]}:${r[1]?'OK':'NG'}`).join(', ') + ')';
      renderStats(); saveStateDebounced();
      $('storage-status').textContent = '자가진단 ' + (ok?'통과':'실패');
      return ok;
    }

    // =========================================================================
    // 11. UI wiring
    // =========================================================================
    function showPanel(tab){
      const tabChanged = mode !== tab;
      mode = tab;
      document.querySelectorAll('.tab-btn').forEach(b=>{ const on=b.dataset.tab===tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true':'false'); });
      $('panel-learn').hidden = tab!=='learn';
      $('panel-practice').hidden = tab!=='practice';
      $('panel-solve').hidden = tab!=='solve';
      $('panel-stats').hidden = tab!=='stats';
      $('manual-rotate-card').hidden = true;
      if (tab==='practice') updatePractice();
      if (tab==='stats') renderStats();
      setOverlayStatus('대기 중', false);
      updateHelpButton(tab, tabChanged);
      if (helpOpen) renderHelpModal(tab);
    }

    // Tabs
    document.querySelectorAll('.tab-btn').forEach(btn=>btn.addEventListener('click', ()=>{
      stopPlayback(); stopAuto();
      showPanel(btn.dataset.tab);
      if (btn.dataset.tab==='learn') { renderLesson(); setOverlayStatus('학습 모드', false); }
      if (btn.dataset.tab==='practice') { $('overlay-title').textContent='자유 연습'; $('overlay-tip').textContent='섞기 후 직접 돌리거나 역순 되돌리기를 사용하세요. 논리 상태와 3D가 동기화됩니다.'; }
      if (btn.dataset.tab==='solve') { $('overlay-title').textContent='자동 풀이'; $('overlay-tip').textContent='현재 큐브 상태를 분석해 풀이 수열을 생성합니다.'; }
      if (btn.dataset.tab==='stats') { $('overlay-title').textContent='통계/저장'; $('overlay-tip').textContent='학습 기록과 저장 상태를 확인합니다.'; }
    }));

    // Course/stage
    $('course-select').addEventListener('change', e=> setCourse(e.target.value));
    $('stage-select').addEventListener('change', e=> selectLesson(e.target.value));

    // Playback
    $('btn-play').addEventListener('click', ()=>{
      if (isPlaying) { stopPlayback(); return; }
      if (isAnimating) return;
      const moves=getLessonMoves(currentLesson);
      if (manualDirty || currentStep >= moves.length){ currentStep=0; loadCase(); }
      isPlaying=true; updatePlayBtnUI(); playNextStep();
    });
    $('btn-next').addEventListener('click', ()=>{
      stopPlayback(); if(isAnimating) return; const moves=getLessonMoves(currentLesson); if(currentStep>=moves.length) return;
      if (manualDirty) { loadCase(); }
      const idx=currentStep; const move=moves[idx]; renderSequence(idx); renderExplain(idx);
      animateMove(move, ()=>{ syncAfterLogicalMove(move,'lesson'); currentStep++; renderSequence(-1); renderExplain(currentStep-1); saveStateDebounced(); }, move);
    });
    $('btn-prev').addEventListener('click', ()=>{
      stopPlayback(); if(isAnimating || currentStep<=0) return;
      const prevIdx=currentStep-1; const undo=invertMove(getLessonMoves(currentLesson)[prevIdx]); renderSequence(prevIdx); renderExplain(prevIdx);
      animateMove(undo, ()=>{ // logical undo of that lesson move
        // remove last logical move if it matches
        if (cubeState.history.length && cubeState.history[cubeState.history.length-1] === getLessonMoves(currentLesson)[prevIdx]) { cubeState.history.pop(); cubeState.moveCount=Math.max(0,cubeState.moveCount-1); applyMoveToFaces(cubeState.faces, undo); }
        else { syncAfterLogicalMove(undo,'lesson-undo'); }
        currentStep--; renderSequence(-1); renderExplain(Math.max(0,currentStep-1)); updateCubeBadge(); saveStateDebounced();
      }, undo);
    });
    $('btn-reset').addEventListener('click', ()=>{ stopPlayback(); currentStep=0; loadCase(); });

    $('btn-reset-camera').addEventListener('click', ()=>{ if(!threeReady) return; camera.position.set(DEFAULT_CAM_POS.x,DEFAULT_CAM_POS.y,DEFAULT_CAM_POS.z); controls.target.set(0,0,0); controls.update(); });
    $('tip-overlay').addEventListener('click', ()=>{ $('tip-overlay').classList.toggle('expanded'); });
    $('speed-slider').addEventListener('input', e=>{ animationSpeed=parseFloat(e.target.value); $('speed-value').textContent=animationSpeed.toFixed(1)+'x'; saveStateDebounced(); });
    document.querySelectorAll('#face-direction-labels .face-dir-label').forEach(el=>{ _faceDirEls[el.dataset.face]=el; });
    $('chk-face-labels').addEventListener('change', e=>{
      showFaceDirectionLabels = !!e.target.checked;
      const host = $('face-direction-labels');
      if (host) { host.hidden = !showFaceDirectionLabels; host.setAttribute('aria-hidden', showFaceDirectionLabels ? 'false' : 'true'); }
      if (showFaceDirectionLabels) updateFaceDirectionLabels();
    });
    $('chk-seq-check').addEventListener('change', e=>{
      seqCheckEnabled = !!e.target.checked;
      if (!seqCheckEnabled) setSeqCheckMsg('');
      else {
        const moves = getLessonMoves(currentLesson);
        if (currentStep >= moves.length) setSeqCheckMsg('이미 완료된 상태입니다. 초기화 후 다시 시도하세요.', 'info');
        else setSeqCheckMsg(`입력 확인 모드: ${currentStep+1}단계 ${moveLabel(moves[currentStep])} 입력을 기다리는 중`, 'info');
      }
    });

    // Manual moves
    document.querySelectorAll('.manual-btn').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        if(isAnimating) return;
        const move = normalizeMove(btn.dataset.move); if(!move) return;
        stopPlayback();
        if (mode==='practice'){
          stopAuto(); countMove();
          practiceTurn(move, ()=>{ if(scored && endedAt===null && CubeCore.isSolved(cubeState)){ endedAt=now(); stats.totalSolves++; stats.totalMoves+=moveCount; saveState(); renderStats(); } updatePractice(); });
        } else {
          manualDirty = true; currentStep=0; renderSequence(-1);
          animateMove(move, ()=>{ syncAfterLogicalMove(move,'manual'); if(mode==='learn') renderExplainForMove(move,'수동 조작'); updatePractice(); }, move);
        }
      });
      const move = btn.dataset.move; btn.title = MOVE_DESCRIPTIONS[move] || move; btn.setAttribute('aria-label', MOVE_DESCRIPTIONS[move] || move);
    });

    // Practice
    // Canvas face buttons (L/R up/down)
    function markLastFaceButton(btn){
      document.querySelectorAll('.cube-face-btn.selected').forEach(el=>el.classList.remove('selected'));
      if(btn) btn.classList.add('selected');
    }
    function handleCanvasMove(move, btn){
      if(btn) markLastFaceButton(btn);
      if(isAnimating) return;
      if(mode === 'learn' && seqCheckEnabled){
        handleLearnSequenceInput(move);
        return;
      }
      practiceTurn(move);
    }
    $('btn-face-l-up').addEventListener('click', (e)=>{ handleCanvasMove("L'", e.currentTarget); });
    $('btn-face-l-down').addEventListener('click', (e)=>{ handleCanvasMove('L', e.currentTarget); });
    $('btn-face-l2').addEventListener('click', (e)=>{ handleCanvasMove('L2', e.currentTarget); });
    $('btn-face-r-up').addEventListener('click', (e)=>{ handleCanvasMove('R', e.currentTarget); });
    $('btn-face-r-down').addEventListener('click', (e)=>{ handleCanvasMove("R'", e.currentTarget); });
    $('btn-face-r2').addEventListener('click', (e)=>{ handleCanvasMove('R2', e.currentTarget); });
    // Canvas face buttons (U/B on left, F/D on right)
    $('btn-face-u-left').addEventListener('click', (e)=>{ handleCanvasMove('U', e.currentTarget); });
    $('btn-face-u-right').addEventListener('click', (e)=>{ handleCanvasMove("U'", e.currentTarget); });
    $('btn-face-u2').addEventListener('click', (e)=>{ handleCanvasMove('U2', e.currentTarget); });
    $('btn-face-b-up').addEventListener('click', (e)=>{ handleCanvasMove('B', e.currentTarget); });
    $('btn-face-b-down').addEventListener('click', (e)=>{ handleCanvasMove("B'", e.currentTarget); });
    $('btn-face-b2').addEventListener('click', (e)=>{ handleCanvasMove('B2', e.currentTarget); });
    $('btn-face-f-up').addEventListener('click', (e)=>{ handleCanvasMove("F'", e.currentTarget); });
    $('btn-face-f-down').addEventListener('click', (e)=>{ handleCanvasMove('F', e.currentTarget); });
    $('btn-face-f2').addEventListener('click', (e)=>{ handleCanvasMove('F2', e.currentTarget); });
    $('btn-face-d-left').addEventListener('click', (e)=>{ handleCanvasMove("D'", e.currentTarget); });
    $('btn-face-d-right').addEventListener('click', (e)=>{ handleCanvasMove('D', e.currentTarget); });
    $('btn-face-d2').addEventListener('click', (e)=>{ handleCanvasMove('D2', e.currentTarget); });
    $('btn-scramble').addEventListener('click', ()=>{ scramble(); showPanel('practice'); });
    $('btn-undo').addEventListener('click', ()=>{ stopAuto(); undoOne(); });
    $('btn-solved').addEventListener('click', ()=>{ stopAuto(); stopPlayback(); buildCube(); resetAllLogical(); scrambled=[]; restored=[]; solutionQueue=[]; resetScore(false); updatePractice(); setOverlayStatus('완성 상태로 초기화', false); saveStateDebounced(); });
    $('btn-auto-beginner').addEventListener('click', ()=>{
      if(autoOn){ stopAuto(); return; }
      autoOn=true; updatePractice(); autoStep();
    });

    
    // Stats/storage
    $('btn-export').addEventListener('click', exportState);
    $('btn-import').addEventListener('click', ()=>$('import-file').click());
    $('import-file').addEventListener('change', e=>{ const f=e.target.files && e.target.files[0]; if(f) importState(f); e.target.value=''; });
    $('btn-reset-stats').addEventListener('click', ()=>{ localStorage.removeItem(STORAGE_KEY); stats.totalSolves=0; stats.bestTimeMs=null; stats.avgTimeMs=null; stats.totalMoves=0; stats.selfTest=null; renderStats(); $('storage-status').textContent='저장 데이터를 초기화했습니다.'; });
    $('btn-selftest').addEventListener('click', selfTest);


    // -------------------------------------------------------------------------
    // Real cube color input
    // -------------------------------------------------------------------------
    const COLOR_HEX_UI = { W:'#f8fafc', Y:'#facc15', R:'#ef4444', O:'#f97316', G:'#22c55e', B:'#3b82f6' };
    const COLOR_ORDER = ['W','Y','R','O','G','B'];
    function makeSolvedFaces(){ return { U:Array(9).fill('W'), R:Array(9).fill('G'), F:Array(9).fill('R'), D:Array(9).fill('Y'), L:Array(9).fill('B'), B:Array(9).fill('O') }; }
    let _inputUndoStack = [];
    let _selectedPaintColor = 'W';
    function paintColorName(c){ return {W:'흰색',Y:'노란색',R:'빨강',O:'주황',G:'초록',B:'파랑'}[c]||c; }
    const EMPTY_COLOR = '';
    function setCellColor(el, c){
      el.dataset.color = c || '';
      if(!c){
        el.style.background = '#1e293b';
        el.style.color = '#64748b';
        el.textContent = '';
        el.title = '빈칸 (클릭해서 선택한 색으로 칠하기)';
      } else {
        el.style.background = COLOR_HEX_UI[c] || '#334155';
        el.style.color = (c==='W'||c==='Y') ? '#111827' : '#f8fafc';
        el.textContent = c;
        el.title = paintColorName(c);
      }
    }
    function getInputColorCounts(){
      const counts={}; for(const c of COLOR_ORDER) counts[c]=0;
      document.querySelectorAll('#color-input-grid [data-face][data-idx]').forEach(el=>{ const c=el.dataset.color; if(c in counts) counts[c]++; });
      return counts;
    }
    function updateColorPaletteCounts(){
      const counts=getInputColorCounts();
      document.querySelectorAll('#color-palette [data-palette-color]').forEach(btn=>{
        const c=btn.dataset.paletteColor;
        const full=counts[c]>=9;
        const el=btn.querySelector('.pal-count');
        if(el) el.textContent=counts[c]+'/9';
        btn.title=paintColorName(c)+' ('+counts[c]+'/9'+(full?' · 가득 참':'')+')';
        btn.classList.toggle('opacity-50', full);
      });
    }
    function renderColorPalette(){
      const host=$('color-palette'); if(!host) return;
      host.innerHTML='';
      for(const c of COLOR_ORDER){
        const btn=document.createElement('button');
        btn.type='button';
        btn.dataset.paletteColor=c;
        btn.className='h-9 rounded border flex flex-col items-center justify-center leading-none px-0.5 ' + (c===_selectedPaintColor ? 'ring-2 ring-amber-400 border-amber-300' : 'border-slate-600');
        btn.style.background=COLOR_HEX_UI[c];
        btn.style.color=(c==='W'||c==='Y')?'#111827':'#f8fafc';
        btn.innerHTML='<span class="text-[11px] font-bold">'+c+'</span><span class="pal-count text-[8px] opacity-80">0/9</span>';
        btn.title=paintColorName(c);
        btn.addEventListener('click', ()=>{
          const counts=getInputColorCounts();
          if(counts[c]>=9){
            $('color-input-status').textContent = paintColorName(c)+'은 이미 9개입니다. 칸을 비우거나 다른 색을 선택하세요.';
            return;
          }
          _selectedPaintColor=c; renderColorPalette();
          $('color-input-status').textContent='선택한 색: '+paintColorName(c)+' ('+counts[c]+'/9)';
        });
        host.appendChild(btn);
      }
      const erase=document.createElement('button');
      erase.type='button';
      erase.className='h-9 rounded border flex flex-col items-center justify-center leading-none px-0.5 bg-slate-800 text-slate-300 ' + (_selectedPaintColor===EMPTY_COLOR ? 'ring-2 ring-amber-400 border-amber-300' : 'border-slate-600');
      erase.innerHTML='<span class="text-[13px] font-bold leading-none">×</span><span class="text-[8px] opacity-80">지우개</span>';
      erase.title='지우개: 칸을 빈칸으로 비웁니다';
      erase.addEventListener('click', ()=>{
        _selectedPaintColor=EMPTY_COLOR; renderColorPalette();
        $('color-input-status').textContent='지우개 선택: 칸을 클릭하면 빈칸이 됩니다.';
      });
      host.appendChild(erase);
      updateColorPaletteCounts();
    }
    function renderColorInputFaces(faces){
      const host=$('color-input-grid'); if(!host) return;
      host.innerHTML='';
      const names={U:'윗면 U',R:'오른쪽 R',F:'앞 F',D:'아랫면 D',L:'왼쪽 L',B:'뒤 B'};
      for(const face of ['U','R','F','D','L','B']){
        const wrap=document.createElement('div');
        wrap.className='border border-slate-700/60 rounded-md p-1.5 bg-slate-950/20';
        const title=document.createElement('div'); title.className='text-[9px] text-slate-400 mb-1 text-center'; title.textContent=names[face];
        const grid=document.createElement('div'); grid.className='grid grid-cols-3 gap-1';
        for(let i=0;i<9;i++){
          const btn=document.createElement('button');
          btn.type='button';
          btn.className='aspect-square w-full rounded border border-slate-600 text-[10px] font-bold flex items-center justify-center';
          btn.dataset.face=face; btn.dataset.idx=String(i);
          let val=(faces[face] && faces[face][i] !== undefined) ? faces[face][i] : FACE_COLOR[face];
          if(val && !COLOR_ORDER.includes(val)) val = FACE_COLOR[face];
          setCellColor(btn, val);
          if(i===4){ btn.disabled=true; btn.style.opacity='0.85'; btn.title='센터(고정)'; }
          btn.addEventListener('click', ()=>{
            if(i===4) return;
            const cur=btn.dataset.color || '';
            const next=_selectedPaintColor;
            if(next===cur) return;
            if(next!==EMPTY_COLOR){
              const counts=getInputColorCounts();
              if(counts[next]>=9){
                $('color-input-status').textContent = paintColorName(next)+'은 이미 9개라 더 칠할 수 없습니다. 지우개로 다른 칸을 비우거나 기존 칸의 색을 바꾸세요.';
                return;
              }
            }
            _inputUndoStack.push({face, idx:i, color:cur});
            if(_inputUndoStack.length>200) _inputUndoStack.shift();
            setCellColor(btn, next);
            updateColorPaletteCounts();
            if(next===EMPTY_COLOR) $('color-input-status').textContent='칸을 비웠습니다.';
            else $('color-input-status').textContent=paintColorName(next)+' 칠함 ('+getInputColorCounts()[next]+'/9)';
          });
          grid.appendChild(btn);
        }
        wrap.appendChild(title); wrap.appendChild(grid); host.appendChild(wrap);
      }
      renderColorPalette();
      updateColorPaletteCounts();
    }
    function getInputFaces(){
      const faces = makeSolvedFaces();
      document.querySelectorAll('#color-input-grid [data-face][data-idx]').forEach(el=>{
        const f=el.dataset.face; const i=Number(el.dataset.idx); const c=el.dataset.color;
        if(f && Number.isInteger(i) && i>=0 && i<9) faces[f][i]=COLOR_ORDER.includes(c) ? c : '';
      });
      // enforce centers
      for(const f of FACE_ORDER) faces[f][4]=FACE_COLOR[f];
      return faces;
    }
    function validateInputFaces(faces){
      const errors=[];
      const counts={W:0,Y:0,R:0,O:0,G:0,B:0};
      let emptyCount=0;
      for(const f of FACE_ORDER){
        if(!Array.isArray(faces[f]) || faces[f].length!==9){ errors.push(f+'면 스티커가 9개가 아닙니다.'); continue; }
        for(const c of faces[f]){
          if(c===''){ emptyCount++; continue; }
          if(!(c in counts)) errors.push('알 수 없는 색상: '+c); else counts[c]++;
        }
        if(faces[f][4]!==FACE_COLOR[f]) errors.push(f+'면 센터는 '+FACE_COLOR[f]+' 이어야 합니다.');
      }
      if(emptyCount>0) errors.push('빈칸이 '+emptyCount+'개 있습니다. 모든 칸을 색으로 채워 주세요.');
      if(emptyCount===0){ for(const c of COLOR_ORDER){ if(counts[c]!==9) errors.push(c+' 색상이 '+counts[c]+'개입니다(9개 필요).'); } }
      if(errors.length) return { ok:false, errors, counts };

      // facelet string URFDLB
      const facelets = CubeCore.toFaceletString({faces});
      const at = (f,i)=>facelets[FACE_ORDER.indexOf(f)*9+i];
      const CORNER_FACELETS = [
        ['U',8,'R',0,'F',2], ['U',6,'F',0,'L',2], ['U',0,'L',0,'B',2], ['U',2,'B',0,'R',2],
        ['D',2,'F',8,'R',6], ['D',0,'L',8,'F',6], ['D',6,'B',8,'L',6], ['D',8,'R',8,'B',6]
      ];
      const EDGE_FACELETS = [
        ['U',5,'R',1], ['U',7,'F',1], ['U',3,'L',1], ['U',1,'B',1],
        ['D',5,'R',7], ['D',1,'F',7], ['D',3,'L',7], ['D',7,'B',7],
        ['F',5,'R',3], ['F',3,'L',5], ['B',5,'L',3], ['B',3,'R',5]
      ];
      const CORNER_COLORS = [
        ['U','R','F'], ['U','F','L'], ['U','L','B'], ['U','B','R'],
        ['D','F','R'], ['D','L','F'], ['D','B','L'], ['D','R','B']
      ];
      const EDGE_COLORS = [
        ['U','R'], ['U','F'], ['U','L'], ['U','B'],
        ['D','R'], ['D','F'], ['D','L'], ['D','B'],
        ['F','R'], ['F','L'], ['B','L'], ['B','R']
      ];
      const colorOf = (face, idx)=>faces[face][idx];
      const centerColor = f=>FACE_COLOR[f];
      const cornerPieces = CORNER_FACELETS.map((spec,i)=>({
        pos:i,
        colors:[colorOf(spec[0],spec[1]), colorOf(spec[2],spec[3]), colorOf(spec[4],spec[5])],
        want:CORNER_COLORS[i].map(centerColor)
      }));
      const edgePieces = EDGE_FACELETS.map((spec,i)=>({
        pos:i,
        colors:[colorOf(spec[0],spec[1]), colorOf(spec[2],spec[3])],
        want:EDGE_COLORS[i].map(centerColor)
      }));
      const key = arr=>arr.slice().sort().join('');
      const wantCornerKeys = CORNER_COLORS.map(c=>key(c.map(centerColor)));
      const wantEdgeKeys = EDGE_COLORS.map(e=>key(e.map(centerColor)));
      const cornerSeen = new Map(); const edgeSeen = new Map();
      let cornerTwistSum=0, edgeFlipSum=0;
      const cornerPerm=[]; const edgePerm=[];
      for(const cp of cornerPieces){
        const k=key(cp.colors);
        const idx=wantCornerKeys.indexOf(k);
        if(idx<0){ errors.push('존재하지 않는 코너 조각: '+cp.colors.join('')); continue; }
        if(cornerSeen.has(idx)) errors.push('코너 조각 중복: '+cp.colors.join(''));
        cornerSeen.set(idx, cp.pos);
        cornerPerm.push(idx);
        // orientation: U/D color position
        const ud = cp.colors.findIndex(c=>c==='Y'||c==='W');
        if(ud<0){ errors.push('코너에 노란/흰색이 없습니다: '+cp.colors.join('')); }
        else cornerTwistSum += ud; // 0,1,2
      }
      for(const ep of edgePieces){
        const k=key(ep.colors);
        const idx=wantEdgeKeys.indexOf(k);
        if(idx<0){ errors.push('존재하지 않는 엣지 조각: '+ep.colors.join('')); continue; }
        if(edgeSeen.has(idx)) errors.push('엣지 조각 중복: '+ep.colors.join(''));
        edgeSeen.set(idx, ep.pos);
        edgePerm.push(idx);
        const ud = ep.colors.findIndex(c=>c==='Y'||c==='W');
        if(ud>=0) edgeFlipSum += ud; // 0 or 1
        else {
          const fb = ep.colors.findIndex(c=>c==='R'||c==='O'); // F/B colors are R/O in this color scheme
          edgeFlipSum += (fb===0 ? 0 : 1);
        }
      }
      if(cornerSeen.size!==8) errors.push('코너 조각이 8개가 아닙니다.');
      if(edgeSeen.size!==12) errors.push('엣지 조각이 12개가 아닙니다.');
      if(cornerTwistSum%3!==0) errors.push('코너 꼬임 합이 3의 배수가 아닙니다(풀 수 없는 상태).');
      if(edgeFlipSum%2!==0) errors.push('엣지 뒤집힘 합이 짝수가 아닙니다(풀 수 없는 상태).');
      const parity = arr=>{ let p=0; for(let i=0;i<arr.length;i++) for(let j=i+1;j<arr.length;j++) if(arr[i]>arr[j]) p^=1; return p; };
      if(cornerPerm.length===8 && edgePerm.length===12 && parity(cornerPerm)!==parity(edgePerm)) errors.push('코너/엣지 순열 홀짝이 맞지 않습니다(풀 수 없는 상태).');

      // cube.js parse check if available
      if(errors.length===0 && window.Cube && typeof window.Cube.fromString==='function'){
        try { window.Cube.fromString(facelets); }
        catch(e) { errors.push('cube.js가 이 상태를 유효하지 않다고 판단했습니다: ' + (e.message||e)); }
      }
      return { ok: errors.length===0, errors, counts };
    }
    function applyInputFaces(){
      const faces=getInputFaces();
      const v=validateInputFaces(faces);
      if(!v.ok){ $('color-input-status').textContent='적용 실패: '+v.errors[0]; return false; }
      cubeState.faces = faces;
      cubeState.history = [];
      cubeState.moveCount = 0;
      scrambled=[]; restored=[];
      solutionQueue=[]; solutionIndex=0; solutionStages=[]; activeSolveStage=0;
      buildCubeFromFaces(faces);
      try { renderColorInputFaces(clone(faces)); } catch(_){}
      updatePractice(); updateCubeBadge(); refreshLiveAnalysis(); renderSolutionMoves(-1);
      saveState();
      $('color-input-status').textContent='입력 상태를 적용했습니다. (검사 통과)';
      $('solve-status').textContent='실물 큐브 입력 상태를 적용했습니다. 자동 풀이를 눌러 확인하세요.';
      return true;
    }

    // =========================================================================
    // 11.5. 탭별 상황 도움말 (? 버튼 + 모달)
    // =========================================================================
    const HELP_TAB_META = {
      learn: { icon:'📘', name:'학습' },
      practice: { icon:'🎯', name:'연습' },
      solve: { icon:'🧩', name:'자동 풀이' },
      stats: { icon:'📊', name:'통계·저장' },
    };
    const HELP_TAB_ORDER = ['learn', 'practice', 'solve', 'stats'];
    let helpOpen = false;
    let _helpTab = 'learn';
    let _helpLastFocus = null;

    function hEsc(v){ return String(v==null ? '' : v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
    function hClip(v, n){ const s = String(v==null ? '' : v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n-1) + '…' : s; }
    function hKbd(...keys){ return keys.map(k => '<span class="help-kbd">' + hEsc(k) + '</span>').join(' '); }
    function hSection(title, inner, icon){
      return '<section class="help-section"><h3>' + (icon ? '<span class="help-h-ico" aria-hidden="true">' + icon + '</span>' : '') + hEsc(title) + '</h3>' + inner + '</section>';
    }
    function hList(items, numbered, extraCls){
      const tag = numbered ? 'ol' : 'ul';
      return '<' + tag + ' class="help-list' + (numbered ? ' numbered' : '') + (extraCls ? ' ' + extraCls : '') + '">' + items.map(i => '<li>' + i + '</li>').join('') + '</' + tag + '>';
    }
    function hStats(pairs){
      return '<div class="help-status-grid">' + pairs.map(p => '<div class="help-stat"><div class="k">' + hEsc(p[0]) + '</div><div class="v">' + hEsc(p[1]) + '</div></div>').join('') + '</div>';
    }
    function hCallout(html, tone){
      return '<div class="help-callout' + (tone === 'warn' ? ' warn' : '') + '">' + html + '</div>';
    }

    // -------------------------------------------------------------------------
    // 학습 탭 도움말
    // -------------------------------------------------------------------------
    function helpLearn(){
      const moves = getLessonMoves(currentLesson);
      const list = LESSONS[currentCourse] || [];
      const idx = Math.max(0, list.findIndex(l => l.id === currentLesson.id));
      const solved = CubeCore.isSolved(cubeState);
      const courseName = currentCourse === 'beginner' ? '초급 8단계 (LBL)' : 'CFOP (2-look)';
      const stageRows = list.map(l => {
        const cur = l.id === currentLesson.id;
        return `<li class="${cur ? 'help-cur' : ''}">${hEsc(l.title)}${cur ? ' <span class="help-cur-badge">현재 단계</span>' : ''}</li>`;
      }).join('');
      const body = [
        hStats([
          ['현재 코스', courseName],
          ['현재 단계', `${idx + 1} / ${list.length} · ${currentLesson.title}`],
          ['진행 위치', `${currentStep} / ${moves.length} 수`],
          ['큐브 상태', solved ? '완성' : '미완성'],
        ]),
        hSection('이 탭에서 하는 일', `<p>큐브를 직접 맞히기 전에 <b>단계별 목표·공식·회전 의미</b>를 3D 애니메이션으로 익히는 학습 모드입니다. 오른쪽의 <b>동작 순서</b>와 <b>상세 해설</b>, 3D 큐브의 큰 동작 표시가 함께 움직입니다.</p>`, '🎓'),
        hSection('사용 순서', hList([
          `<b>학습 코스</b>에서 초급 8단계(LBL) 또는 CFOP를 고르고, 아래 <b>단계 선택</b>에서 배울 단계를 고릅니다. 단계를 바꾸면 그 단계의 예시 상태로 큐브가 재설정됩니다.`,
          `<b>현재 단계 목표</b>에서 무엇을 맞추는지, <b>상세 해설</b>에서 각 동작의 의미·회전 면·방향/각도를 확인합니다.`,
          `<b>동작 순서</b>의 칩을 보며 <b>재생</b> 또는 <b>다음</b>으로 한 수씩 따라 합니다. 완료한 동작은 어둡게, 현재 동작은 파란색으로 강조됩니다.`,
          `잘못 따라 했다면 <b>이전</b>으로 한 수 되돌리거나 <b>초기화</b>로 단계 시작 상태로 돌아갑니다. <b>속도</b> 슬라이더로 0.4x~2.5x까지 조절할 수 있습니다.`,
        ], true), '🧭'),
        hSection('버튼과 표시', hList([
          `<b>재생 / 일시정지</b>: 현재 단계의 공식을 자동으로 재생합니다. 재생이 끝난 상태에서 다시 누르면 처음부터 다시 시작합니다.`,
          `<b>이전 / 다음</b>: 한 동작씩 되돌리거나 진행합니다. 이동할 수 없을 때는 버튼이 비활성화되고, 애니메이션이 끝날 때까지는 다음 동작을 누를 수 없습니다.`,
          `<b>초기화</b>: 현재 단계의 예시 상태(실전 적용 단계는 완성 상태)로 큐브를 되돌립니다.`,
          `<b>내 큐브 상태 분석 · 분석</b>: 지금 큐브가 초급 8단계 중 어디까지 맞았는지 분석해 현재 상태와 추천 레슨을 표시합니다.`,
          `<b>추천 단계</b>: 분석 결과에 맞는 초급 코스 레슨으로 이동합니다. (레슨을 열면 해당 예시 상태로 큐브가 재설정됩니다.)`,
          `<b>동작 순서</b>: 각 칩에 회전 기호와 한국어 동작 이름이 함께 표시됩니다.`,
          `<b>상세 해설</b>: 현재 동작의 의미, 왜 하는지, 다음에 기대되는 변화와 흔한 실수·반복 조건을 보여줍니다.`,
        ]), '🔘'),
        hSection(currentCourse === 'beginner' ? '초급 8단계 순서' : 'CFOP 구성', `<ul class="help-list help-stage-list">${stageRows}</ul>`, '🪜'),
        hSection('키보드 · 3D 조작', hList([
          `${hKbd('Space')} 재생 / 일시정지 · ${hKbd('←')} 이전 동작 · ${hKbd('→')} 다음 동작`,
          `${hKbd('R')} ${hKbd('U')} ${hKbd('L')} ${hKbd('F')} ${hKbd('D')} ${hKbd('B')} 해당 면 90° 회전 · ${hKbd('Shift')}+키 반시계(′) 회전`,
          `3D 화면 <b>드래그</b>로 시점 회전, <b>휠</b>로 확대/축소, <b>시점 초기화</b> 버튼으로 카메라를 원래 위치로 되돌립니다.`,
          `우측 패널 상단의 <b>큐브면 방향 보기</b>를 체크하면 현재 시점에서 보이는 큐브 면에 방향 기호(<code>U D F B L R</code>)가 표시됩니다.`,
          `오른쪽 아래 <b>수동 회전</b> 버튼은 논리 상태와 3D가 함께 움직입니다. (연습·자동 풀이 탭에서는 숨김)`,
        ]), '⌨️'),
        hCallout(`<b>알아두기</b> 학습 단계를 바꾸면 큐브가 예시 상태로 재설정됩니다. 직접 섞은 큐브를 풀어 보려면 <b>연습</b> 또는 <b>자동 풀이</b> 탭을 사용하세요.`),
      ].join('');
      return {
        title: '학습 탭 도움말',
        badge: `${currentCourse === 'beginner' ? '초급 8단계' : 'CFOP'} · ${idx + 1}/${list.length}`,
        subtitle: '단계별 목표와 공식을 3D 애니메이션·상세 해설로 익히는 방법을 안내합니다.',
        body,
      };
    }

    // -------------------------------------------------------------------------
    // 연습 탭 도움말
    // -------------------------------------------------------------------------
    function helpPractice(){
      const solved = CubeCore.isSolved(cubeState);
      const score = scored ? `이동 ${moveCount}회` : '-';
      const body = [
        hStats([
          ['큐브 상태', solved ? '완성 상태' : '섞인 상태'],
          ['기록', score],
          ['논리 이동 수', `${cubeState.moveCount}회 · 남은 역수열 ${cubeState.history.length}수`],
          ['역순 되돌리기', autoOn ? '실행 중 (일시정지 가능)' : '대기'],
        ]),
        hSection('이 탭에서 하는 일', `<p>큐브를 직접 섞고 3D 면 회전 버튼이나 키보드로 풀어 보며 <b>이동 횟수와 시간</b>을 재는 자유 연습 모드입니다. 큐브의 논리 상태와 3D 화면이 항상 동기화됩니다.</p>`, '🎯'),
        hSection('사용 순서', hList([
          `<b>무작위 섞기</b>를 누르면 완성 상태에서 20수 무작위 수열로 큐브를 섞습니다.`,
          `3D 화면 양쪽의 면 회전 버튼이나 ${hKbd('R')} ${hKbd('U')} ${hKbd('L')} ${hKbd('F')} ${hKbd('D')} ${hKbd('B')} 키로 직접 풉니다. 첫 수동 동작을 시작하면 타이머가 출발하고 이동 횟수가 올라갑니다.`,
          `큐브가 완성되면 기록이 멈추고 <b>완성!</b>이 표시되며, 통계 탭의 완료 횟수·최고/평균 기록·누적 이동 수에 반영됩니다.`,
          `실수했다면 <b>한 수 되돌리기</b>(${hKbd('←')})로 직전 이동을 취소할 수 있습니다.`,
          `직접 풀기 어려우면 <b>역순 자동 되돌리기</b>(${hKbd('Space')})로 지금까지의 회전을 거꾸로 실행합니다.`,
        ], true), '🧭'),
        hSection('버튼 설명', hList([
          `<b>무작위 섞기</b>: 큐브를 완성 상태로 되돌린 뒤 연속으로 같은 면이 나오지 않는 20수 수열로 섞습니다. 기록도 새로 시작됩니다.`,
          `<b>역순 자동 되돌리기 / 일시정지</b>: 기록된 회전을 마지막 것부터 거꾸로 실행합니다. 해법을 계산하는 기능은 아닙니다. 실행 중 다시 누르면 멈추며, 사용한 판은 연습 기록에 포함되지 않습니다.`,
          `<b>한 수 되돌리기</b>: 직전 이동을 역수로 되돌립니다. 이동 이력이 없으면 비활성화됩니다.`,
          `<b>완성 상태로</b>: 큐브·기록·수열을 모두 완성 상태로 초기화합니다.`,
        ]), '🔘'),
        hSection('표시되는 내용', hList([
          `<b>풀이/되돌리기 수열</b>: 현재 큐브를 완성으로 되돌리는 역수열을 2열 그리드로 표시합니다. 이미 되돌린 동작은 흐리게 <b>✓</b>로 표시되고, 다음에 되돌릴 동작이 파란색으로 강조됩니다.`,
        ]), '📜'),
        hSection('키보드 · 기록', hList([
          `${hKbd('R')} ${hKbd('U')} ${hKbd('L')} ${hKbd('F')} ${hKbd('D')} ${hKbd('B')} 면 회전 · ${hKbd('Shift')}+키 반시계 회전`,
          `${hKbd('Space')} 역순 자동 되돌리기 시작/일시정지 · ${hKbd('←')} 한 수 되돌리기`,
          `<b>기록</b>은 첫 수동 이동에서 시작해 완성 순간 멈춥니다. 되돌리기는 기록의 이동 횟수를 늘리지 않으며, 논리 이동 수는 줄어듭니다.`,
          `3D <b>드래그</b> 회전 · <b>휠</b> 확대/축소 · <b>시점 초기화</b>로 카메라를 되돌릴 수 있습니다. 우측 패널 상단의 <b>큐브면 방향 보기</b>로 현재 보이는 면의 방향 기호(<code>U D F B L R</code>)를 표시할 수 있습니다.`,
          `현재 큐브·이동 이력·기록은 자동 저장되어 새로고침 후에도 이어집니다.`,
        ]), '⌨️'),
        hCallout(`<b>팁</b> 더 짧은 풀이나 단계별 풀이가 필요하면 <b>자동 풀이</b> 탭에서 <b>초보자 풀이 생성</b> 또는 <b>Kociemba 요청</b>을 사용하세요. 실물 큐브의 현재 색 배치는 같은 탭의 <b>실물 큐브 입력</b>에 옮길 수 있습니다.`),
      ].join('');
      return {
        title: '연습 탭 도움말',
        badge: solved ? '완성 상태' : '자유 연습',
        subtitle: '큐브를 직접 섞고 풀면서 기록을 재는 방법을 안내합니다.',
        body,
      };
    }

    // -------------------------------------------------------------------------
    // 자동 풀이 탭 도움말
    // -------------------------------------------------------------------------
    function helpSolve(){
      const solved = CubeCore.isSolved(cubeState);
      const len = solutionQueue.length;
      const hasSolution = len > 0;
      const srcMap = {
        'beginner': '초보자 8단계',
        'beginner-stage': '초보자 8단계',
        'beginner-history': '이력 역추적(초보자 대체)',
        'kociemba': 'Kociemba',
        'kociemba/cube.js': 'Kociemba',
      };
      const sourceLabel = solutionSource ? (srcMap[solutionSource] || solutionSource) : '';
      let stageTxt = '-';
      if (solutionStages.length) {
        const si = Math.max(0, Math.min(activeSolveStage, solutionStages.length - 1));
        const st = solutionStages[si];
        stageTxt = `${si + 1}/${solutionStages.length}${st ? ' · ' + st.name : ''}`;
        if (hasSolution) stageTxt += ` · ${solutionIndex}/${len}수 지점`;
      } else if (hasSolution) {
        stageTxt = `단계 구분 없음 · ${solutionIndex}/${len}수 지점`;
      }
      const solutionTxt = hasSolution
        ? `${len}수 · ${solutionStages.length ? solutionStages.length + '단계' : '단계 없음'}${sourceLabel ? ' · ' + sourceLabel : ''}`
        : '아직 없음';
      let an = null;
      try { an = analyzeStage(cubeState); } catch (_e) {}
      const solveStatus = $('solve-status') ? $('solve-status').textContent : '';
      const inputStatus = $('color-input-status') ? $('color-input-status').textContent : '';
      const body = [
        hStats([
          ['큐브 상태', solved ? '완성' : '미완성'],
          ['현재 분석', an ? `${an.label} (${an.progress})` : '-'],
          ['풀이 수열', solutionTxt],
          ['단계 / 진행 위치', stageTxt],
          ['최근 상태 메시지', hClip(solveStatus || '대기 중', 110)],
          ['실물 입력 상태', hClip(inputStatus || '아직 입력 변경 없음', 110)],
        ]),
        hSection('이 탭에서 하는 일', `<p>현재 큐브의 <b>논리 상태(54개 스티커)</b>를 분석해 풀이를 계산하고 3D 큐브로 재생하는 탭입니다. 기록을 거꾸로 재생하는 방식이 아니라서 수동 회전이나 실물 큐브 입력으로 만든 상태에도 사용할 수 있습니다. <b>실물 큐브 입력</b>으로 실제 큐브의 6면 색을 옮겨 현재 상태로 불러올 수도 있습니다.</p>`, '🧩'),
        hSection('초보자 풀이 사용 순서', hList([
          `큐브가 섞여 있다면 먼저 <b>현재 상태 분석</b>으로 초급 8단계 기준 어디까지 맞았는지 확인합니다.`,
          `<b>초보자 풀이 생성</b>을 누르면 흰색 십자 모양 → 흰색 십자 엣지 맞추기 → 1층 → 2층 → 노란 십자 → … → 완성 순서의 <b>단계별 풀이 수열</b>이 아래에 표시됩니다. 계산 중에는 상태 문구를 확인하세요.`,
          `<b>단계가 끝날 때마다 멈추기</b>를 켜 두면 각 단계가 끝나는 지점에서 자동으로 멈춥니다. <b>현재 단계 재생</b>으로 그 단계 구간만 이어서 재생할 수 있습니다.`,
          `<b>이전 단계</b> / <b>다음 단계</b>는 재생하지 않고 해당 단계의 시작 위치로 이동만 합니다. 이동한 뒤 <b>현재 단계 재생</b>을 누르세요. <b>전체 재생</b>은 현재 위치부터 수열 끝까지 연속 재생하고, <b>정지</b>로 멈춥니다.`,
          `재생 중에는 3D 큐브와 함께 현재 동작 설명이 표시되고, 수열 칩은 완료(어두움)·현재(파란색)·대기 상태로 바뀝니다. 수열 칩을 클릭하면 그 동작의 상세 해설을 <b>학습 탭</b> 해설 패널에 표시합니다.`,
          `풀이 단계 카드의 제목을 클릭하면 해당 단계를 접거나 다시 펼칠 수 있습니다(▾ 펼침 / ▸ 접힘). 접은 상태는 재생 중에도 유지됩니다.`,
          `단계별 풀이 정보 옆의 <b>현재 단계만 펼치기</b> 체크박스를 켜면 현재 단계만 펼쳐지고 완료·대기 단계는 자동으로 접힙니다. 현재 단계가 바뀌면 이전 단계가 접히고 새 단계가 펼쳐지며, 체크 상태에서도 단계 제목을 클릭해 잠시 펼쳐 볼 수 있습니다.`,
        ], true), '🧭'),
        hSection('자동 풀이 버튼 설명', hList([
          `<b>현재 상태 분석</b>: 현재 큐브를 초급 8단계 기준으로 분석해 진행 상태와 추천 레슨을 표시합니다.`,
          `<b>초보자 풀이 생성</b>: 초급 8단계 순서로 풀이를 만들어 단계별로 구분해 표시합니다. 회전 수는 Kociemba보다 길 수 있지만 단계별 학습·재생에 적합합니다. 계산은 가능하면 워커(Worker)에서 처리해 화면이 멈추지 않도록 합니다. 이미 완성된 큐브라면 수열이 비어 있습니다.`,
          `<b>Kociemba 요청</b>: Kociemba 2단계 알고리즘으로 더 짧은 풀이를 생성합니다. 단계 구분이 없어 전체 수열로만 재생됩니다. 첫 실행은 솔버 테이블 초기화로 시간이 걸릴 수 있으며, 이미 완성된 큐브는 "이미 완성 상태입니다."로 끝납니다.`,
          `<b>전체 재생</b>: 현재 풀이 위치부터 수열 끝까지 이어서 재생합니다. 중간에 멈췄다면 그 지점부터 다시 이어집니다. 처음부터 다시 보려면 <b>이전 단계</b>로 첫 단계에 이동하거나 풀이를 다시 생성하세요.`,
          `<b>현재 단계 재생</b>: 현재 위치가 속한 단계(또는 선택된 단계) 구간만 재생합니다. 단계 정보가 없는 Kociemba 풀이에서는 전체 재생과 같습니다.`,
          `<b>정지</b>: 재생을 중단합니다.`,
        ]), '🔘'),
        hSection('실물 큐브 입력 (6면 색상) 사용 순서', hList([
          `<b>완성 상태로</b>를 눌러 입력판을 초기화하거나, <b>현재 큐브 불러오기</b>로 지금 큐브의 논리 상태를 입력판에 복사해 시작합니다.`,
          `실제 큐브를 각 면 정면에서 보고 <b>왼쪽 위부터 행 순서</b>로 3×3 색을 옮깁니다. 면 기준: <b>U</b> 윗면(흰색 센터), <b>R</b> 오른쪽(초록), <b>F</b> 앞(빨강), <b>D</b> 아랫면(노랑), <b>L</b> 왼쪽(파랑), <b>B</b> 뒤(주황). 센터(가운데 칸)는 고정이라 클릭되지 않습니다.`,
          `팔레트에서 색을 고른 뒤 칸을 클릭해 칠합니다. 팔레트 버튼에 색상별 현재 개수(<b>0/9 ~ 9/9</b>)가 표시되고, <b>색상당 최대 9개</b>까지 칠할 수 있습니다. 9개가 찬 색은 흐려지고 선택·10번째 칠하기가 차단되며 상태 문구로 안내합니다.`,
          `다른 색으로 바꾸려면 <b>지우개(×)</b>로 기존 칸을 비운 뒤 원하는 색을 칠합니다. 빈칸은 어두운 회색으로 표시되며, <b>되돌리기</b>로 최근 칸 변경을 하나씩 취소할 수 있습니다.`,
          `<b>검사</b>로 규칙에 맞는지 확인하고, 통과하면 <b>입력 적용</b>을 누릅니다. 적용하면 3D 큐브와 논리 상태가 입력판대로 바뀌고 이동 이력·기존 풀이 수열·연습 기록이 초기화됩니다.`,
          `적용 후 <b>초보자 풀이 생성</b> 또는 <b>Kociemba 요청</b>을 눌러 현재 큐브 기준 풀이를 만드세요.`,
          `<b>저장</b>은 현재 큐브 상태를 <code>rubiks-cube-state.json</code> 파일로 다운로드하고, <b>불러오기</b>는 저장한 JSON 파일을 선택해 큐브 면·이동 이력·학습 설정·통계를 복원합니다. 불러오기가 끝나면 불러온 큐브 기준으로 <b>초보자 풀이를 자동으로(비동기로) 생성</b>합니다. 통계 탭의 <b>JSON 내보내기/가져오기</b>와 같은 파일 형식이라 서로 바꿔 쓸 수 있습니다.`,
          `<b>실물 큐브 입력</b> 제목을 클릭하면 이 섹션을 접거나 다시 펼칠 수 있습니다.`,
        ], true), '🎨'),
        hCallout(`<b>검사 항목</b> 빈칸 개수 · 6색 각 9개 · 센터 고정 · 실제로 존재하는 조각인지/중복 조각 여부 · 코너 꼬임 합(3의 배수) · 엣지 뒤집힘(짝수) · 코너/엣지 순열 홀짝 일치. “검사 실패: …” 메시지에 표시된 문제를 수정하세요.`, 'warn'),
        hSection('문제 해결', hList([
          `<b>풀이를 눌러도 반응이 없어요</b>: 계산 중이거나 애니메이션이 진행 중일 수 있습니다. 상태 문구를 확인하고 잠시 기다린 뒤 다시 누르세요. Kociemba 첫 요청은 초기화 때문에 오래 걸릴 수 있습니다.`,
          `<b>"이미 완성 상태입니다"가 나와요</b>: 큐브가 이미 완성되어 풀이가 필요 없는 상태입니다. <b>연습</b> 탭에서 섞거나 실물 큐브 입력을 적용하세요.`,
          `<b>"큐브 상태가 유효하지 않습니다"가 나와요</b>: 큐브 상태가 물리적으로 만들 수 없는 배치입니다. 실물 입력이라면 <b>검사</b>에서 오류를 확인해 수정하세요.`,
          `<b>풀이가 현재 큐브와 맞지 않아요</b>: 풀이는 생성 시점의 큐브 상태를 기준으로 합니다. 그 뒤에 큐브를 직접 돌리거나 섞었다면 <b>초보자 풀이 생성</b> 또는 <b>Kociemba 요청</b>을 다시 눌러 새로 만드세요.`,
          `<b>3D와 입력판이 달라요</b>: <b>현재 큐브 불러오기</b>로 현재 논리 상태를 입력판에 다시 불러오세요.`,
          `<b>JSON 불러오기에 실패해요</b>: <b>저장</b> 또는 통계 탭의 <b>JSON 내보내기</b>로 받은 파일인지, 큐브 면 데이터(<code>practice.faces</code>)가 유효한지 확인하세요.`,
        ]), '🛠️'),
      ].join('');
      return {
        title: '자동 풀이 탭 도움말',
        badge: hasSolution ? `풀이 ${len}수` : (solved ? '완성 상태' : '풀이 대기'),
        subtitle: '상태 기반 자동 풀이와 실물 큐브 6면 입력 사용법을 안내합니다.',
        body,
      };
    }

    // -------------------------------------------------------------------------
    // 통계·저장 탭 도움말
    // -------------------------------------------------------------------------
    function helpStats(){
      const fmtMs = ms => ms == null ? '-' : (ms / 1000).toFixed(1) + '초';
      const store = $('storage-status') ? $('storage-status').textContent.trim() : '';
      let savedAt = '저장 기록 없음';
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const p = JSON.parse(raw);
          savedAt = p && p.savedAt ? new Date(p.savedAt).toLocaleString('ko-KR') : '저장됨';
        }
      } catch (_e) { savedAt = '확인 불가'; }
      const body = [
        hStats([
          ['총 완료 횟수', `${stats.totalSolves}회`],
          ['최고 기록', fmtMs(stats.bestTimeMs)],
          ['평균 기록', fmtMs(stats.avgTimeMs)],
          ['누적 이동 수', `${stats.totalMoves}회`],
          ['현재 논리 이동 수', `${cubeState.moveCount}회`],
          ['코어 자가진단', stats.selfTest || '미실행'],
          ['마지막 저장', savedAt],
          ['저장 상태', hClip(store || '아직 저장 메시지 없음', 120)],
        ]),
        hSection('이 탭에서 하는 일', `<p>학습 코스·단계, 애니메이션 속도, 현재 큐브의 면 상태·이동 이력·섞기 수열·이동 수, 연습 통계가 이 브라우저의 <b>localStorage</b>에 자동 저장됩니다. 서버로 전송되지 않으며 새로고침·재방문 시 마지막 저장 상태가 복원됩니다.</p>`, '📊'),
        hSection('통계 항목', hList([
          `<b>총 완료 횟수 · 최고 기록 · 평균 기록 · 누적 이동 수</b>: <b>연습</b> 탭에서 <b>무작위 섞기</b> 후 수동 회전으로 큐브를 완성했을 때만 갱신됩니다. 자동 풀이 재생이나 완성 상태로 초기화는 기록에 포함되지 않습니다.`,
          `<b>현재 논리 이동 수</b>: 현재 큐브에 적용된 논리 회전 수입니다. 학습 예시 셋업·섞기 같은 자동 동작도 포함될 수 있습니다.`,
          `<b>코어 자가진단</b>: 마지막으로 실행한 자가진단 결과(통과/실패와 세부 테스트)입니다.`,
          `<b>저장 상태 · 마지막 저장</b>: 자동 저장이 성공한 시각과 저장된 데이터의 <code>savedAt</code> 시각입니다.`,
        ]), '📈'),
        hSection('버튼 설명', hList([
          `<b>JSON 내보내기</b>: 브라우저에 저장된 데이터를 <code>rubiks-cube-state.json</code> 파일로 다운로드합니다. 백업하거나 다른 브라우저·PC로 옮길 때 사용하세요.`,
          `<b>JSON 가져오기</b>: 내보낸 JSON 파일을 선택해 저장 데이터를 복원합니다. 큐브 면 상태가 유효한지 검사한 뒤 큐브·학습 화면·연습·통계를 갱신하고, 잘못된 파일이면 “가져오기 실패: …”를 표시합니다.`,
          `<b>코어 자가진단</b>: R×4 복원, U×4 복원, R R' 복원, R2 R2 복원, 25수 섞기+역수열 복원 테스트로 논리 회전 엔진을 점검하고 결과를 표시·저장합니다.`,
          `<b>저장 초기화</b>: localStorage의 저장 데이터를 지우고 통계를 0(미실행)으로 되돌립니다. 현재 화면의 큐브와 학습 단계는 즉시 바뀌지 않으며, 이후 이동·저장이 일어나면 현재 상태가 다시 저장될 수 있습니다. 완전히 비우려면 초기화 후 새로고침하세요.`,
        ]), '🔘'),
        hSection('저장 데이터 구성', `<p>JSON에는 <code>version</code>, <code>savedAt</code>, <code>settings.animationSpeed</code>(애니메이션 속도), <code>learning.course</code>·<code>learning.lessonId</code>(학습 코스·단계), <code>practice.faces</code>·<code>history</code>·<code>scrambled</code>·<code>moveCount</code>(큐브 상태·이동 이력·섞기 수열), <code>stats</code>(통계)가 들어 있습니다. 저장 키는 <code>${hEsc(STORAGE_KEY)}</code>이며 개인정보는 포함되지 않습니다.</p>`, '🗂️'),
        hSection('문제 해결', hList([
          `<b>가져오기에 실패해요</b>: <b>JSON 내보내기</b>로 받은 파일인지, 파일이 손상되지 않았는지 확인하세요. 큐브 면 배열이 유효하지 않으면 복원이 거부됩니다.`,
          `<b>저장에 실패해요</b>: 브라우저 저장 공간이 가득 찼거나 시크릿(비공개) 모드일 수 있습니다. 저장 상태에 표시되는 “저장 실패: …” 메시지를 확인하세요.`,
          `<b>기록이 올라가지 않아요</b>: 연습 탭에서 <b>무작위 섞기</b> → 수동 회전으로 완성해야 반영됩니다.`,
          `<b>새로고침 후 상태가 달라요</b>: 저장 데이터는 마지막 저장 시점을 기준으로 복원됩니다. 필요하면 <b>코어 자가진단</b>으로 엔진을 확인하고, <b>저장 초기화</b>로 처음부터 다시 시작하세요.`,
        ]), '🛠️'),
        hCallout(`<b>팁</b> <b>JSON 내보내기</b>로 백업해 두면 브라우저 데이터를 지우거나 다른 환경으로 옮겨도 기록과 큐브 상태를 되살릴 수 있습니다.`),
      ].join('');
      return {
        title: '통계·저장 탭 도움말',
        badge: '자동 저장',
        subtitle: '학습·연습 기록과 큐브 상태의 저장·백업·진단 방법을 안내합니다.',
        body,
      };
    }

    // -------------------------------------------------------------------------
    // 모달 표시/닫기
    // -------------------------------------------------------------------------
    function updateHelpButton(tab, nudge){
      const key = HELP_TAB_META[tab] ? tab : 'learn';
      const meta = HELP_TAB_META[key];
      const btn = $('btn-help');
      if (!btn) return;
      btn.setAttribute('aria-label', meta.name + ' 탭 도움말 보기');
      btn.title = meta.name + ' 탭의 자세한 도움말 보기 (?)';
      btn.dataset.tab = key;
      if (nudge) {
        btn.classList.remove('help-nudge');
        void btn.offsetWidth;
        btn.classList.add('help-nudge');
        clearTimeout(btn._nudgeTimer);
        btn._nudgeTimer = setTimeout(() => btn.classList.remove('help-nudge'), 900);
      }
    }

    function updateHelpNav(){
      const keys = HELP_TAB_ORDER;
      const idx = Math.max(0, keys.indexOf(_helpTab));
      const prevKey = keys[(idx - 1 + keys.length) % keys.length];
      const nextKey = keys[(idx + 1) % keys.length];
      document.querySelectorAll('#help-nav [data-help-tab]').forEach(b => {
        const on = b.dataset.helpTab === _helpTab;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      const pos = $('help-nav-pos'); if (pos) pos.textContent = (idx + 1) + ' / ' + keys.length;
      const prev = $('btn-help-prev');
      if (prev) { prev.title = '이전 도움말: ' + HELP_TAB_META[prevKey].name; prev.setAttribute('aria-label', '이전 도움말: ' + HELP_TAB_META[prevKey].name + ' 탭 도움말'); }
      const next = $('btn-help-next');
      if (next) { next.title = '다음 도움말: ' + HELP_TAB_META[nextKey].name; next.setAttribute('aria-label', '다음 도움말: ' + HELP_TAB_META[nextKey].name + ' 탭 도움말'); }
      const pl = $('help-prev-label'); if (pl) pl.textContent = HELP_TAB_META[prevKey].name;
      const nl = $('help-next-label'); if (nl) nl.textContent = HELP_TAB_META[nextKey].name;
      const body = $('help-body');
      const activeBtn = document.querySelector('#help-nav [data-help-tab="' + _helpTab + '"]');
      if (body && activeBtn) body.setAttribute('aria-labelledby', activeBtn.id);
    }

    function renderHelpModal(tab){
      const key = HELP_TAB_META[tab] ? tab : 'learn';
      _helpTab = key;
      const meta = HELP_TAB_META[key];
      let data;
      try {
        if (key === 'learn') data = helpLearn();
        else if (key === 'practice') data = helpPractice();
        else if (key === 'solve') data = helpSolve();
        else data = helpStats();
      } catch (err) {
        data = {
          title: meta.name + ' 탭 도움말',
          badge: '도움말',
          subtitle: '도움말을 준비하는 중 문제가 발생했습니다.',
          body: hCallout('도움말을 표시하는 중 오류가 발생했습니다: ' + hEsc(err && err.message ? err.message : err), 'warn'),
        };
      }
      const modal = $('help-modal');
      if (!modal) return;
      modal.dataset.tab = key;
      $('help-icon').textContent = meta.icon;
      $('help-title').textContent = data.title;
      $('help-badge').textContent = data.badge || meta.name;
      $('help-subtitle').textContent = data.subtitle || '';
      const hb = $('help-body');
      if (hb) { hb.innerHTML = data.body || ''; hb.scrollTop = 0; }
      updateHelpNav();
    }

    function switchHelpTab(tab, focusNav){
      const key = HELP_TAB_META[tab] ? tab : 'learn';
      renderHelpModal(key);
      if (focusNav) {
        const b = document.querySelector('#help-nav [data-help-tab="' + _helpTab + '"]');
        if (b) b.focus();
      }
    }

    function cycleHelpTab(step){
      const idx = Math.max(0, HELP_TAB_ORDER.indexOf(_helpTab));
      const nextKey = HELP_TAB_ORDER[(idx + step + HELP_TAB_ORDER.length) % HELP_TAB_ORDER.length];
      switchHelpTab(nextKey, false);
      return nextKey;
    }

    function openHelp(tab){
      const key = HELP_TAB_META[tab] ? tab : (HELP_TAB_META[mode] ? mode : 'learn');
      _helpLastFocus = (document.activeElement && document.activeElement !== document.body) ? document.activeElement : null;
      renderHelpModal(key);
      const modal = $('help-modal');
      if (!modal) return;
      modal.hidden = false;
      helpOpen = true;
      const hb = $('help-body'); if (hb) hb.scrollTop = 0;
      const btn = $('btn-help');
      if (btn) btn.setAttribute('aria-expanded', 'true');
      const bodyFocus = $('help-body');
      if (bodyFocus) bodyFocus.focus();
    }

    function closeHelp(){
      const modal = $('help-modal');
      if (!modal || modal.hidden) return;
      modal.hidden = true;
      helpOpen = false;
      const btn = $('btn-help');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      const target = (_helpLastFocus && typeof _helpLastFocus.focus === 'function') ? _helpLastFocus : btn;
      if (target) { try { target.focus(); } catch (_e) {} }
      _helpLastFocus = null;
    }

    (function initHelpUI(){
      const btn = $('btn-help');
      if (btn) {
        btn.setAttribute('aria-expanded', 'false');
        btn.addEventListener('click', () => { if (helpOpen) closeHelp(); else openHelp(mode); });
      }
      const nav = $('help-nav');
      if (nav) {
        nav.innerHTML = '';
        HELP_TAB_ORDER.forEach(key => {
          const meta = HELP_TAB_META[key];
          const b = document.createElement('button');
          b.type = 'button';
          b.id = 'help-tab-' + key;
          b.className = 'help-nav-btn';
          b.dataset.helpTab = key;
          b.setAttribute('role', 'tab');
          b.setAttribute('aria-controls', 'help-body');
          b.setAttribute('aria-selected', 'false');
          b.title = meta.name + ' 탭 도움말 보기';
          b.innerHTML = '<span class="help-nav-ico" aria-hidden="true">' + meta.icon + '</span><span>' + hEsc(meta.name) + '</span>';
          b.addEventListener('click', () => switchHelpTab(key, false));
          nav.appendChild(b);
        });
      }
      const prevBtn = $('btn-help-prev');
      if (prevBtn) prevBtn.addEventListener('click', () => cycleHelpTab(-1));
      const nextBtn = $('btn-help-next');
      if (nextBtn) nextBtn.addEventListener('click', () => cycleHelpTab(1));
      const modal = $('help-modal');
      if (modal) {
        modal.addEventListener('click', (e) => {
          const t = e.target;
          if (t === modal || (t && t.classList && t.classList.contains('help-backdrop'))) closeHelp();
        });
      }
      const closeBtn = $('btn-help-close');
      if (closeBtn) closeBtn.addEventListener('click', closeHelp);
      const okBtn = $('btn-help-ok');
      if (okBtn) okBtn.addEventListener('click', closeHelp);
      document.addEventListener('keydown', (e) => {
        if (!modal || modal.hidden) return;
        if (e.key === 'Escape' || e.key === '?') {
          e.preventDefault();
          e.stopPropagation();
          closeHelp();
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          e.stopPropagation();
          const cur = document.activeElement;
          const inNav = !!(cur && cur.closest && cur.closest('#help-nav'));
          const idx = Math.max(0, HELP_TAB_ORDER.indexOf(_helpTab));
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          const nextKey = HELP_TAB_ORDER[(idx + dir + HELP_TAB_ORDER.length) % HELP_TAB_ORDER.length];
          switchHelpTab(nextKey, inNav);
          return;
        }
        if (e.key !== 'Tab') return;
        const focusables = Array.from(modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
          .filter(el => !el.disabled && el.tabIndex !== -1 && el.getClientRects().length > 0);
        if (!focusables.length) { e.preventDefault(); $('help-body').focus(); return; }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !modal.contains(active)) { e.preventDefault(); last.focus(); }
        } else if (active === last || !modal.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }, true);
      updateHelpNav();
      updateHelpButton(typeof mode === 'string' ? mode : 'learn', false);
    })();


    // Keyboard
    document.addEventListener('keydown', e => {
      if (!$('help-modal').hidden) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('select, input, textarea')) return;
      if (e.key === '?') { e.preventDefault(); openHelp(mode); return; }
      const face = /^Key([RULFDB])$/.exec(e.code);
      let target=null;
      if (face) { const mv = face[1] + (e.shiftKey ? "'" : ''); target = document.querySelector(`.manual-btn[data-move="${mv}"]`); }
      else if (e.code==='Space') target = (mode==='practice' ? $('btn-auto-beginner') : $('btn-play'));
      else if (e.code==='ArrowLeft') target = (mode==='practice' ? $('btn-undo') : $('btn-prev'));
      else if (e.code==='ArrowRight' && mode!=='practice') target = $('btn-next');
      if (!target) return; e.preventDefault(); if(!e.repeat) target.click();
    });
    document.addEventListener('keyup', e=>{ if(e.code==='Space' && e.target.matches('button')) e.preventDefault(); });

    // =========================================================================
    // 12. Init
    // =========================================================================
    function init(){
      loadState();
      try {
        initThree();
      } catch (err) {
        console.error(err);
        const box = document.getElementById('fatal-error') || document.createElement('div');
        box.id='fatal-error'; box.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;background:#450a0a;color:#fecaca;border:1px solid #f87171;padding:10px;border-radius:8px;font:12px/1.4 monospace;white-space:pre-wrap;max-height:40vh;overflow:auto';
        box.textContent = '3D 초기화 오류:\n' + (err && err.message ? err.message : String(err)) + '\n\nUI는 표시되지만 3D 큐브는 비활성화됩니다.';
        document.body.appendChild(box);
      }
      // 저장된 상태가 미완성이면 논리 면 상태에서 3D를 복원 (이동 이력/실물 입력 모두 지원)
      if (cubeState.history.length > 0 || !CubeCore.isSolved(cubeState)) {
        rebuildVisualFromLogical();
      } else {
        buildCube();
        resetAllLogical();
      }
      populateStages();
      $('course-select').value = currentCourse;
      $('stage-select').value = currentLesson.id;
      renderLesson();
      updatePractice();
      renderStats();
      showPanel('learn');
      // run quick self-test once to validate core move tables
      try { selfTest(); } catch(err) { stats.selfTest = '실패: ' + err.message; renderStats(); }
      try { renderColorInputFaces(clone(cubeState.faces)); } catch(err) { console.error(err); }

      function loop(){ requestAnimationFrame(loop); if (threeReady && !contextLost && !document.hidden) { controls.update(); renderer.render(scene,camera); if (showFaceDirectionLabels) updateFaceDirectionLabels(); } }
      loop();
    }

    window.addEventListener('load', init);
