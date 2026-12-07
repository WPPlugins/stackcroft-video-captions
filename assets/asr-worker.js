/* Stackcroft Caption Studio Free - local AI speech recognition worker, v0.6.4.
 * GPL-2.0-or-later. Inference is performed in a separate thread; no audio is
 * uploaded to WordPress. Model files are fetched from Hugging Face when not cached.
 * Executable libraries and WASM runtime are served locally.
 */
'use strict';
const TRANSFORMERS_URL = new URL('./vendor/transformers/transformers.js', self.location.href).href;
const SUPPORTED_MODELS = new Set(['Xenova/whisper-tiny', 'Xenova/whisper-base', 'Xenova/whisper-small']);
let cachedModel = '';
let transcriber = null;
function stringifyError(err) {
    return err instanceof Error ? err.message : String(err);
}
async function load(modelId, id) {
    if (!SUPPORTED_MODELS.has(modelId))
        throw new Error('Unsupported speech model.');
    if (transcriber && cachedModel === modelId)
        return;
    transcriber = null;
    cachedModel = '';
    const { pipeline, env } = await import(TRANSFORMERS_URL);
    // Keep the WASM runtime and its loader on the WordPress origin.
    env.backends.onnx.wasm.wasmPaths = new URL('./', TRANSFORMERS_URL).href;
    env.backends.onnx.wasm.proxy = false;
    env.allowLocalModels = false;
    env.allowRemoteModels = true;
    // The existing worker owns inference; unisolated pages use ORT's own safe default.
    // Model files, unlike the library and runtime, are still fetched from Hugging Face.
    const loaded = await pipeline('automatic-speech-recognition', modelId, {
        device: 'wasm',
        progress_callback: (item) => {
            if (item.status === 'progress' && Number.isFinite(Number(item.progress))) {
                self.postMessage({ type: 'progress', id, percent: Number(item.progress) });
            }
            else if (item.status === 'initiate') {
                self.postMessage({ type: 'progress', id, message: 'Preparing local speech model…' });
            }
        }
    });
    transcriber = loaded;
    cachedModel = modelId;
}
self.onmessage = async (event) => {
    const { id, type, modelId, pcm, options } = event.data || {};
    try {
        if (type === 'load') {
            await load(modelId, id);
            self.postMessage({ type: 'result', id, result: { loaded: true } });
            return;
        }
        if (type === 'transcribe') {
            await load(modelId, id);
            if (!(pcm instanceof ArrayBuffer))
                throw new Error('Invalid audio section supplied.');
            const audio = new Float32Array(pcm);
            if (!audio.length)
                throw new Error('Audio section is empty.');
            const result = await transcriber(audio, options || {});
            const chunks = Array.isArray(result?.chunks)
                ? result.chunks.map(c => ({ text: String(c.text || ''), timestamp: Array.isArray(c.timestamp) ? c.timestamp : [0, 0] }))
                : [];
            self.postMessage({ type: 'result', id, result: { text: String(result?.text || ''), chunks } });
            return;
        }
        throw new Error('Unrecognized worker operation.');
    }
    catch (error) {
        self.postMessage({ type: 'error', id, message: stringifyError(error) });
    }
};
