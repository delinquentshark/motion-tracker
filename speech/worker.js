/* Turns speech into words with times. Runs in the background, on the viewer's own device:
   the model is part of this site and the sound never leaves the browser. */
import { pipeline, env } from './transformers.min.js';
const here = f => new URL(f, self.location).pathname;
env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = here('./');
env.backends.onnx.wasm.wasmPaths = { mjs: new URL('./ort-wasm-simd-threaded.mjs', self.location).href, wasm: new URL('./ort-wasm-simd-threaded.wasm', self.location).href };
env.backends.onnx.wasm.numThreads = 1;
let ready = null;
const load = () => (ready ||= pipeline('automatic-speech-recognition', 'model', { device: 'wasm', dtype: 'q8', progress_callback: tell() }));
function tell() { // add up the parts so progress is one steady number
  const parts = {};
  return p => { if (p.status === 'progress' && p.total) { parts[p.file] = [p.loaded, p.total]; const v = Object.values(parts); postMessage({ loaded: v.reduce((a, x) => a + x[0], 0) }); } };
}
self.onmessage = async e => {
  const { id, audio, language } = e.data;
  try {
    const run = await load();
    if (!audio) return postMessage({ id, ok: true });
    const r = await run(audio, { return_timestamps: 'word', language: language || 'en', task: 'transcribe' });
    postMessage({ id, words: (r.chunks || []).map(c => ({ s: c.text, a: c.timestamp[0], b: c.timestamp[1] })) });
  } catch (x) { ready = null; postMessage({ id, error: String(x?.message || x) }); }
};
