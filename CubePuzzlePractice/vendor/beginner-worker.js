/**
 * Beginner solver worker (module worker)
 * 단일 소스: 실제 풀이 로직은 js/solver-core.js를 사용한다.
 */
import { solveBeginnerByStages } from '../js/solver-core.js';

self.onmessage = (e) => {
  const data = e.data || {};
  if (data.type !== 'solve') return;
  try {
    if (!data.state || !data.state.faces) throw new Error('큐브 상태 데이터가 올바르지 않습니다.');
    const result = solveBeginnerByStages(data.state);
    self.postMessage({ type: 'solved', id: data.id, result });
  } catch (err) {
    self.postMessage({ type: 'error', id: data.id, error: err && err.message ? err.message : String(err) });
  }
};
