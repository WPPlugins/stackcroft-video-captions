/* Stackcroft Video Captions – local media compatibility. GPL-2.0-or-later. */
// Native decoding first; local HEVC software fallback for unsupported streams.
import * as MB from './vendor/mediabunny/mediabunny.mjs';
export async function probeVideo(file, signal) {
    const element = document.createElement('video');
    const url = URL.createObjectURL(file);
    element.preload = 'auto';
    element.muted = true;
    element.playsInline = true;
    // A loadedmetadata event is insufficient: audio-only playback may still report a duration.
    try {
        return await new Promise((resolve, reject) => {
            let timer;
            const cleanup = () => {
                clearTimeout(timer);
                element.removeEventListener('loadeddata', ready);
                element.removeEventListener('error', failed);
                signal?.removeEventListener('abort', aborted);
            };
            const done = (result) => {
                cleanup();
                resolve(result);
            };
            const ready = () => done(element.videoWidth > 0 && element.videoHeight > 0 && element.readyState >= 2 && Number.isFinite(element.duration) && element.duration > 0);
            const failed = () => done(false);
            const aborted = () => {
                cleanup();
                reject(new DOMException('Import cancelled', 'AbortError'));
            };
            element.addEventListener('loadeddata', ready);
            element.addEventListener('error', failed);
            signal?.addEventListener('abort', aborted, { once: true });
            timer = setTimeout(failed, 12000);
            if (signal?.aborted) {
                aborted();
                return;
            }
            element.src = url;
            element.load();
        });
    }
    finally {
        element.removeAttribute('src');
        element.load();
        URL.revokeObjectURL(url);
    }
}
export async function prepareCompatibleVideo(file, { signal, onStatus = () => { } } = {}) {
    const check = () => {
        if (signal?.aborted)
            throw new DOMException('Import cancelled', 'AbortError');
    };
    check();
    onStatus('Checking video compatibility…');
    let input, conversion, abortConversion, track, codec = null, sourceAudio;
    try {
        // Keep working browser-native formats unchanged, even when the container is not known to Mediabunny.
        const playable = await probeVideo(file, signal);
        check();
        try {
            input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) });
            track = await input.getPrimaryVideoTrack();
            if (track)
                codec = await track.getCodec();
        }
        catch (error) {
            if (playable)
                return file;
            throw new Error('Cannot identify the video stream. Convert the source to MP4 (H.264/AAC).');
        }
        if (!track)
            throw new Error('No video stream found. Choose a video file, not an audio-only MP4.');
        if (playable && codec !== 'hevc')
            return file;
        let decodable = await track.canDecode();
        let softwareFallback = false;
        if (codec === 'hevc' && (!decodable || !playable)) {
            softwareFallback = true;
            onStatus('Loading local H.265 / HEVC decoder…');
            const { registerHevcDecoder } = await import('./vendor/hevcjs/index.js');
            await registerHevcDecoder({ force: true, workerUrl: new URL('./vendor/hevcjs/decode-worker.js', import.meta.url).href });
            check();
            // Reopen the input so any earlier native capability result cannot be reused.
            input.dispose();
            input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) });
            track = await input.getPrimaryVideoTrack();
            decodable = !!track && await track.canDecode();
        }
        check();
        if (playable && decodable && !softwareFallback)
            return file;
        if (!decodable)
            throw new Error(`${codec === 'hevc' ? 'H.265 / HEVC' : (codec || 'This video codec')} is not decodable in this browser. Install a supported system decoder or convert the source to MP4 (H.264/AAC), then import it again. The source has not been changed.`);
        if (await MB.getFirstEncodableVideoCodec(['avc']) !== 'avc')
            throw new Error('H.264 encoding is unavailable in this browser. Try a current desktop Chrome or Edge.');
        sourceAudio = await input.getPrimaryAudioTrack();
        check();
        onStatus('Preparing compatible H.264 video…');
        const output = new MB.Output({ format: new MB.Mp4OutputFormat(), target: new MB.BufferTarget() });
        // Retain original frame timestamps and dimensions. Use a generous quality target.
        conversion = await MB.Conversion.init({ input, output, tracks: 'primary', video: { codec: 'avc', bitrate: MB.QUALITY_HIGH, forceTranscode: true }, audio: { codec: 'aac' } });
        if (!conversion.isValid || conversion.discardedTracks.some(item => item.track === track || item.track === sourceAudio))
            throw new Error('The video or audio track cannot be converted without losing media.');
        abortConversion = () => {
            void conversion.cancel().catch(() => { });
        };
        signal?.addEventListener('abort', abortConversion, { once: true });
        if (signal?.aborted) {
            abortConversion();
            check();
        }
        conversion.onProgress = f => onStatus(`Converting to H.264… ${Math.floor(Math.max(0, Math.min(1, f)) * 100)}%`);
        try {
            await conversion.execute();
        }
        catch (error) {
            check();
            throw error;
        }
        check();
        if (!output.target.buffer?.byteLength)
            throw new Error('Conversion generated no video data.');
        const result = new File([output.target.buffer], file.name.replace(/\.[^.]+$/, '') + '-compatible.mp4', { type: 'video/mp4' });
        onStatus('Verifying converted video…');
        if (!await probeVideo(result, signal))
            throw new Error('Converted video cannot be previewed. The original file is unchanged.');
        return result;
    }
    finally {
        if (abortConversion)
            signal?.removeEventListener('abort', abortConversion);
        input?.dispose();
    }
}
export async function prepareWithDialog(file, onStatus) {
    const controller = new AbortController();
    const dialog = document.createElement('dialog');
    dialog.className = 'export-complete-dialog';
    dialog.setAttribute('aria-label', 'Video compatibility');
    const heading = document.createElement('h2');
    heading.textContent = 'Preparing your video';
    const message = document.createElement('p');
    message.setAttribute('aria-live', 'polite');
    const note = document.createElement('p');
    note.textContent = 'Local processing. Your original file remains unchanged.';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'ghost';
    cancel.textContent = 'Cancel';
    const stop = () => {
        controller.abort();
        cancel.disabled = true;
        message.textContent = 'Cancelling…';
    };
    cancel.addEventListener('click', stop);
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        stop();
    });
    dialog.append(heading, message, note, cancel);
    document.body.append(dialog);
    try {
        if (typeof dialog.showModal === 'function')
            dialog.showModal();
        else
            dialog.open = true;
        return await prepareCompatibleVideo(file, { signal: controller.signal, onStatus: text => {
                message.textContent = text;
                onStatus?.(text);
            } });
    }
    finally {
        if (dialog.open && typeof dialog.close === 'function')
            dialog.close();
        dialog.remove();
    }
}
