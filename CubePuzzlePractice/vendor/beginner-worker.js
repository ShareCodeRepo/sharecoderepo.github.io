/* Beginner solver worker */
const FACE_ORDER = ['U','R','F','D','L','B'];
const FACE_COLOR = { U:'Y', R:'G', F:'R', D:'W', L:'B', B:'O' };
function rotateFaceCW(a){ return [a[6],a[3],a[0],a[7],a[4],a[1],a[8],a[5],a[2]]; }
function rotateFaceCCW(a){ return [a[2],a[5],a[8],a[1],a[4],a[7],a[0],a[3],a[6]]; }
function cycle4(obj, [a1,i1],[a2,i2],[a3,i3],[a4,i4],dir=1){ const v1=obj[a1][i1],v2=obj[a2][i2],v3=obj[a3][i3],v4=obj[a4][i4]; if(dir===1){ obj[a1][i1]=v4; obj[a2][i2]=v1; obj[a3][i3]=v2; obj[a4][i4]=v3; } else { obj[a1][i1]=v2; obj[a2][i2]=v3; obj[a3][i3]=v4; obj[a4][i4]=v1; } }
function applyMoveToFaces(faces, move){ const base=move[0]; const turns = move.endsWith("2") ? 2 : (move.endsWith("'") ? 3 : 1); for(let t=0;t<turns;t++){ if(base==='U'){ faces.U=rotateFaceCW(faces.U); cycle4(faces,['B',2],['R',2],['F',2],['L',2],1); cycle4(faces,['B',1],['R',1],['F',1],['L',1],1); cycle4(faces,['B',0],['R',0],['F',0],['L',0],1);} else if(base==='D'){ faces.D=rotateFaceCW(faces.D); cycle4(faces,['F',6],['R',6],['B',6],['L',6],1); cycle4(faces,['F',7],['R',7],['B',7],['L',7],1); cycle4(faces,['F',8],['R',8],['B',8],['L',8],1);} else if(base==='R'){ faces.R=rotateFaceCW(faces.R); cycle4(faces,['U',8],['B',0],['D',8],['F',8],1); cycle4(faces,['U',5],['B',3],['D',5],['F',5],1); cycle4(faces,['U',2],['B',6],['D',2],['F',2],1);} else if(base==='L'){ faces.L=rotateFaceCW(faces.L); cycle4(faces,['U',0],['F',0],['D',0],['B',8],1); cycle4(faces,['U',3],['F',3],['D',3],['B',5],1); cycle4(faces,['U',6],['F',6],['D',6],['B',2],1);} else if(base==='F'){ faces.F=rotateFaceCW(faces.F); cycle4(faces,['U',6],['R',0],['D',2],['L',8],1); cycle4(faces,['U',7],['R',3],['D',1],['L',5],1); cycle4(faces,['U',8],['R',6],['D',0],['L',2],1);} else if(base==='B'){ faces.B=rotateFaceCW(faces.B); cycle4(faces,['U',2],['L',0],['D',6],['R',8],1); cycle4(faces,['U',1],['L',3],['D',7],['R',5],1); cycle4(faces,['U',0],['L',6],['D',8],['R',2],1);} } }
const CubeCore={ toFaceletString(state){ const map={W:'D',G:'R',R:'F',Y:'U',B:'L',O:'B'}; return ['U','R','F','D','L','B'].map(f=>state.faces[f].map(c=>map[c]||c).join('')).join(''); } };
function cloneState(state){ return { faces: JSON.parse(JSON.stringify(state.faces)), history:(state.history||[]).slice(), moveCount:state.moveCount||0 }; }
function applySeq(state, seq, source='solver'){ for(const m of seq){ applyMoveToFaces(state.faces,m); state.history.push(m); state.moveCount=(state.moveCount||0)+1; state.lastSource=source; } return state; }
function solved(state){ return ['U','R','F','D','L','B'].every(face => state.faces[face].every(c=>c===state.faces[face][4])); }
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
      const CROSS=[[32,25],[28,16],[34,52],[30,43]];
      const CORNERS=[[29,26,15],[27,44,24],[33,53,42],[35,17,51]];
      const MIDDLE=[[23,12],[21,41],[50,39],[48,14]];
      const TOP_EDGES=[[5,10],[7,19],[3,37],[1,46]];
      const TOP_CORNERS=[[8,9,20],[6,18,38],[0,36,47],[2,45,11]];
      const ok=(st,piece)=>piece.every(i=>st[i]===SOLVED[i]);
      const all=(st,list)=>list.every(p=>ok(st,p));

      let cur=CubeCore.toFaceletString(state).split('');
      const moves=[];
      const stages=[];
      const stageNames=['1단계 흰색 십자가','2단계 흰색 코너','3단계 두 번째 층','4단계 노란 십자가','5단계 노란 엣지 정렬','6단계 노란 코너 위치','7단계 노란 코너 방향'];
      const stageGoals=[
        '흰색 엣지 4개를 맞추고 옆면 색도 일치시킵니다.',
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
      const U=[['U'],["U'"],['U2']];
      const all18=Object.keys(PERM).map(m=>[m]);
      const triggers=[];
      for(const x of ['R','L','F','B']) for(const u of ['U',"U'",'U2']) triggers.push([x,u,x+"'"],[x+"'",u,x]);

      const steps = [
        ()=>addPieces(all18, [], CROSS, 7),
        ()=>addPieces(U.concat(triggers), CROSS, CORNERS, 4),
        ()=>{ const F2=CROSS.concat(CORNERS); const inserts=rotations("U R U' R' U' F' U F").concat(rotations("U' L' U L U F U' F'")); return addPieces(U.concat(inserts), F2, MIDDLE, 5); },
        ()=>{ const F2L=CROSS.concat(CORNERS).concat(MIDDLE); return search(U.concat(rotations("F R U R' U' F'")), st=>all(st,F2L) && [1,3,5,7].every(i=>st[i]==='U'), 7); },
        ()=>{ const F2L=CROSS.concat(CORNERS).concat(MIDDLE); return search(U.concat(rotations("R U R' U R U2 R'")), st=>all(st,F2L) && all(st,TOP_EDGES), 7); },
        ()=>{ const F2L=CROSS.concat(CORNERS).concat(MIDDLE); const placed=(st,p)=>p.map(i=>st[i]).sort().join('')===p.map(i=>SOLVED[i]).sort().join(''); return search(rotations("U R U' L' U R' U' L"), st=>all(st,F2L) && all(st,TOP_EDGES) && TOP_CORNERS.every(p=>placed(st,p)), 4); },
        ()=>{ for(let c=0;c<4;c++){ for(let n=0; cur[8]!=='U' && n<6; n++) commit(["R'","D'",'R','D']); commit(['U']); } for(let i=0;i<3 && cur.join('')!==SOLVED;i++) commit(['U']); return cur.join('')===SOLVED; }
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
      return {ok: cur.join('')===SOLVED, moves:outMoves, stages, note:(cur.join('')===SOLVED?('초보자 7단계 풀이 ('+outMoves.length+'수)'): '풀이 생성 후 검증에 실패했습니다.')};
    }

    
function rot180(a){ return [a[8],a[7],a[6],a[5],a[4],a[3],a[2],a[1],a[0]]; }
// 실제 큐브(흰색=U, 노랑=D) -> 솔버 내부 기준(흰색=D, 노랑=U)로 변환
function remapStateForSolver(state){
  const f = state.faces;
  const faces = {
    U: rot180(f.D),
    D: rot180(f.U),
    F: rot180(f.F),
    B: rot180(f.B),
    R: rot180(f.R),
    L: rot180(f.L)
  };
  return Object.assign({}, state, { faces });
}
const MOVE_MAP_BACK = { U:'D', D:'U', F:'F', B:'B', R:'R', L:'L' };
function remapMoveFromSolver(move){
  const m = String(move||'');
  const f0 = m[0]; const suf = m.slice(1);
  return (MOVE_MAP_BACK[f0]||f0) + suf;
}
function remapResultFromSolver(res){
  if(!res) return res;
  if(Array.isArray(res.moves)) res.moves = res.moves.map(remapMoveFromSolver);
  if(Array.isArray(res.stages)) res.stages = res.stages.map(st => {
    if(st && Array.isArray(st.moves)) st.moves = st.moves.map(remapMoveFromSolver);
    return st;
  });
  return res;
}

self.onmessage = (e)=>{
  const data=e.data||{};
  if(data.type==='solve'){
    try {
      if(!data.state || !data.state.faces) throw new Error('큐브 상태 데이터가 올바르지 않습니다.');
      const res = remapResultFromSolver(solveBeginnerByStages(remapStateForSolver(data.state)));
      self.postMessage({type:'solved', id:data.id, result:res});
    } catch(err){
      self.postMessage({type:'error', id:data.id, error: err && err.message ? err.message : String(err)});
    }
  }
};
