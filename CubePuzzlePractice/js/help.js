/**
 * help.js
 * -----------------------------------------------------------------------------
 * 헤더 `?` 버튼과 탭별 상황 도움말 모달을 관리하는 모듈.
 *
 * - 현재 탭(`learn` / `practice` / `solve` / `stats`)과 앱 상태를 읽어 동적으로 상태 요약 카드를 생성
 * - 모달 내 탭 전환, 이전/다음 주제 이동, 키보드 단축키(←/→, Esc, ?), 포커스 트랩 및 복귀 지원
 * - 모든 동적 텍스트는 `hEsc()`로 HTML 이스케이프 처리하여 XSS를 방지
 */
export function initHelp(ctx) {
    // 11.5. 탭별 상황 도움말 (? 버튼 + 모달)
    // =========================================================================
        const HELP_TAB_META = {
      learn: { icon:'📖', name:'학습' },
      practice: { icon:'🎮', name:'연습' },
      solve: { icon:'🤖', name:'자동 풀이' },
      stats: { icon:'📊·설정', name:'통계·설정' },
      etc: { icon:'📝', name:'기타' },
    };
    const HELP_TAB_ORDER = ['learn', 'practice', 'solve', 'stats', 'etc'];
    let helpOpen = false;
    let _helpTab = 'learn';
    let _helpLastFocus = null;

    /** HTML 특수문자를 이스케이프하여 안전한 마크업 문자열로 변환한다. */
    function hEsc(v){ return String(v==null ? '' : v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
    /** 긴 문구를 최대 `n`자로 잘라 말줄임표(`…`)를 붙인다. */
    function hClip(v, n){ const s = String(v==null ? '' : v).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n-1) + '…' : s; }
    /** 키보드 단축키 배지(`<span class="help-kbd">`) HTML을 생성한다. */
    function hKbd(...keys){ return keys.map(k => '<span class="help-kbd">' + hEsc(k) + '</span>').join(' '); }
    /** 도움말 섹션 카드 마크업을 생성한다. */
    function hSection(title, inner, icon){
      return '<section class="help-section"><h3>' + (icon ? '<span class="help-h-ico" aria-hidden="true">' + icon + '</span>' : '') + hEsc(title) + '</h3>' + inner + '</section>';
    }
    /** 순서 있는(`ol`) 또는 없는(`ul`) 목록 마크업을 생성한다. */
    function hList(items, numbered, extraCls){
      const tag = numbered ? 'ol' : 'ul';
      return '<' + tag + ' class="help-list' + (numbered ? ' numbered' : '') + (extraCls ? ' ' + extraCls : '') + '">' + items.map(i => '<li>' + i + '</li>').join('') + '</' + tag + '>';
    }
    /** 2열 현재 상태 요약 그리드 마크업을 생성한다. */
    function hStats(pairs){
      return '<div class="help-status-grid">' + pairs.map(p => '<div class="help-stat"><div class="k">' + hEsc(p[0]) + '</div><div class="v">' + hEsc(p[1]) + '</div></div>').join('') + '</div>';
    }
    /** 안내/경고 강조 박스(callout) 마크업을 생성한다. */
    function hCallout(html, tone){
      return '<div class="help-callout' + (tone === 'warn' ? ' warn' : '') + '">' + html + '</div>';
    }

    // -------------------------------------------------------------------------
    // 학습 탭 도움말
    // -------------------------------------------------------------------------
    function helpLearn(){
      const moves = ctx.getLessonMoves(ctx.state.currentLesson);
      const list = ctx.LESSONS[ctx.state.currentCourse] || [];
      const idx = Math.max(0, list.findIndex(l => l.id === ctx.state.currentLesson.id));
      const solved = ctx.CubeCore.isSolved(ctx.state.cubeState);
      const courseName = ctx.state.currentCourse === 'beginner' ? '초급 8단계 (LBL)' : 'CFOP (2-look)';
      const stageRows = list.map(l => {
        const cur = l.id === ctx.state.currentLesson.id;
        return `<li class="${cur ? 'help-cur' : ''}">${hEsc(l.title)}${cur ? ' <span class="help-cur-badge">현재 단계</span>' : ''}</li>`;
      }).join('');
      const body = [
        hStats([
          ['현재 코스', courseName],
          ['현재 단계', `${idx + 1} / ${list.length} · ${ctx.state.currentLesson.title}`],
          ['진행 위치', `${ctx.state.currentStep} / ${moves.length} 수`],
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
        hSection(ctx.state.currentCourse === 'beginner' ? '초급 8단계 순서' : 'CFOP 구성', `<ul class="help-list help-stage-list">${stageRows}</ul>`, '🪜'),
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
        badge: `${ctx.state.currentCourse === 'beginner' ? '초급 8단계' : 'CFOP'} · ${idx + 1}/${list.length}`,
        subtitle: '단계별 목표와 공식을 3D 애니메이션·상세 해설로 익히는 방법을 안내합니다.',
        body,
      };
    }

    // -------------------------------------------------------------------------
    // 연습 탭 도움말
    // -------------------------------------------------------------------------
    function helpPractice(){
      const solved = ctx.CubeCore.isSolved(ctx.state.cubeState);
      const score = ctx.state.scored ? `이동 ${ctx.state.moveCount}회` : '-';
      const body = [
        hStats([
          ['큐브 상태', solved ? '완성 상태' : '섞인 상태'],
          ['기록', score],
          ['논리 이동 수', `${ctx.state.cubeState.moveCount}회 · 남은 역수열 ${ctx.state.cubeState.history.length}수`],
          ['역순 되돌리기', ctx.state.autoOn ? '실행 중 (일시정지 가능)' : '대기'],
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
      const solved = ctx.CubeCore.isSolved(ctx.state.cubeState);
      const len = ctx.state.solutionQueue.length;
      const hasSolution = len > 0;
      const srcMap = {
        'beginner': '초보자 8단계',
        'beginner-stage': '초보자 8단계',
        'beginner-history': '이력 역추적(초보자 대체)',
        'kociemba': 'Kociemba',
        'kociemba/cube.js': 'Kociemba',
      };
      const sourceLabel = ctx.state.solutionSource ? (srcMap[ctx.state.solutionSource] || ctx.state.solutionSource) : '';
      let stageTxt = '-';
      if (ctx.state.solutionStages.length) {
        const si = Math.max(0, Math.min(ctx.state.activeSolveStage, ctx.state.solutionStages.length - 1));
        const st = ctx.state.solutionStages[si];
        stageTxt = `${si + 1}/${ctx.state.solutionStages.length}${st ? ' · ' + st.name : ''}`;
        if (hasSolution) stageTxt += ` · ${ctx.state.solutionIndex}/${len}수 지점`;
      } else if (hasSolution) {
        stageTxt = `단계 구분 없음 · ${ctx.state.solutionIndex}/${len}수 지점`;
      }
      const solutionTxt = hasSolution
        ? `${len}수 · ${ctx.state.solutionStages.length ? ctx.state.solutionStages.length + '단계' : '단계 없음'}${sourceLabel ? ' · ' + sourceLabel : ''}`
        : '아직 없음';
      let an = null;
      try { an = ctx.analyzeStage(ctx.state.cubeState); } catch (_e) {}
      const solveStatus = ctx.$('solve-status') ? ctx.$('solve-status').textContent : '';
      const inputStatus = ctx.$('color-input-status') ? ctx.$('color-input-status').textContent : '';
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
          `<b>초기화</b>를 눌러 입력판을 완성 상태로 되돌리거나, <b>현재 큐브</b>로 지금 3D 큐브의 논리 상태를 입력판에 복사해 시작합니다.`,
          `실제 큐브를 각 면 정면에서 보고 <b>왼쪽 위부터 행 순서</b>로 3×3 색을 옮깁니다. 면 기준: <b>U</b> 윗면(흰색 센터), <b>R</b> 오른쪽(파랑), <b>F</b> 앞(빨강), <b>D</b> 아랫면(노랑), <b>L</b> 왼쪽(초록), <b>B</b> 뒤(주황). 센터(가운데 칸)는 고정이라 클릭되지 않습니다.`,
          `팔레트에서 색을 고른 뒤 칸을 클릭해 칠합니다. 팔레트 버튼에 색상별 현재 개수(<b>0/9 ~ 9/9</b>)가 표시되고, <b>색상당 최대 9개</b>까지 칠할 수 있습니다. 9개가 찬 색은 흐려지고 선택·10번째 칠하기가 차단되며 상태 문구로 안내합니다.`,
          `다른 색으로 바꾸려면 <b>지우개(×)</b>로 기존 칸을 비운 뒤 원하는 색을 칠합니다. 빈칸은 어두운 회색으로 표시되며, <b>되돌리기</b>로 최근 칸 변경(자동 채우기는 한 번에 묶어서)을 취소할 수 있습니다.`,
          `빈칸이 남아 있을 때는 아래 두 가지 자동 채우기를 사용할 수 있습니다.<br>• <b>확정 채우기</b>: 모든 합법 해에서 같은 색인 <b>100% 수학적 확정 칸만</b> 채웁니다. 실물 큐브 입력 시 안전하며, 후보가 여러 개인 칸은 비워둡니다. (5개 면 입력 시 대부분 전체 확정, 4개 면 이상 권장)<br>• <b>추정 완성</b>: 입력 제약과 패리티를 만족하는 첫 번째 유효 큐브 상태로 빈칸 전부를 채웁니다. 2~3개 면만 입력해도 빠르게 동작하지만 <b>복수 해가 가능해 실물과 다를 수 있습니다.</b>`,
          `<b>검사</b>로 규칙에 맞는지 확인하고, 통과하면 <b>입력 적용</b>을 누릅니다. 적용하면 3D 큐브와 논리 상태가 입력판대로 바뀌고 이동 이력·기존 풀이 수열·연습 기록이 초기화됩니다.`,
          `적용 후 <b>초보자 풀이 생성</b> 또는 <b>Kociemba 요청</b>을 눌러 현재 큐브 기준 풀이를 만드세요.`,
          `<b>JSON 저장</b>은 현재 큐브 상태를 <code>rubiks-cube-state.json</code> 파일로 다운로드하고, <b>JSON 열기</b>는 저장한 JSON 파일을 선택해 큐브 면·이동 이력·학습 설정·통계를 복원합니다. 불러오기가 끝나면 불러온 큐브 기준으로 <b>초보자 풀이를 자동으로(비동기로) 생성</b>합니다. 통계 탭의 <b>JSON 내보내기/가져오기</b>와 같은 파일 형식이라 서로 바꿔 쓸 수 있습니다.`,
          `<b>실물 큐브 입력</b> 제목을 클릭하면 이 섹션을 접거나 다시 펼칠 수 있습니다.`,
        ], true), '🎨'),
        hCallout(`<b>검사 항목</b> 빈칸 개수 · 6색 각 9개 · 센터 고정 · 실제로 존재하는 조각인지/중복 조각 여부 · 코너 꼬임 합(3의 배수) · 엣지 뒤집힘(짝수) · 코너/엣지 순열 홀짝 일치. “검사 실패: …” 메시지에 표시된 문제를 수정하세요.`, 'warn'),
        hSection('문제 해결', hList([
          `<b>풀이를 눌러도 반응이 없어요</b>: 계산 중이거나 애니메이션이 진행 중일 수 있습니다. 상태 문구를 확인하고 잠시 기다린 뒤 다시 누르세요. Kociemba 첫 요청은 초기화 때문에 오래 걸릴 수 있습니다.`,
          `<b>"이미 완성 상태입니다"가 나와요</b>: 큐브가 이미 완성되어 풀이가 필요 없는 상태입니다. <b>연습</b> 탭에서 섞거나 실물 큐브 입력을 적용하세요.`,
          `<b>"큐브 상태가 유효하지 않습니다"가 나와요</b>: 큐브 상태가 물리적으로 만들 수 없는 배치입니다. 실물 입력이라면 <b>검사</b>에서 오류를 확인해 수정하세요.`,
          `<b>확정 채우기에서 일부 칸이 비어 있어요</b>: 현재 입력만으로 여러 합법 상태가 가능해 확정할 수 없는 칸입니다. 해당 칸을 직접 입력하거나, 연습/테스트용이라면 <b>추정 완성</b>을 사용하세요.`,
          `<b>풀이가 현재 큐브와 맞지 않아요</b>: 풀이는 생성 시점의 큐브 상태를 기준으로 합니다. 그 뒤에 큐브를 직접 돌리거나 섞었다면 <b>초보자 풀이 생성</b> 또는 <b>Kociemba 요청</b>을 다시 눌러 새로 만드세요.`,
          `<b>3D와 입력판이 달라요</b>: <b>현재 큐브</b>로 현재 논리 상태를 입력판에 다시 불러오세요.`,
          `<b>JSON 열기에 실패해요</b>: <b>JSON 저장</b> 또는 통계 탭의 <b>JSON 내보내기</b>로 받은 파일인지, 큐브 면 데이터(<code>practice.faces</code>)가 유효한지 확인하세요.`,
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
    // -------------------------------------------------------------------------
    // 기타 탭 도움말
    // -------------------------------------------------------------------------
    function helpEtc(){
      const chip = (text, bg, fg, border) =>
        `<span style="display:inline-block;padding:1px 7px;border-radius:999px;background:${bg};color:${fg};border:1px solid ${border};font-size:11px;font-weight:700;line-height:1.6;vertical-align:middle;">${hEsc(text)}</span>`;
      const formula = (text) =>
        `<span style="display:inline-block;margin-top:4px;padding:4px 8px;border-radius:8px;background:#0f172a;border:1px solid #334155;color:#e2e8f0;font-weight:700;letter-spacing:.2px;">${hEsc(text)}</span>`;
      const step = (n, html) => `<div style="margin:4px 0;"><span style="display:inline-block;min-width:18px;color:#94a3b8;font-weight:700;">${n}.</span> ${html}</div>`;
      const note = (html) => `<div style="margin-top:6px;color:#cbd5e1;font-size:11px;line-height:1.7;">${html}</div>`;
      const colorDot = (name, hex) => `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:6px;"><span style="width:10px;height:10px;border-radius:999px;background:${hex};border:1px solid rgba(255,255,255,.35);display:inline-block;"></span><b>${hEsc(name)}</b></span>`;

      const body = [
        hSection('1) 하단/흰색 시작', hList([
          `<b>1. 흰색 십자가 맞추기</b>${note(`${colorDot('흰색','#f8fafc')}센터 기준으로 흰색 엣지 4개를 <b>십자(+)</b>로 맞춥니다.`)}${note(`맞춘 뒤 옆면 엣지 색이 각 면 <b>센터 색</b>과 일치하는지 확인합니다.`)}`,
          `<b>2. 2층까지 맞추기 공식</b>${note(`기준: <b>오른쪽 기준</b> / 위치 기억: <b>9시 → 12시</b>`)}${formula('내반 올시내')}`,
        ], true), '⬜'),
        hSection('2) 2층 / T자', hList([
          `<b>3. T자 맞추기 공식</b>${note(`${colorDot('흰색','#f8fafc')}면이 아래로 가게 뒤집은 뒤 시작합니다.`)}${note(`아래에서 <b>같은 색상 2개</b> 엣지면에 다른 색상/같은 색상( <b>노란색 제외</b> ) 상태를 확인합니다.`)}${note(`기준에 맞는 면을 찾고, 3층의 중앙 색상이 <b>왼쪽</b> 또는 <b>오른쪽</b>에 있을 때 <span style="background:#ffffff;color:#111827;padding:1px 5px;border-radius:4px;font-weight:700;">올돌내의 기준 방향</span>을 정합니다.`)}${formula('올돌내')}`,
          `<b>4. T자 아래 채워넣기 공식</b>${note(`조건: <b>흰색 코너</b>와 인접하는 코너/엣지 상태에서 적용`)}${formula('돌올돌내  돌돌  올돌내')}${note(`흰색 코너와 인접하는 코너/엣지 상태에서 공식 적용`)}${note(`조건에 맞는 색상이 없을 때는 <span style="display:inline-block;padding:2px 7px;border-radius:8px;background:#0f172a;border:1px solid #334155;color:#e2e8f0;font-weight:700;">돌올돌내 돌돌 올돌래</span> 공식을 사용해서 <b>흰색/노란색이 아닌 색상</b>을 기준 위치에 가도록 수정합니다.`)}`,
        ], true), '🧩'),
        hSection('3) 노란층 / 마무리', hList([
          `<b>5. 노란색 +자 맞추기</b>${note(`${colorDot('노란색','#facc15')}윗면에 <b>+자</b>를 만드는 단계`)}${formula('시시시내')}${note(`앞 <b>시계</b> 방향 - 오른쪽 <b>시계</b> 방향 - 위쪽 <b>시계</b> 방향 - 오른쪽 내리고 - 위 돌리고(<b>반시계</b>) - 아래 <b>반시계</b> 방향으로 돌리기`)}${note(`포인트: ${chip('흰색 3개 복귀','#eff6ff','#1e3a8a','#bfdbfe')} 확인`)}`,
          `<b>6. 3층 모두 같게 맞추기 (6시~9시)</b>${note(`조건: <b>6시~9시</b> 위치 기준, <span style="background:#ffffff;color:#111827;padding:1px 5px;border-radius:4px;font-weight:700;">왼쪽</span> 기준`)}${formula('내돌  올돌  내돌돌  올돌')}`,
          `<b>7. 노란색 다 맞추기 (U자 공식)</b>${note(`${colorDot('노란색','#facc15')}시작: 노란색 U자 공식 <b>2번째 코너</b>에 있으면 좋음`)}
            ${step(1,'오른쪽 내리고')}
            ${step(2,'F <b>반시계</b> 방향')}
            ${step(3,'왼쪽 올리고')}
            ${step(4,'앞 <b>시계</b> 방향 (흰색 코너+엣지 2개)')}
            ${step(5,'오른쪽 올리고')}
            ${step(6,'앞 <b>반시계</b> 방향 (흰색 엣지+코너, 왼쪽 하단으로)')}
            ${step(7,'왼쪽 내리기')}
            ${step(8,'앞 <b>시계</b> 방향 (흰색 3개 확인 후에 돌리면 됨)')}
            ${note(`${chip('반복','#fef3c7','#92400e','#fcd34d')} 이 공식 반복 (다 맞을 때까지)`)}`,
          `<b>8. 노란색이 다 맞으면 (코너 정렬)</b>${note(`확인: 코너면에 <b>같은 색상 2개</b>가 보임`)}${note(`자세: <b>코너면이 같은 쪽을 내가 보게</b> 하고 시작`)}
            ${step(1,'오른쪽 올리고(<b>시계</b> 방향)')}
            ${step(2,'뒤 오른쪽 방향으로 내리고(<b>반시계</b> 방향)')}
            ${step(3,'오른쪽 올리고(<b>시계</b> 방향)')}
            ${step(4,'앞쪽 <b>반시계</b> 방향 <b>2번</b>')}
            ${step(5,'오른쪽 내리고')}
            ${step(6,'노란색이 <b>5면</b>이 될 수 있도록 뒤쪽 왼쪽으로 올리기(<b>시계</b> 방향)')}
            ${step(7,'오른쪽 올리고')}
            ${step(8,'앞 왼쪽 <b>2번</b> 돌리고(<b>반시계</b>)')}
            ${step(9,'오른쪽 <b>2번</b> 내리기')}`,
        ], true), '🟨'),
        hCallout('<b>팁</b> 이 탭의 공식 이름은 손동작 암기용 메모입니다. 실제 적용 전에는 <b>기준 면(앞/오른쪽)</b>과 <b>시작 위치</b>를 먼저 확인하세요.'),
      ].join('');
      return {
        title: '기타',
        badge: '공식 메모',
        subtitle: '자주 쓰는 기본 공식/요령을 단계별로 빠르게 확인합니다.',
        body,
      };
    }

    function helpStats(){
      const fmtMs = ms => ms == null ? '-' : (ms / 1000).toFixed(1) + '초';
      const store = ctx.$('storage-status') ? ctx.$('storage-status').textContent.trim() : '';
      let savedAt = '저장 기록 없음';
      try {
        const raw = localStorage.getItem(ctx.STORAGE_KEY);
        if (raw) {
          const p = JSON.parse(raw);
          savedAt = p && p.savedAt ? new Date(p.savedAt).toLocaleString('ko-KR') : '저장됨';
        }
      } catch (_e) { savedAt = '확인 불가'; }
      const body = [
        hStats([
          ['총 완료 횟수', `${ctx.state.stats.totalSolves}회`],
          ['최고 기록', fmtMs(ctx.state.stats.bestTimeMs)],
          ['평균 기록', fmtMs(ctx.state.stats.avgTimeMs)],
          ['누적 이동 수', `${ctx.state.stats.totalMoves}회`],
          ['현재 논리 이동 수', `${ctx.state.cubeState.moveCount}회`],
          ['코어 자가진단', ctx.state.stats.selfTest || '미실행'],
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
        hSection('저장 데이터 구성', `<p>JSON에는 <code>version</code>, <code>savedAt</code>, <code>settings.animationSpeed</code>(애니메이션 속도), <code>learning.course</code>·<code>learning.lessonId</code>(학습 코스·단계), <code>practice.faces</code>·<code>history</code>·<code>ctx.state.scrambled</code>·<code>ctx.state.moveCount</code>(큐브 상태·이동 이력·섞기 수열), <code>ctx.state.stats</code>(통계)가 들어 있습니다. 저장 키는 <code>${hEsc(ctx.STORAGE_KEY)}</code>이며 개인정보는 포함되지 않습니다.</p>`, '🗂️'),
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
      const btn = ctx.$('btn-help');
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
      const pos = ctx.$('help-nav-pos'); if (pos) pos.textContent = (idx + 1) + ' / ' + keys.length;
      const prev = ctx.$('btn-help-prev');
      if (prev) { prev.title = '이전 도움말: ' + HELP_TAB_META[prevKey].name; prev.setAttribute('aria-label', '이전 도움말: ' + HELP_TAB_META[prevKey].name + ' 탭 도움말'); }
      const next = ctx.$('btn-help-next');
      if (next) { next.title = '다음 도움말: ' + HELP_TAB_META[nextKey].name; next.setAttribute('aria-label', '다음 도움말: ' + HELP_TAB_META[nextKey].name + ' 탭 도움말'); }
      const pl = ctx.$('help-prev-label'); if (pl) pl.textContent = HELP_TAB_META[prevKey].name;
      const nl = ctx.$('help-next-label'); if (nl) nl.textContent = HELP_TAB_META[nextKey].name;
      const body = ctx.$('help-body');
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
        else if (key === 'etc') data = helpEtc();
        else data = helpStats();
      } catch (err) {
        data = {
          title: meta.name + ' 탭 도움말',
          badge: '도움말',
          subtitle: '도움말을 준비하는 중 문제가 발생했습니다.',
          body: hCallout('도움말을 표시하는 중 오류가 발생했습니다: ' + hEsc(err && err.message ? err.message : err), 'warn'),
        };
      }
      const modal = ctx.$('help-modal');
      if (!modal) return;
      modal.dataset.tab = key;
      ctx.$('help-icon').textContent = meta.icon;
      ctx.$('help-title').textContent = data.title;
      ctx.$('help-badge').textContent = data.badge || meta.name;
      ctx.$('help-subtitle').textContent = data.subtitle || '';
      const hb = ctx.$('help-body');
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
      const key = HELP_TAB_META[tab] ? tab : (HELP_TAB_META[ctx.state.mode] ? ctx.state.mode : 'learn');
      _helpLastFocus = (document.activeElement && document.activeElement !== document.body) ? document.activeElement : null;
      renderHelpModal(key);
      const modal = ctx.$('help-modal');
      if (!modal) return;
      modal.hidden = false;
      helpOpen = true;
      const hb = ctx.$('help-body'); if (hb) hb.scrollTop = 0;
      const btn = ctx.$('btn-help');
      if (btn) btn.setAttribute('aria-expanded', 'true');
      const bodyFocus = ctx.$('help-body');
      if (bodyFocus) bodyFocus.focus();
    }

    function closeHelp(){
      const modal = ctx.$('help-modal');
      if (!modal || modal.hidden) return;
      modal.hidden = true;
      helpOpen = false;
      const btn = ctx.$('btn-help');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      const target = (_helpLastFocus && typeof _helpLastFocus.focus === 'function') ? _helpLastFocus : btn;
      if (target) { try { target.focus(); } catch (_e) {} }
      _helpLastFocus = null;
    }

    (function initHelpUI(){
      const btn = ctx.$('btn-help');
      if (btn) {
        btn.setAttribute('aria-expanded', 'false');
        btn.addEventListener('click', () => { if (helpOpen) closeHelp(); else openHelp(ctx.state.mode); });
      }
      const nav = ctx.$('help-nav');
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
      const prevBtn = ctx.$('btn-help-prev');
      if (prevBtn) prevBtn.addEventListener('click', () => cycleHelpTab(-1));
      const nextBtn = ctx.$('btn-help-next');
      if (nextBtn) nextBtn.addEventListener('click', () => cycleHelpTab(1));
      const modal = ctx.$('help-modal');
      if (modal) {
        modal.addEventListener('click', (e) => {
          const t = e.target;
          if (t === modal || (t && t.classList && t.classList.contains('help-backdrop'))) closeHelp();
        });
      }
      const closeBtn = ctx.$('btn-help-close');
      if (closeBtn) closeBtn.addEventListener('click', closeHelp);
      const okBtn = ctx.$('btn-help-ok');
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
        if (!focusables.length) { e.preventDefault(); ctx.$('help-body').focus(); return; }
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
      updateHelpButton(typeof ctx.state.mode === 'string' ? ctx.state.mode : 'learn', false);
    })();

  return {
    openHelp,
    closeHelp,
    renderHelpModal,
    updateHelpButton,
    get helpOpen(){ return helpOpen; }
  };
}
