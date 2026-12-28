/* Rubik's cube solver worker (cube.js + solve.js) */
let ready = false;
let initError = null;

function ensureReady() {
  if (ready) return;
  try {
    // When served from same folder, relative import works.
    importScripts('./cube.js', './solve.js');
    if (typeof Cube === 'undefined' || typeof Cube.initSolver !== 'function') {
      throw new Error('Cube solver not available in worker');
    }
    Cube.initSolver();
    ready = true;
  } catch (e) {
    initError = e;
    throw e;
  }
}

self.onmessage = function (e) {
  const data = e.data || {};
  if (data.type === 'init') {
    try {
      ensureReady();
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', error: (err && err.message) ? err.message : String(err) });
    }
    return;
  }
  if (data.type === 'solve') {
    try {
      ensureReady();
      const facelets = String(data.facelets || '');
      const cube = Cube.fromString(facelets);
      const solution = cube.solve();
      self.postMessage({ type: 'solved', id: data.id, solution: String(solution || '') });
    } catch (err) {
      self.postMessage({ type: 'error', id: data.id, error: (err && err.message) ? err.message : String(err) });
    }
  }
};
