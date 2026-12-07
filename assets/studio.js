/* Stackcroft Caption Studio – 0.7.42 Free
 * Browser media and project processing; no video is uploaded to WordPress.
 * Copyright (c) Stackcroft. GPL-2.0-or-later.
 */
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const video = $('sourceVideo');
    const canvas = $('previewCanvas');
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: false });
    const Engine = window.SCCCaptionEngine;
    const watermark = new Image();
    watermark.src = new URL('./video-captions-watermark.png', window.SCC_CONFIG.workerUrl).href;
    watermark.addEventListener('load', () => {
        if (canEdit())
            draw(true);
    });
    async function ensureWatermark() {
        await watermark.decode();
        if (!watermark.naturalWidth)
            throw new Error('Export logo could not be loaded. Reload the studio.');
    }
    function paintWatermark(target, w, h) {
        if (!watermark.complete || !watermark.naturalWidth)
            return;
        const width = w * .8;
        const height = width * watermark.naturalHeight / watermark.naturalWidth;
        const factor = Math.min(1, h * .8 / height);
        target.save();
        target.globalAlpha = .30;
        target.drawImage(watermark, (w - width * factor) / 2, (h - height * factor) / 2, width * factor, height * factor);
        target.restore();
    }
    const DB_NAME = 'stackcroft-caption-studio-v1';
    const DB_STORE = 'projects';
    const DB_MEDIA_STORE = 'project-media';
    const storedMediaSignatures = new Map(); // Each movie is stored once, not at every transcript checkpoint.
    const DEFAULT_STYLE = {
        fontFamily: 'Montserrat', fontSize: 54, position: 0.77, captionCase: 'original',
        baseColor: '#ffffff', impactColor: '#f6d164', strokeColor: '#080d17',
        outlineWidth: 6, backdrop: true, backdropStyle: 'pill', backdropOpacity: .78, timingOffset: 0,
        captionMode: 'karaoke', globalEffect: 'none'
    };
    let db = null;
    let project = freshProject();
    let selectedIndex = -1;
    let videoUrl = null;
    let savedTimer = 0;
    let lastDraw = 0;
    let renderJob = null;
    let audioCapture = null;
    let externalAudio = null;
    let currentToastTimer = 0;
    let canStore = true;
    let forceRender = false;
    let aiJob = null;
    let activeAsrModel = '';
    const MODEL_DETAILS = {
        'Xenova/whisper-tiny': 'Fast · Whisper Tiny (39M parameters). Quick drafts, lower accuracy.',
        'Xenova/whisper-base': 'Balanced · Whisper Base (74M parameters). Good everyday quality; select the spoken language.',
        'Xenova/whisper-small': 'Ultra Accuracy · Whisper Small (244M parameters). Slower and more memory-intensive; initial model download may be several hundred MB. Review AI output.',
    };
    const DEFAULT_AI_NOTICE = 'No fixed duration limit. AI processes the recording in 25-second sections and saves progress after every section. Keep this tab open; first use downloads the speech model. The media engine is bundled locally.';
    const AI_SEGMENT_SECONDS = 25;
    const AI_CONTEXT_SECONDS = 1.5;
    const AI_SAMPLE_RATE = 16000;
    const MEDIA_BUNNY_URL = new URL('./vendor/mediabunny/mediabunny.mjs', window.SCC_CONFIG.workerUrl).href;
    // Speech recognition runs in a dedicated module Web Worker. Audio decoding still
    // uses browser APIs, but the large Whisper inference pipeline never occupies
    // the UI thread.
    let asrWorker = null;
    let asrRequestId = 0;
    const asrRequests = new Map();
    let wordPage = 0;
    const WORDS_PER_PAGE = 180;
    let cachedGroups = null;
    let loadedFontFamily = '';
    let drawFrameCallbackId = null;
    let captionPreviewEnabled = true;
    let sourceInfoCache = null;
    function freshProject() {
        const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `project-${Date.now()}-${Math.round(Math.random() * 100000)}`;
        return { id, name: 'Untitled video', fileName: '', video: null, words: [], transcription: null, style: { ...DEFAULT_STYLE }, createdAt: Date.now(), updatedAt: Date.now() };
    }
    function toast(message, isError = false) {
        const el = $('toast');
        el.textContent = message;
        el.classList.toggle('error', isError);
        el.classList.add('visible');
        clearTimeout(currentToastTimer);
        currentToastTimer = setTimeout(() => el.classList.remove('visible'), 5200);
    }
    function status(text) {
        $('storageStatus').textContent = text;
    }
    function formatTime(sec) {
        if (!Number.isFinite(sec))
            return '00:00';
        const s = Math.max(0, Math.floor(sec));
        return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    }
    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    const num = (x, fallback) => x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? fallback : Number(x);
    function escapeFile(name) {
        return String(name || 'caption-studio').replace(/\.[^/.]+$/, '').replace(/[^a-z0-9_-]+/gi, '_').slice(0, 64) || 'caption-studio';
    }
    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    function downloadText(content, filename, type) {
        downloadBlob(new Blob([content], { type }), filename);
    }
    function canEdit() {
        return !!project.video && video.videoWidth > 0 && video.videoHeight > 0 && Number.isFinite(video.duration) && video.duration > 0;
    }
    function markDirty() {
        cachedGroups = null;
        project.updatedAt = Date.now();
        status('Unsaved changes…');
        clearTimeout(savedTimer);
        savedTimer = setTimeout(saveProject, 700);
        draw();
    }
    function openDB() {
        if (!('indexedDB' in window))
            return Promise.reject(new Error('IndexedDB unavailable'));
        return new Promise((resolve, reject) => {
            // DB version 2 adds a separate store for large video files. Existing v0.1/v0.2
            // project records migrate lazily on the next save and remain readable.
            const req = indexedDB.open(DB_NAME, 2);
            req.onupgradeneeded = () => {
                const database = req.result;
                if (!database.objectStoreNames.contains(DB_STORE)) {
                    const store = database.createObjectStore(DB_STORE, { keyPath: 'id' });
                    store.createIndex('updatedAt', 'updatedAt');
                }
                if (!database.objectStoreNames.contains(DB_MEDIA_STORE)) {
                    database.createObjectStore(DB_MEDIA_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('Could not open project database'));
        });
    }
    function storeRequest(mode, action) {
        return new Promise((resolve, reject) => {
            if (!db)
                return reject(new Error('Browser project storage is not available'));
            const tx = db.transaction(DB_STORE, mode);
            const st = tx.objectStore(DB_STORE);
            const req = action(st);
            let result;
            req.onerror = () => reject(req.error || new Error('Project storage failed'));
            req.onsuccess = () => {
                result = req.result;
            };
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error || new Error('Project storage transaction failed'));
            tx.onabort = () => reject(tx.error || new Error('Project storage was aborted'));
        });
    }
    function mediaSignature(file) {
        return file ? `${file.name || ''}:${file.size || 0}:${file.lastModified || 0}` : '';
    }
    function mediaRequest(mode, action) {
        return new Promise((resolve, reject) => {
            if (!db)
                return reject(new Error('Browser project storage is not available'));
            const tx = db.transaction(DB_MEDIA_STORE, mode);
            const req = action(tx.objectStore(DB_MEDIA_STORE));
            let result;
            req.onerror = () => reject(req.error || new Error('Media storage failed'));
            req.onsuccess = () => {
                result = req.result;
            };
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error || new Error('Media storage transaction failed'));
            tx.onabort = () => reject(tx.error || new Error('Media storage was aborted'));
        });
    }
    function captureExportSettings() {
        return Object.fromEntries(['exportResolution', 'exportFps', 'exportQuality'].map(id => [id, $(id).value]));
    }
    function restoreExportSettings(settings) {
        const defaults = { exportResolution: '1080', exportFps: 'original', exportQuality: 'high' };
        for (const [id, fallback] of Object.entries(defaults)) {
            const control = $(id);
            const value = settings?.[id];
            control.value = [...control.options].some(option => option.value === value) ? value : fallback;
        }
        showExportInfo(null);
    }
    async function saveProject() {
        if (!db || !canStore) {
            status('Session only • no storage');
            return false;
        }
        const snapshot = project;
        snapshot.exportSettings = captureExportSettings();
        const mediaId = snapshot.mediaId || snapshot.id;
        let mediaStored = !snapshot.video;
        const signature = mediaSignature(snapshot.video);
        try {
            if (snapshot.video) {
                if (storedMediaSignatures.get(mediaId) !== signature) {
                    try {
                        await mediaRequest('readwrite', st => st.put({ id: mediaId, file: snapshot.video, signature }));
                        storedMediaSignatures.set(mediaId, signature);
                    }
                    catch (mediaErr) {
                        // Transcript text can still be saved if a big media file exceeds browser quota.
                        console.warn('Media file could not be stored; captions will still be saved.', mediaErr);
                        toast('Video could not be stored in browser storage. Captions will still be saved; reselect the original video after reopening this project.', true);
                    }
                }
                mediaStored = storedMediaSignatures.get(mediaId) === signature;
            }
            const { video: omittedVideo, ...metadata } = snapshot;
            await storeRequest('readwrite', st => st.put({ ...metadata, hasVideo: mediaStored && !!snapshot.video }));
            status(mediaStored ? 'Captions saved in this browser' : 'Captions saved • original video may need reimport');
            return mediaStored;
        }
        catch (err) {
            status('Not saved • browser storage error');
            toast('Could not save your transcript. Export a JSON backup or free up browser storage. ' + (err.message || ''), true);
            return false;
        }
    }
    let namedSaveBusy = false;
    async function saveNamedProject(asCopy) {
        if (namedSaveBusy || aiJob || renderJob || compatibilityBusy)
            return toast('Finish the current operation first.', true);
        const name = $('saveProjectName').value.trim().slice(0, 110);
        if (!name || (!project.video && !project.words.length))
            return toast('Enter a name and add a video or transcript first.', true);
        namedSaveBusy = true;
        clearTimeout(savedTimer);
        savedTimer = 0;
        for (const id of ['saveAsNew', 'saveExisting', 'cancelSaveProject', 'saveProjectName'])
            $(id).disabled = true;
        try {
            const originalName = project.name;
            if (!asCopy)
                project.name = name;
            const ok = await saveProject();
            if (!ok) {
                if (!asCopy)
                    project.name = originalName;
                throw new Error('Project or source video could not be saved. Check browser storage.');
            }
            if (asCopy) {
                const stored = await storeRequest('readonly', st => st.get(project.id));
                if (!stored)
                    throw new Error('Saved project not found. Try again.');
                const id = freshProject().id;
                await storeRequest('readwrite', st => st.put({ ...stored, id, name, mediaId: stored.mediaId || stored.id, createdAt: Date.now(), updatedAt: Date.now() }));
            }
            $('saveProjectDialog').close();
            toast(asCopy ? 'Named version saved. Continue editing your current project.' : 'Project saved: ' + name);
            if (!$('projectsView').hidden)
                await renderProjects();
        }
        catch (e) {
            toast(e.message, true);
        }
        finally {
            namedSaveBusy = false;
            for (const id of ['saveAsNew', 'saveExisting', 'cancelSaveProject', 'saveProjectName'])
                $(id).disabled = false;
        }
    }
    function listProjects() {
        return storeRequest('readonly', st => st.getAll());
    }
    async function getProject(id) {
        const p = await storeRequest('readonly', st => st.get(id));
        if (!p)
            return p;
        // Legacy versions kept a full video Blob inside each project record.
        const media = await mediaRequest('readonly', st => st.get(p.mediaId || id));
        if (media?.file) {
            p.video = media.file;
            storedMediaSignatures.set(p.mediaId || id, media.signature || mediaSignature(media.file));
        }
        return p;
    }
    function deleteStoredProject(id) {
        return new Promise((resolve, reject) => {
            if (!db)
                return reject(new Error('Browser project storage is not available'));
            const tx = db.transaction([DB_STORE, DB_MEDIA_STORE], 'readwrite');
            const records = tx.objectStore(DB_STORE);
            const req = records.getAll();
            req.onsuccess = () => {
                const all = req.result;
                const current = all.find(p => p.id === id);
                const key = current?.mediaId || id;
                records.delete(id);
                if (!all.some(p => p.id !== id && (p.mediaId || p.id) === key)) {
                    tx.objectStore(DB_MEDIA_STORE).delete(key);
                    storedMediaSignatures.delete(key);
                }
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error('Could not delete project'));
            tx.onabort = () => reject(tx.error || new Error('Could not delete project'));
        });
    }
    // Generate a small local poster, one source at a time, without touching the editor player.
    let thumbnailQueue = Promise.resolve();
    const thumbnailCache = new Map();
    function projectThumbnail(p, target) {
        const key = p.mediaId || p.id;
        thumbnailQueue = thumbnailQueue.then(async () => {
            if (!target.isConnected || $('projectsView').hidden)
                return;
            let poster = thumbnailCache.get(key);
            if (!poster) {
                const media = await mediaRequest('readonly', st => st.get(key));
                const file = media?.file || p.video;
                if (!(file instanceof Blob)) {
                    target.textContent = 'No video available';
                    return;
                }
                const url = URL.createObjectURL(file);
                const video = document.createElement('video');
                video.muted = true;
                video.preload = 'auto';
                video.playsInline = true;
                try {
                    poster = await new Promise((resolve, reject) => {
                        const timer = setTimeout(() => reject(new Error('Thumbnail timed out')), 8000);
                        const fail = () => {
                            clearTimeout(timer);
                            reject(new Error('Preview unavailable'));
                        };
                        const capture = () => {
                            if (video.seeking || video.readyState < 2 || !video.videoWidth)
                                return;
                            try {
                                const canvas = document.createElement('canvas');
                                const scale = Math.min(320 / video.videoWidth, 320 / video.videoHeight, 1);
                                canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
                                canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
                                canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
                                const data = canvas.toDataURL('image/jpeg', .78);
                                clearTimeout(timer);
                                resolve(data);
                            }
                            catch (e) {
                                clearTimeout(timer);
                                reject(e);
                            }
                        };
                        video.onerror = fail;
                        video.onloadedmetadata = () => {
                            try {
                                video.currentTime = Number.isFinite(video.duration) ? Math.min(1, video.duration * .15) : 0;
                            }
                            catch (_) { /* first frame fallback */ }
                        };
                        video.onseeked = capture;
                        video.onloadeddata = capture;
                        video.src = url;
                    });
                    if (thumbnailCache.size >= 80)
                        thumbnailCache.delete(thumbnailCache.keys().next().value);
                    thumbnailCache.set(key, poster);
                }
                finally {
                    video.onerror = video.onloadedmetadata = video.onseeked = video.onloadeddata = null;
                    video.removeAttribute('src');
                    video.load();
                    URL.revokeObjectURL(url);
                }
            }
            if (!target.isConnected || $('projectsView').hidden)
                return;
            const img = document.createElement('img');
            img.alt = 'Video preview';
            img.src = poster;
            target.replaceChildren(img);
        }).catch(() => {
            if (target.isConnected)
                target.textContent = 'Preview unavailable';
        });
    }
    async function renderProjects() {
        const cards = $('projectCards');
        cards.replaceChildren();
        let projects = [];
        try {
            projects = await listProjects();
        }
        catch (e) {
            cards.textContent = 'Browser project storage is unavailable. You can still edit and download during this session.';
            return;
        }
        projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        if (!projects.length) {
            cards.textContent = 'No saved projects yet. Import a video in the editor to create your first project.';
            return;
        }
        projects.forEach(p => {
            const card = document.createElement('article');
            card.className = 'project-card';
            const symbol = document.createElement('div');
            symbol.className = 'project-thumbnail';
            symbol.textContent = 'Loading preview…';
            const title = document.createElement('strong');
            title.textContent = p.name || 'Untitled project';
            const sub = document.createElement('p');
            sub.textContent = `${(p.words || []).length} words · ${new Date(p.updatedAt || Date.now()).toLocaleString()}`;
            const actions = document.createElement('div');
            actions.className = 'project-actions';
            const open = document.createElement('button');
            open.className = 'primary';
            open.textContent = 'Open';
            open.addEventListener('click', () => loadProject(p.id));
            const del = document.createElement('button');
            del.className = 'text-btn danger-text';
            del.textContent = 'Delete';
            del.addEventListener('click', async () => {
                if (!confirm(`Delete "${p.name}" from this browser?`))
                    return;
                try {
                    await deleteStoredProject(p.id);
                    if (p.id === project.id) {
                        clearTimeout(savedTimer);
                        project.video = null;
                        project.words = [];
                        await newProject();
                    }
                    await renderProjects();
                }
                catch (e) {
                    toast(e.message, true);
                }
            });
            actions.append(open, del);
            card.append(symbol, title, sub, actions);
            cards.appendChild(card);
            projectThumbnail(p, symbol);
        });
    }
    async function loadProject(id) {
        if (renderJob || aiJob)
            return toast('Finish, pause or cancel the current operation first.', true);
        try {
            if (project.video || project.words.length)
                await saveProject();
            const p = await getProject(id);
            if (!p)
                throw new Error('Project not found');
            project = { ...freshProject(), ...p, style: { ...DEFAULT_STYLE, timingOffset: clamp(num(p.style?.timingOffset, 0), -5, 5) }, words: Array.isArray(p.words) ? p.words : [] };
            selectedIndex = -1;
            // Preserve the model and language used for an interrupted older transcript.
            // Otherwise the new Base default could offer to overwrite the old Tiny run.
            if (project.transcription?.model && [...$('aiModel').options].some(o => o.value === project.transcription.model))
                $('aiModel').value = project.transcription.model;
            if (project.transcription?.language && [...$('aiLanguage').options].some(o => o.value === project.transcription.language))
                $('aiLanguage').value = project.transcription.language;
            await attachVideo(project.video, false);
            restoreExportSettings(project.exportSettings);
            updateModelInfo();
            fillStyleInputs();
            renderWords();
            renderInspector();
            setEnabled();
            showAiResumeStatus();
            switchView('studio');
            toast('Project opened');
        }
        catch (e) {
            toast('Failed to open project: ' + e.message, true);
        }
    }
    async function newProject(goStudio = true) {
        if (renderJob || aiJob)
            return toast('Finish, pause or cancel the current operation first.', true);
        clearTimeout(savedTimer);
        if (project.video || project.words.length)
            await saveProject();
        if (videoUrl)
            URL.revokeObjectURL(videoUrl);
        video.pause();
        video.removeAttribute('src');
        video.load();
        videoUrl = null;
        externalAudio = null;
        project = freshProject();
        selectedIndex = -1;
        restoreExportSettings(null);
        canvas.hidden = true;
        $('emptyVideo').hidden = false;
        $('seek').value = 0;
        $('seek').max = 100;
        $('currentTime').textContent = '00:00';
        $('duration').textContent = '00:00';
        fillStyleInputs();
        renderWords();
        renderInspector();
        setEnabled();
        showAiResumeStatus();
        if (goStudio)
            switchView('studio');
        status('New project');
    }
    async function attachVideo(file, save = true) {
        if (videoUrl)
            URL.revokeObjectURL(videoUrl);
        video.pause();
        if (!file) {
            video.removeAttribute('src');
            video.load();
            videoUrl = null;
            canvas.hidden = true;
            $('emptyVideo').hidden = false;
            setEnabled();
            return;
        }
        videoUrl = URL.createObjectURL(file);
        video.src = videoUrl;
        project.video = file;
        const metadata = new Promise((resolve, reject) => {
            video.addEventListener('loadedmetadata', resolve, { once: true });
            video.addEventListener('error', () => reject(new Error('Your browser cannot read this video format. Try MP4 (H.264/AAC) or WebM.')), { once: true });
        });
        video.load();
        await metadata;
        if (!Number.isFinite(video.duration) || video.duration <= 0)
            throw new Error('The video duration could not be determined');
        if (!video.videoWidth || !video.videoHeight)
            throw new Error('The browser cannot decode this video image. Convert it to MP4 (H.264/AAC) and re-import it.');
        canvas.width = video.videoWidth || 720;
        canvas.height = video.videoHeight || 1280;
        if (canvas.width > 1920 || canvas.height > 1920) {
            const scale = Math.min(1920 / canvas.width, 1920 / canvas.height);
            canvas.width = Math.round(canvas.width * scale);
            canvas.height = Math.round(canvas.height * scale);
        }
        canvas.hidden = false;
        $('emptyVideo').hidden = true;
        $('seek').max = video.duration;
        $('duration').textContent = formatTime(video.duration);
        $('currentTime').textContent = '00:00';
        sourceInfoCache = null;
        setEnabled();
        draw();
        if (save)
            markDirty();
    }
    let compatibilityBusy = false;
    async function importVideo(file, replace = false) {
        if (compatibilityBusy)
            return;
        if (!file)
            return;
        if (!file.type.startsWith('video/') && !/\.(mov|mp4|webm|m4v|ogv)$/i.test(file.name))
            return toast('Choose a video file (MP4, MOV, WebM).', true);
        if (renderJob || aiJob)
            return toast('Finish or pause the current operation first.', true);
        compatibilityBusy = true;
        const originalName = file.name;
        try {
            const { prepareWithDialog } = await import(new URL('./video-compatibility.mjs', window.SCC_CONFIG.workerUrl).href);
            const prepared = await prepareWithDialog(file, status);
            const converted = prepared !== file;
            file = prepared;
            if (!replace)
                await newProject(false);
            project.name = originalName.replace(/\.[^/.]+$/, '').slice(0, 110);
            project.fileName = file.name;
            project.words = replace ? project.words : [];
            if (!replace)
                project.transcription = null;
            project.mediaId = freshProject().id;
            project.video = file;
            externalAudio = null;
            await attachVideo(file);
            renderWords();
            renderInspector();
            switchView('studio');
            status(converted ? 'Compatible H.264 copy ready' : 'Video ready');
            toast(converted ? 'Compatible H.264 copy imported locally.' : 'Video imported locally. Your file has not been uploaded.');
        }
        catch (e) {
            status(e.name === 'AbortError' ? 'Import cancelled' : 'Import failed: ' + e.message);
            if (e.name !== 'AbortError')
                toast(e.message, true);
        }
        finally {
            compatibilityBusy = false;
            setEnabled();
        }
    }
    function switchView(view) {
        const allowed = ['studio', 'projects', 'style', 'export'];
        if (!allowed.includes(view))
            return;
        allowed.forEach(v => $(v + 'View').hidden = v !== view);
        $('previewRail').hidden = view === 'projects';
        $('workspaceLayout').classList.toggle('no-preview', view === 'projects');
        document.querySelectorAll('.nav-btn').forEach(el => el.classList.toggle('active', el.dataset.view === view));
        $('pageTitle').textContent = ({ studio: 'Video editor', projects: 'My projects', style: 'Style studio', export: 'Export center' })[view];
        if (view === 'projects')
            renderProjects();
        if (view !== 'projects')
            draw(true);
        if (view === 'export')
            void refreshExportInfo();
    }
    function setEnabled() {
        const enabled = canEdit();
        ['playPause', 'seek', 'aiTranscribe', 'loadAudio', 'autoEmphasis', 'buildFromText', 'addWord', 'analyzeScene', 'renderVideo'].forEach(id => {
            $(id).disabled = !enabled;
        });
        $('analyzeScene').disabled = !enabled || !!renderJob;
        $('aiTranscribe').disabled = !enabled || !!aiJob || !!renderJob;
        $('loadAudio').disabled = !enabled || !!aiJob;
        $('renderVideo').disabled = !enabled || !!aiJob || !!renderJob;
        const restore = $('restoreTranscript');
        if (restore)
            restore.disabled = !project.previousTranscript || !!aiJob || !!renderJob;
        $('playPause').textContent = video.paused ? '▶' : 'Ⅱ';
        ['downloadSrt', 'downloadVtt'].forEach(id => $(id).disabled = !project.words.length);
    }
    function normalizeWords(input) {
        return input.map(w => ({ text: String(w.text || '').trim(), start: num(w.start, 0), end: num(w.end, 0), highlighted: !!w.highlighted, effect: w.effect || 'none', timingQuality: w.timingQuality === 'estimated' ? 'estimated' : w.timingQuality === 'model' ? 'model' : 'legacy' }))
            .filter(w => w.text && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
            .sort((a, b) => a.start - b.start);
    }
    function renderWords() {
        // A transcription section, project load, draft import, or word edit may replace
        // project.words without going through markDirty(). Never use stale caption groups.
        // Without this invalidation the transcript displays correctly, but the canvas
        // continues rendering an EMPTY caption cache from before transcription.
        cachedGroups = null;
        const container = $('wordGrid');
        container.replaceChildren();
        $('wordsCount').textContent = `${project.words.length} words`;
        $('transcriptEmpty').hidden = !!project.words.length;
        const count = project.words.length;
        const pages = Math.max(1, Math.ceil(count / WORDS_PER_PAGE));
        wordPage = clamp(wordPage, 0, pages - 1);
        const offset = wordPage * WORDS_PER_PAGE;
        project.words.slice(offset, offset + WORDS_PER_PAGE).forEach((w, localIndex) => {
            const i = offset + localIndex;
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'word-chip';
            el.classList.toggle('impact', !!w.highlighted);
            el.classList.toggle('selected', i === selectedIndex);
            el.textContent = w.text;
            el.title = `Time: ${w.start.toFixed(2)}–${w.end.toFixed(2)} sec. Click to edit.`;
            el.addEventListener('click', () => {
                selectedIndex = i;
                renderWords();
                renderInspector();
                // Preview always seeks to the clicked word, including during playback.
                if (canEdit()) {
                    video.currentTime = clamp(w.start + num(project.style.timingOffset, 0) + 0.05, 0, Math.max(0, video.duration - .05));
                    draw(true);
                }
            });
            container.appendChild(el);
        });
        $('wordPager').hidden = pages <= 1;
        $('wordPageNumber').textContent = `Page ${wordPage + 1} / ${pages}`;
        $('wordPrev').disabled = wordPage === 0;
        $('wordNext').disabled = wordPage >= pages - 1;
        setEnabled();
        timingStatus();
        draw();
    }
    function renderInspector() {
        const w = project.words[selectedIndex];
        ['wordText', 'wordStart', 'wordEnd', 'wordHighlighted', 'wordEffect', 'deleteWord'].forEach(id => $(id).disabled = !w);
        $('wordText').value = w?.text || '';
        $('wordStart').value = w ? w.start.toFixed(2) : '';
        $('wordEnd').value = w ? w.end.toFixed(2) : '';
        $('wordHighlighted').checked = !!w?.highlighted;
        $('wordEffect').value = w?.effect || 'none';
        ['setWordStart', 'setWordEnd', 'selectedEarlier', 'selectedLater'].forEach(id => $(id).disabled = !w);
        $('selectedTimingQuality').textContent = w ? (w.timingQuality === 'estimated' ? 'Timing estimated — manually verify' : w.timingQuality === 'model' ? 'AI timestamp — verify with audio' : 'Older project: word timing not verified') : 'Choose a word to edit timing';
    }
    function drawStyleSample() {
        const st = project.style;
        const sample = $('captionStyleSample');
        if (!sample)
            return;
        sample.style.setProperty('--sample-font', `"${st.fontFamily || 'Inter'}",Arial,sans-serif`);
        sample.style.setProperty('--sample-accent', st.impactColor);
        sample.style.setProperty('--sample-color', st.baseColor);
        sample.style.setProperty('--sample-stroke', st.strokeColor);
        sample.style.setProperty('--sample-opacity', num(st.backdropOpacity, .61));
        sample.classList.toggle('no-backdrop', !st.backdrop);
        sample.classList.toggle('box-backdrop', st.backdropStyle === 'box');
        sample.classList.toggle('upper', st.captionCase === 'upper');
        sample.classList.toggle('phrase-mode', st.captionMode === 'phrase');
    }
    function timingStatus() {
        const node = $('timingQualityStatus');
        if (!node)
            return;
        const issues = Engine.inspect(project.words);
        if (!issues.total) {
            node.textContent = 'Transcribe a video to review timing.';
            return;
        }
        node.textContent = `${issues.total} words · ${issues.estimated} estimated · ${issues.overlaps} overlaps · ${issues.short} short`;
        $('timingOffsetValue').textContent = `${num(project.style.timingOffset, 0) >= 0 ? '+' : ''}${num(project.style.timingOffset, 0).toFixed(2)}s`;
    }
    function shiftWords(seconds) {
        if (!project.words.length)
            return toast('No captions available to shift.', true);
        const offset = clamp(num(project.style.timingOffset, 0) + seconds, -5, 5);
        project.style.timingOffset = Math.round(offset * 1000) / 1000;
        timingStatus();
        markDirty();
        toast(`Global caption offset: ${offset >= 0 ? '+' : ''}${offset.toFixed(2)}s. Original word times are preserved.`);
    }
    function alignWordToPlayhead(which) {
        const w = project.words[selectedIndex];
        if (!w)
            return toast('Choose a word first.', true);
        const t = num(video.currentTime, 0) - num(project.style.timingOffset, 0);
        if (which === 'start') {
            if (t >= w.end - .03)
                return toast('Playhead must be before the word end. Seek and try again.', true);
            w.start = t;
        }
        else {
            if (t <= w.start + .03)
                return toast('Playhead must be after the word start. Seek and try again.', true);
            w.end = t;
        }
        project.words = normalizeWords(project.words);
        selectedIndex = project.words.findIndex(x => x === w);
        // normalizeWords creates new objects; select by approximately identical timing.
        if (selectedIndex < 0)
            selectedIndex = project.words.findIndex(x => x.text === w.text && Math.abs(x.start - w.start) < .0001);
        renderWords();
        renderInspector();
        markDirty();
    }
    function fixTimingOverlaps() {
        if (!project.words.length)
            return;
        const original = JSON.stringify(project.words.map(w => [w.start, w.end]));
        project.words = normalizeWords(Engine.repair(project.words));
        renderWords();
        renderInspector();
        markDirty();
        toast(original === JSON.stringify(project.words.map(w => [w.start, w.end])) ? 'No timing overlaps detected.' : 'Overlapping cues shortened. Review timing against the audio.');
    }
    function shiftSelectedWord(delta) {
        const w = project.words[selectedIndex];
        if (!w)
            return;
        const actual = clamp(delta, -w.start, Math.max(0, (video.duration || Infinity) - w.end));
        w.start += actual;
        w.end += actual;
        project.words = normalizeWords(project.words);
        selectedIndex = project.words.findIndex(x => x.text === w.text && Math.abs(x.start - w.start) < .001);
        renderWords();
        renderInspector();
        markDirty();
    }
    function changeWord(field, value) {
        const w = project.words[selectedIndex];
        if (!w)
            return;
        if (field === 'text')
            value = String(value).trim().slice(0, 120);
        if (field === 'start')
            value = clamp(num(value, w.start), 0, Math.max(0, w.end - .01));
        if (field === 'end')
            value = clamp(num(value, w.end), w.start + .01, Math.max(w.start + .01, video.duration || 99999));
        w[field] = value;
        markDirty();
        renderWords();
    }
    function groupWords(words) {
        return Engine.groupWords(words, project.style.captionMode || 'karaoke');
    }
    function currentGroup(time) {
        const groups = cachedGroups || (cachedGroups = groupWords(project.words));
        return Engine.groupAt(groups, time, num(project.style.timingOffset, 0));
    }
    // The SAME drawing routine is used by preview and video export.
    // Fit to the short side of source pixels: this avoids enormous text on 16:9 clips.
    function draw(force = false, target = ctx, w = canvas.width, h = canvas.height, time = video.currentTime || 0, frameSource = video) {
        if (!target || !w || !h)
            return;
        const now = performance.now();
        if (target === ctx && !force && !forceRender && now - lastDraw < 24)
            return;
        if (target === ctx)
            lastDraw = now;
        target.imageSmoothingEnabled = true;
        target.imageSmoothingQuality = 'high';
        target.fillStyle = '#080b12';
        target.fillRect(0, 0, w, h);
        // Export uses decoded, timestamped source frames; preview uses the HTML video element.
        if (frameSource && typeof frameSource.draw === 'function') {
            frameSource.draw(target, 0, 0, w, h);
        }
        else if (frameSource === video && canEdit() && video.readyState >= 2) {
            try {
                target.drawImage(video, 0, 0, w, h);
            }
            catch (e) { /* not ready */ }
        }
        else if (frameSource && frameSource !== video) {
            target.drawImage(frameSource, 0, 0, w, h);
        }
        if (target === ctx && !captionPreviewEnabled) {
            if (canEdit())
                paintWatermark(target, w, h);
            return;
        }
        const group = currentGroup(time);
        if (!group.length) {
            if (target !== ctx || canEdit())
                paintWatermark(target, w, h);
            return;
        }
        const st = project.style;
        const mode = st.captionMode || 'karaoke';
        const shortSide = Math.min(w, h);
        const scale = shortSide / 720;
        const maxWidth = w * .86;
        const fontFamily = st.fontFamily || 'Inter';
        let size = clamp(num(st.fontSize, 54) * scale, 14, Math.min(150, shortSide * .18));
        let lines = [];
        for (let passes = 0; passes < 12; passes++) {
            target.font = `800 ${Math.round(size)}px "${fontFamily}", Arial, sans-serif`;
            const space = target.measureText(' ').width;
            lines = [[]];
            let lineWidth = 0;
            for (const word of group) {
                const label = st.captionCase === 'upper' ? word.text.toLocaleUpperCase() : word.text;
                const width = target.measureText(label).width;
                if (lines[lines.length - 1].length && lineWidth + space + width > maxWidth) {
                    lines.push([]);
                    lineWidth = 0;
                }
                lines[lines.length - 1].push({ word, label, width });
                lineWidth += width + (lineWidth > 0 ? space : 0);
            }
            if (lines.length <= 2 && lines.every(line => line.reduce((v, item) => v + item.width, 0) + Math.max(0, line.length - 1) * space <= maxWidth))
                break;
            size *= .90;
        }
        const lineH = size * 1.34;
        const topSafe = h * .10;
        const bottomSafe = h * .09;
        const verticalCenter = clamp(h * num(st.position, .77), topSafe + lines.length * lineH * .5, h - bottomSafe - lines.length * lineH * .5);
        const top = verticalCenter - lines.length * lineH * .5;
        target.font = `800 ${Math.round(size)}px "${fontFamily}", Arial, sans-serif`;
        const space = target.measureText(' ').width;
        const blockW = Math.max(...lines.map(line => line.reduce((v, item) => v + item.width, 0) + Math.max(0, line.length - 1) * space));
        const boxPadX = size * .48, boxPadY = size * .20;
        if (st.backdrop) {
            const alpha = clamp(num(st.backdropOpacity, .61), .05, .90);
            const radius = st.backdropStyle === 'box' ? size * .18 : size * .68;
            const bx = (w - blockW) / 2 - boxPadX, by = top + size * .05 - boxPadY;
            target.fillStyle = `rgba(6,10,17,${alpha})`;
            roundedRect(target, bx, by, blockW + boxPadX * 2, lines.length * lineH + boxPadY * 1.65, radius);
            target.fill();
        }
        lines.forEach((line, row) => {
            const lineWidth = line.reduce((v, item) => v + item.width, 0) + Math.max(0, line.length - 1) * space;
            let x = (w - lineWidth) / 2;
            const baseline = top + (row + .81) * lineH;
            line.forEach((item, i) => {
                const word = item.word;
                const started = time >= word.start - .03;
                const active = time >= word.start - .045 && time < word.end + .05;
                const isEmphasis = !!word.highlighted;
                const progress = clamp((time - word.start) / Math.max(.10, word.end - word.start), 0, 1);
                const effect = isEmphasis ? (word.effect === 'none' ? st.globalEffect : word.effect) : 'none';
                const scalePop = active && effect === 'pop' ? 1 + .095 * Math.sin(Math.PI * progress) : 1;
                const bounceY = active && effect === 'bounce' ? -size * .065 * Math.sin(Math.PI * progress) : 0;
                let color = st.baseColor;
                if (mode === 'karaoke')
                    color = active ? st.impactColor : (started ? st.baseColor : st.baseColor);
                else if (isEmphasis && active)
                    color = st.impactColor;
                else if (isEmphasis && mode === 'phrase')
                    color = st.impactColor;
                target.save();
                const cx = x + item.width / 2;
                target.translate(cx, baseline + bounceY);
                target.scale(scalePop, scalePop);
                target.translate(-cx, -baseline);
                target.font = `800 ${Math.round(size)}px "${fontFamily}", Arial, sans-serif`;
                target.textAlign = 'left';
                target.textBaseline = 'alphabetic';
                target.lineJoin = 'round';
                target.lineWidth = clamp(num(st.outlineWidth, 3) * scale, 0, shortSide * .03);
                target.strokeStyle = st.strokeColor;
                target.fillStyle = color;
                target.shadowColor = 'rgba(0,0,0,.42)';
                target.shadowBlur = size * .11;
                target.shadowOffsetY = size * .045;
                if (active && effect === 'glow') {
                    target.shadowColor = st.impactColor;
                    target.shadowBlur = size * .35;
                    target.shadowOffsetY = 0;
                }
                if (target.lineWidth > 0)
                    target.strokeText(item.label, x, baseline);
                target.fillText(item.label, x, baseline);
                if (active && effect === 'underline')
                    target.fillRect(x, baseline + size * .08, Math.max(3, item.width), Math.max(2, size * .052));
                target.restore();
                x += item.width + (i < line.length - 1 ? space : 0);
            });
        });
        if (target !== ctx || canEdit())
            paintWatermark(target, w, h);
    }
    function roundedRect(context, x, y, w, h, r) {
        r = Math.min(Math.max(0, r), h / 2, w / 2);
        context.beginPath();
        context.moveTo(x + r, y);
        context.arcTo(x + w, y, x + w, y + h, r);
        context.arcTo(x + w, y + h, x, y + h, r);
        context.arcTo(x, y + h, x, y, r);
        context.arcTo(x, y, x + w, y, r);
        context.closePath();
    }
    function loop() {
        if (!video.paused || forceRender)
            draw();
        requestAnimationFrame(loop);
    }
    function syncPlaybackUI() {
        $('currentTime').textContent = formatTime(video.currentTime);
        $('seek').value = video.currentTime || 0;
        $('playPause').textContent = video.paused ? '▶' : 'Ⅱ';
        if (video.paused)
            draw(true);
    }
    function fillStyleInputs() {
        project.style = { ...DEFAULT_STYLE, timingOffset: clamp(num(project.style?.timingOffset, 0), -5, 5) };
        cachedGroups = null;
    }
    function applyPalette() {
        fillStyleInputs();
        markDirty();
        switchView('studio');
        draw(true);
        toast('High contrast applied.');
    }
    // Free offers its fixed, fully functional High Contrast caption style.
    // Dynamic scene matching is implemented only in the separate Pro workspace.
    function analyzeScene() {
        if (!canEdit() || renderJob)
            return;
        const holder = $('paletteSuggestions');
        holder.replaceChildren();
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'palette-button scene-style-card';
        btn.title = 'High Contrast';
        btn.setAttribute('aria-label', 'Apply High Contrast');
        btn.setAttribute('aria-pressed', 'false');
        const preview = document.createElement('span');
        preview.className = 'scene-style-preview';
        preview.style.fontFamily = project.style.fontFamily || 'Montserrat';
        const text = document.createElement('span');
        text.textContent = 'Make every';
        text.style.color = DEFAULT_STYLE.baseColor;
        const impact = document.createElement('strong');
        impact.textContent = 'word matter.';
        impact.style.color = DEFAULT_STYLE.impactColor;
        preview.append(text, impact);
        const name = document.createElement('span');
        name.className = 'palette-name';
        name.textContent = 'High Contrast · FREE';
        btn.append(preview, name);
        btn.addEventListener('click', () => {
            if (!canEdit() || renderJob)
                return;
            btn.setAttribute('aria-pressed', 'true');
            applyPalette();
        });
        holder.appendChild(btn);
        toast('High Contrast is available.');
    }
    function addTimedDraft(text) {
        if (!canEdit())
            return;
        const list = String(text).trim().split(/\s+/u).filter(Boolean).slice(0, 20000);
        if (!list.length)
            return toast('Paste a transcript first.', true);
        const duration = video.duration;
        const step = Math.min(1.2, duration / list.length);
        const padding = Math.max(0, (duration - step * list.length) / 2);
        project.words = normalizeWords(list.map((word, i) => ({ text: word, start: padding + i * step, end: Math.min(duration, padding + (i + 1) * step - .005), highlighted: false, effect: 'none', timingQuality: 'estimated' })));
        selectedIndex = -1;
        renderWords();
        renderInspector();
        markDirty();
        toast('Timed draft created. Adjust word timing manually; these timestamps are estimates.');
    }
    function suggestEmphasis() {
        const signal = /^(never|always|stop|imagine|secret|important|remember|free|why|how|now|today|love|fear|money|change|don't|must|nigdy|zawsze|teraz|ważne|strach|miłość|zmiana|prawda|nie|musisz|możesz|uwaga|sekret|odkryj)$/iu;
        let count = 0;
        project.words.forEach((w, i) => {
            const clean = w.text.replace(/[^\p{L}\p{N}'-]/gu, '');
            const suggestion = signal.test(clean) || /\d/u.test(clean) || (w.text.length >= 6 && /[!?]$/.test(w.text));
            if (suggestion && count < Math.max(3, Math.ceil(project.words.length * .16))) {
                w.highlighted = true;
                w.effect = w.effect || 'pop';
                count++;
            }
        });
        renderWords();
        markDirty();
        toast(`${count} suggested impact words. Review and adjust manually.`);
    }
    function srtStamp(sec, comma = true) {
        const ms = Math.round(Math.max(0, sec) * 1000);
        return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms % 3600000 / 60000)).padStart(2, '0')}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, '0')}${comma ? ',' : '.'}${String(ms % 1000).padStart(3, '0')}`;
    }
    function subtitles(format) {
        if (!project.words.length)
            return toast('There are no caption words to export.', true);
        const groups = groupWords(project.words);
        const output = groups.map((g, i) => {
            const offset = num(project.style.timingOffset, 0);
            const st = srtStamp(g[0].start + offset, format === 'srt'), en = srtStamp(g[g.length - 1].end + offset, format === 'srt');
            return `${format === 'srt' ? String(i + 1) + '\n' : ''}${st} --> ${en}\n${g.map(w => w.text).join(' ')}`;
        }).join('\n\n');
        downloadText(`${format === 'vtt' ? 'WEBVTT\n\n' : ''}${output}\n`, `${escapeFile(project.name)}.${format}`, format === 'vtt' ? 'text/vtt;charset=utf-8' : 'application/x-subrip;charset=utf-8');
        toast(`${format.toUpperCase()} file downloaded.`);
    }
    function outputDimensions(maxDimension) {
        let w = video.videoWidth, h = video.videoHeight;
        const max = maxDimension === '720' ? 720 : 1080;
        const mul = Math.min(1, max / Math.max(1, Math.min(w, h)));
        w = Math.max(2, Math.floor(w * mul / 2) * 2);
        h = Math.max(2, Math.floor(h * mul / 2) * 2);
        return { w, h };
    }
    // Explicit target bitrates (bits/s), scaled for output pixels and frame rate.
    // These are engineering presets, not a guarantee of lossless quality.
    function targetBitrate(quality, dimensions, frameRate, source, customMbps) {
        const pixels = dimensions.w * dimensions.h;
        const fps = Number.isFinite(frameRate) && frameRate > 0 ? frameRate : 30;
        const scale = (pixels / (1920 * 1080)) * Math.sqrt(Math.max(1, fps / 30));
        const sourceRate = Number(source?.bitrate) || 0;
        const ratio = source?.w && source?.h ? Math.min(1, pixels / (source.w * source.h)) : 1;
        const scaledSource = sourceRate * ratio;
        const high = quality === 'high';
        return Math.round(Math.max(1e6, (high ? 14e6 : 8e6) * scale, scaledSource * (high ? .85 : .5)));
    }
    async function readSourceInfo(MB, file, track) {
        if (sourceInfoCache?.file === file)
            return sourceInfoCache.info;
        const info = { w: video.videoWidth, h: video.videoHeight, fps: null, bitrate: null, estimated: false, hdr: false };
        try {
            const stats = await track.computePacketStats(video.duration <= 120 ? Infinity : 600);
            if (Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > 0)
                info.fps = stats.averagePacketRate;
            if (Number.isFinite(stats.averageBitrate) && stats.averageBitrate > 0)
                info.bitrate = stats.averageBitrate;
            info.estimated = video.duration > 120;
        }
        catch (e) { /* Optional metadata; use explicit quality presets instead. */ }
        if (!info.bitrate) {
            info.bitrate = file.size * 8 / Math.max(1, video.duration);
            info.estimated = true;
            info.totalRate = true;
        }
        try {
            if (typeof track.hasHighDynamicRange === 'function')
                info.hdr = await track.hasHighDynamicRange();
            else if (typeof track.getColorSpace === 'function') {
                const color = await track.getColorSpace();
                info.hdr = ['pq', 'hlg', 'smpte2084', 'arib-std-b67'].includes(color?.transfer);
            }
        }
        catch (e) { }
        if (project.video === file)
            sourceInfoCache = { file, info };
        return info;
    }
    function showExportInfo(info) {
        const panel = $('sourceVideoInfo');
        const quality = $('exportQuality').value;
        $('customBitrateWrap').hidden = quality !== 'custom';
        if (!canEdit()) {
            panel.textContent = 'Import a video to inspect source settings.';
            $('exportTargetInfo').textContent = '';
            return;
        }
        panel.textContent = `Source: ${video.videoWidth} × ${video.videoHeight} · ${info?.fps ? info.fps.toFixed(2) + ' fps' + (info.estimated ? ' (sampled)' : ' average') : 'FPS not measured'} · ${info?.bitrate ? (info.bitrate / 1e6).toFixed(1) + ' Mbps' + (info.totalRate ? ' (whole-file estimate)' : info.estimated ? ' (sampled)' : ' video average') : 'bitrate not measured'}`;
        const dimensions = outputDimensions($('exportResolution').value);
        const rate = $('exportFps').value;
        if (!info && quality !== 'custom') {
            $('exportTargetInfo').textContent = 'Reading source information…';
            return;
        }
        const fps = rate === 'original' ? info?.fps : Number(rate);
        const bitrate = targetBitrate(quality, dimensions, fps, info, $('customBitrate').value);
        const estimatedMB = bitrate * video.duration / 8e6;
        $('exportTargetInfo').textContent = `Target: ${dimensions.w} × ${dimensions.h} · ${rate === 'original' ? 'original timestamps' : rate + ' fps'} · ${(bitrate / 1e6).toFixed(1)} Mbps · ~${Math.round(estimatedMB)} MB video (estimate, excludes audio).` + (info?.hdr ? ' HDR source detected: SDR canvas export cannot preserve HDR.' : '') + (dimensions.w !== video.videoWidth || dimensions.h !== video.videoHeight ? ' Output dimensions differ from source.' : '');
    }
    async function refreshExportInfo() {
        const file = project.video;
        if (!canEdit()) {
            showExportInfo(null);
            return;
        }
        if (sourceInfoCache?.file === file) {
            showExportInfo(sourceInfoCache.info);
            return;
        }
        showExportInfo(null);
        try {
            const MB = await import(MEDIA_BUNNY_URL);
            const input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) });
            try {
                const track = await input.getPrimaryVideoTrack();
                if (!track)
                    throw new Error('No video track');
                const info = await readSourceInfo(MB, file, track);
                if (project.video === file)
                    showExportInfo(info);
            }
            finally {
                if (typeof input.dispose === 'function')
                    input.dispose();
            }
        }
        catch (e) {
            if (project.video === file) {
                showExportInfo({ w: video.videoWidth, h: video.videoHeight, bitrate: file.size * 8 / video.duration, estimated: true, totalRate: true });
            }
        }
    }
    // v0.6.1: offline frame-timestamped video export, preserving source audio.
    // Unlike captureStream() + MediaRecorder, encoding is not tied to realtime
    // playback and a slow computer does not silently drop frames to keep up.
    function exportElapsed(ms) {
        const seconds = Math.max(0, Math.round(ms / 1000));
        const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60);
        return (hours ? `${hours}h ` : '') + (minutes ? `${minutes}m ` : '') + `${seconds % 60}s`;
    }
    function exportFileSize(bytes) {
        if (!Number.isFinite(bytes) || bytes < 0)
            return 'Not available';
        if (bytes >= 1024 ** 3)
            return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
        if (bytes >= 1024 ** 2)
            return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
        return `${(bytes / 1024).toFixed(1)} KiB`;
    }
    // Unlock a local notification sound during the explicit Render click.
    // Its audio graph is independent of the exported video's audio track.
    function prepareExportPing() {
        let context = null;
        try {
            const AudioConstructor = window.AudioContext || window.webkitAudioContext;
            if (!AudioConstructor)
                return null;
            context = new AudioConstructor();
            if (context.state === 'suspended')
                void context.resume().catch(() => { });
            return context;
        }
        catch (e) {
            closeExportPing(context);
            return null;
        }
    }
    function closeExportPing(context) {
        if (!context)
            return;
        try {
            if (context.state !== 'closed')
                void context.close().catch(() => { });
        }
        catch (e) { }
    }
    function playExportPing(context) {
        if (!context)
            return;
        const sound = () => {
            if (context.state !== 'running') {
                closeExportPing(context);
                return;
            }
            try {
                const oscillator = context.createOscillator();
                const gain = context.createGain();
                const start = context.currentTime + 0.015;
                oscillator.type = 'sine';
                oscillator.frequency.setValueAtTime(880, start);
                gain.gain.setValueAtTime(0.0001, start);
                gain.gain.exponentialRampToValueAtTime(0.13, start + 0.025);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
                oscillator.connect(gain);
                gain.connect(context.destination);
                oscillator.onended = () => closeExportPing(context);
                oscillator.start(start);
                oscillator.stop(start + 0.34);
            }
            catch (e) {
                closeExportPing(context);
            }
        };
        if (context.state === 'running') {
            sound();
            return;
        }
        // Audio output is optional; browser/device sound restrictions must not
        // affect successful video exports or prevent the completion dialog.
        try {
            if (context.state === 'closed')
                return;
            const timeout = setTimeout(() => closeExportPing(context), 1500);
            void context.resume().then(() => {
                clearTimeout(timeout);
                sound();
            }, () => {
                clearTimeout(timeout);
                closeExportPing(context);
            });
        }
        catch (e) {
            closeExportPing(context);
        }
    }
    function showExportComplete(result) {
        $('exportCompleteTitle').textContent = result.saved ? 'Export completed!' : 'Your video is ready!';
        $('exportCompleteMessage').textContent = result.saved ? 'Your captioned video has been saved successfully.' : 'Your captioned video has been rendered and passed to your browser for download.';
        $('exportCompleteFilename').textContent = result.filename;
        $('exportCompleteTime').textContent = exportElapsed(result.elapsed);
        $('exportCompleteSize').textContent = exportFileSize(result.bytes);
        $('exportCompleteResolution').textContent = `${result.dimensions.w} × ${result.dimensions.h}`;
        $('exportCompleteFps').textContent = result.frameRate === undefined ? 'Original timing' : `${result.frameRate} fps`;
        $('exportCompleteQuality').textContent = result.qualityLabel;
        $('exportCompleteLocation').textContent = result.saved ? 'The file you selected in the save dialog. Your browser does not expose the full folder path.' : 'Check your browser downloads (Ctrl+J) or chosen download folder. Completion of the download and its folder are controlled by your browser.';
        const dialog = $('exportCompleteDialog');
        if (typeof dialog.showModal === 'function' && !dialog.open)
            dialog.showModal();
    }
    async function renderVideo() {
        if (!canEdit())
            return toast('Import a video before exporting.', true);
        if (renderJob)
            return toast('Rendering is already in progress.', true);
        if (!project.words.length)
            return toast('Add captions first.', true);
        if (aiJob)
            return toast('Finish or pause AI transcription before rendering.', true);
        if (!('VideoEncoder' in window) || !('VideoDecoder' in window)) {
            return toast('Smooth video export requires WebCodecs. Try the latest desktop Chrome or Edge, or export SRT.', true);
        }
        let writer = null, saveHandle = null, conversion = null, output = null, cancelled = false, finished = false, completion = null;
        const filename = `${escapeFile(project.name)}_captions.mp4`;
        const pingContext = prepareExportPing();
        // Ask for a disk destination before any other await: file pickers require
        // transient user activation from the Render button click.
        if (typeof window.showSaveFilePicker === 'function') {
            try {
                const handle = await window.showSaveFilePicker({
                    suggestedName: filename,
                    types: [{ description: 'Captioned MP4 video', accept: { 'video/mp4': ['.mp4'] } }]
                });
                writer = await handle.createWritable();
                saveHandle = handle;
            }
            catch (err) {
                if (err.name === 'AbortError') {
                    closeExportPing(pingContext);
                    return;
                }
                toast('Direct-to-disk export unavailable; video will be assembled in browser memory.', true);
            }
        }
        else if (video.duration > 600 && !confirm('This browser cannot stream output to disk. Longer videos may use significant RAM. Continue?')) {
            closeExportPing(pingContext);
            return;
        }
        const renderStarted = performance.now();
        video.pause();
        renderJob = { cancel: () => {
                cancelled = true;
                if (conversion)
                    void conversion.cancel().catch(() => { });
            } };
        $('renderProgress').hidden = false;
        $('cancelRender').hidden = false;
        $('renderVideo').disabled = true;
        $('progressFill').style.width = '0%';
        $('progressLabel').textContent = 'Preparing video…';
        try {
            try {
                await document.fonts?.load(`800 54px "${project.style.fontFamily || 'Inter'}"`);
            }
            catch (e) { }
            await ensureWatermark();
            if (cancelled)
                throw new Error('Export cancelled');
            const MB = await import(MEDIA_BUNNY_URL);
            const codec = await MB.getFirstEncodableVideoCodec(['avc']);
            if (codec !== 'avc')
                throw new Error('H.264 MP4 encoder unavailable. Use current Chrome or Edge.');
            if (cancelled)
                throw new Error('Export cancelled');
            const input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(project.video) });
            const sourceVideoTrack = await input.getPrimaryVideoTrack();
            if (!sourceVideoTrack)
                throw new Error('No video track found in the source file.');
            const sourceAudioTrack = await input.getPrimaryAudioTrack();
            const dimensions = outputDimensions($('exportResolution').value);
            const frameRateChoice = $('exportFps').value;
            const frameRate = frameRateChoice === 'original' ? undefined : Math.max(1, Number(frameRateChoice) || 30);
            const quality = $('exportQuality').value;
            const qualityLabel = $('exportQuality').selectedOptions[0]?.textContent || quality;
            const info = await readSourceInfo(MB, project.video, sourceVideoTrack);
            const bitrate = targetBitrate(quality, dimensions, frameRate || info.fps, info, $('customBitrate').value);
            showExportInfo(info);
            if (cancelled)
                throw new Error('Export cancelled');
            const composedCanvas = document.createElement('canvas');
            composedCanvas.width = dimensions.w;
            composedCanvas.height = dimensions.h;
            const composedCtx = composedCanvas.getContext('2d', { alpha: false });
            if (!composedCtx)
                throw new Error('2D canvas unavailable.');
            composedCtx.imageSmoothingEnabled = true;
            composedCtx.imageSmoothingQuality = 'high';
            output = new MB.Output({
                format: new MB.Mp4OutputFormat(),
                target: writer ? new MB.StreamTarget(writer, { chunked: true }) : new MB.BufferTarget()
            });
            conversion = await MB.Conversion.init({
                input, output, tracks: 'primary',
                video: {
                    codec: 'avc', bitrate, ...(frameRate === undefined ? {} : { frameRate }),
                    width: dimensions.w, height: dimensions.h, fit: 'fill',
                    processedWidth: dimensions.w, processedHeight: dimensions.h,
                    process: (sample) => {
                        if (cancelled)
                            throw new Error('Export cancelled');
                        draw(true, composedCtx, dimensions.w, dimensions.h, Math.max(0, sample.timestamp), sample);
                        return composedCanvas;
                    }
                }
            });
            if (!conversion.isValid) {
                throw new Error('The source media cannot be converted in this browser. Please try Chrome or Edge.');
            }
            // Never silently produce a video without sound when its source has audio.
            if (sourceAudioTrack && conversion.discardedTracks.some(item => item.track === sourceAudioTrack)) {
                throw new Error('The source audio could not be included. Try another source codec/browser.');
            }
            let lastProgressUpdate = 0;
            conversion.onProgress = (fraction) => {
                if (!renderJob)
                    return;
                const now = performance.now();
                if (now - lastProgressUpdate < 150 && fraction < 1)
                    return;
                lastProgressUpdate = now;
                const percentage = clamp(100 * fraction, 0, 100);
                $('progressFill').style.width = `${percentage.toFixed(1)}%`;
                $('progressLabel').textContent = `${Math.floor(percentage)}% · encoding`;
            };
            await conversion.execute(); // Conversion owns Output start/finalize.
            if (cancelled)
                throw new Error('Export cancelled');
            const elapsed = performance.now() - renderStarted;
            finished = true;
            if (writer) {
                writer = null; // StreamTarget has already closed the stream on finalize.
                let bytes = null;
                try {
                    bytes = (await saveHandle.getFile()).size;
                }
                catch (e) { /* Save succeeded; metadata may be unavailable. */ }
                completion = { saved: true, filename: saveHandle.name || filename, bytes, elapsed, dimensions, frameRate, qualityLabel };
            }
            else {
                const buffer = output.target.buffer;
                if (!buffer || !buffer.byteLength)
                    throw new Error('No MP4 data was generated.');
                downloadBlob(new Blob([buffer], { type: 'video/mp4' }), filename);
                completion = { saved: false, filename, bytes: buffer.byteLength, elapsed, dimensions, frameRate, qualityLabel };
            }
        }
        catch (err) {
            if (cancelled)
                toast('Video export cancelled.');
            else
                toast('Smooth export failed: ' + (err.message || String(err)), true);
        }
        finally {
            if (writer && !finished) {
                try {
                    await writer.abort();
                }
                catch (e) { }
            }
            renderJob = null;
            $('renderProgress').hidden = true;
            $('cancelRender').hidden = true;
            setEnabled();
            draw(true);
        }
        if (completion) {
            try {
                showExportComplete(completion);
            }
            finally {
                playExportPing(pingContext);
            }
        }
        else
            closeExportPing(pingContext);
    }
    function showAiResumeStatus() {
        const info = project.transcription;
        if (info && !info.done && info.next > 0) {
            $('aiNotice').textContent = `Paused transcription: ${info.next}/${info.total} sections saved. Reopen the original video or select the same separate audio if needed. Click Resume local AI to continue.`;
            $('aiTranscribe').textContent = '↻ Resume local AI';
        }
        else if (info?.done) {
            $('aiNotice').textContent = `Completed: ${info.total} sections. No duration cap; check the transcript and export when ready.`;
            $('aiTranscribe').textContent = '✦ Transcribe with local AI';
        }
        else {
            $('aiNotice').textContent = DEFAULT_AI_NOTICE;
            $('aiTranscribe').textContent = '✦ Transcribe with local AI';
        }
    }
    // Each ASR window covers 25 seconds of the source, plus 1.5 seconds of context
    // at either end (never more than 28 seconds per Whisper invocation). Only words
    // with midpoints in the central window are accepted, avoiding doubled words.
    function fileSignature(file, isSeparateAudio) {
        return `${isSeparateAudio ? 'audio' : 'video'}:${file.name}:${file.size}:${file.lastModified || 0}`;
    }
    let aiProgressTimer = null, aiStartedAt = 0, aiSectionAverage = 0, aiSectionStarted = 0;
    function progressTime(seconds) {
        const n = Math.max(0, Math.round(seconds));
        return `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, '0')}s`;
    }
    function stopSectionProgress() {
        if (aiProgressTimer !== null) {
            clearInterval(aiProgressTimer);
            aiProgressTimer = null;
        }
    }
    function paintAiProgress(percent, estimated = false) {
        const value = clamp(percent, 0, 100);
        $('aiProgressPercent').textContent = `${estimated ? '~' : ''}${value === 100 ? '100' : value.toFixed(1)}%`;
        $('aiProgressFill').style.width = `${value}%`;
        $('aiProgressClock').textContent = aiStartedAt ? `Elapsed ${progressTime((performance.now() - aiStartedAt) / 1000)}` : '';
    }
    function aiUi(percent, message) {
        stopSectionProgress();
        $('aiProgressWrap').hidden = false;
        $('aiProgressText').textContent = message;
        paintAiProgress(percent);
        status(message);
    }
    function startSectionProgress(index, total) {
        stopSectionProgress();
        aiSectionStarted = performance.now();
        const baseline = aiSectionAverage || 30000;
        const tick = () => {
            if (!aiJob || aiJob.stop) {
                stopSectionProgress();
                return;
            }
            const elapsed = performance.now() - aiSectionStarted;
            const fraction = Math.min(.88, .92 * (1 - Math.exp(-elapsed / baseline)));
            paintAiProgress((index + fraction) / total * 100, true);
            if (aiSectionAverage) {
                const remaining = Math.max(0, aiSectionAverage - elapsed) + (total - index - 1) * aiSectionAverage;
                if (remaining > 0)
                    $('aiProgressClock').textContent += ` · ~${progressTime(remaining / 1000)} remaining`;
            }
        };
        aiProgressTimer = setInterval(tick, 200);
        tick();
    }
    function finishSectionProgress() {
        stopSectionProgress();
        const duration = performance.now() - aiSectionStarted;
        aiSectionAverage = aiSectionAverage ? (.65 * aiSectionAverage + .35 * duration) : duration;
    }
    async function resampleBuffer(buffer, seconds) {
        const frames = Math.max(1, Math.ceil(seconds * AI_SAMPLE_RATE));
        const offline = new OfflineAudioContext(1, frames, AI_SAMPLE_RATE);
        const source = offline.createBufferSource();
        source.buffer = buffer;
        source.connect(offline.destination);
        source.start(0);
        const result = await offline.startRendering();
        return result.getChannelData(0).slice();
    }
    async function prepareAudioReader(file) {
        // WebCodecs/Mediabunny accesses MP4/WebM audio without loading the entire
        // source file as an ArrayBuffer or decoding all its audio into RAM.
        try {
            aiUi(0, 'Opening audio track (streaming browser decoder)…');
            const { Input, ALL_FORMATS, BlobSource, AudioSampleSink } = await import(MEDIA_BUNNY_URL);
            const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
            const track = await input.getPrimaryAudioTrack();
            if (!track)
                throw new Error('This file contains no detectable audio track.');
            if (!await track.canDecode())
                throw new Error('This browser cannot decode this audio track using WebCodecs.');
            const rate = await track.getSampleRate();
            if (!(rate > 0))
                throw new Error('Audio sample rate could not be read.');
            const sink = new AudioSampleSink(track);
            const fileDuration = await track.computeDuration();
            return {
                mode: 'stream', duration: fileDuration,
                async getChunk(start, end) {
                    const seconds = end - start, length = Math.max(1, Math.ceil(seconds * rate));
                    const buffer = new AudioBuffer({ numberOfChannels: 1, length, sampleRate: rate });
                    const data = buffer.getChannelData(0);
                    let samplesSeen = 0;
                    for await (const sample of sink.samples(start, end)) {
                        try {
                            const b = sample.toAudioBuffer();
                            const channels = b.numberOfChannels, sampleRate = b.sampleRate;
                            if (sampleRate !== rate)
                                throw new Error('Audio sample rate changed during decoding.');
                            const target = Math.round((sample.timestamp - start) * rate);
                            const from = Math.max(0, -target), to = Math.min(b.length, length - target);
                            if (to > from) {
                                const channelsData = Array.from({ length: channels }, (_, i) => b.getChannelData(i));
                                for (let i = from; i < to; i++) {
                                    let mix = 0;
                                    for (const channel of channelsData)
                                        mix += channel[i];
                                    data[target + i] = mix / channels;
                                }
                                samplesSeen += to - from;
                            }
                        }
                        finally {
                            if (typeof sample.close === 'function')
                                sample.close();
                        }
                    }
                    if (!samplesSeen)
                        throw new Error('No audio samples were decoded for this section.');
                    return resampleBuffer(buffer, seconds);
                },
                close() {
                    if (typeof input.dispose === 'function')
                        input.dispose();
                }
            };
        }
        catch (err) {
            console.warn('Streaming media decoder not available, trying Web Audio:', err);
            aiUi(0, 'Using fallback audio decoder (requires more memory)…');
            const AudioConstructor = window.AudioContext || window.webkitAudioContext;
            if (!AudioConstructor)
                throw new Error('Neither WebCodecs nor Web Audio is supported.');
            const ac = new AudioConstructor();
            let decoded;
            try {
                decoded = await ac.decodeAudioData(await file.arrayBuffer());
            }
            catch (e) {
                await ac.close();
                throw new Error('Cannot decode the audio in this MP4/MOV/WebM with this browser. Try current Chrome/Edge, or select an extracted WAV/MP3/M4A using “Audio file”. Streaming decoder: ' + err.message);
            }
            return {
                mode: 'fallback', duration: decoded.duration,
                async getChunk(start, end) {
                    const seconds = end - start, frames = Math.max(1, Math.ceil(seconds * AI_SAMPLE_RATE));
                    const off = new OfflineAudioContext(1, frames, AI_SAMPLE_RATE);
                    const source = off.createBufferSource();
                    source.buffer = decoded;
                    // Downmix to mono via Web Audio's 1-channel destination.
                    source.connect(off.destination);
                    source.start(0, start, seconds);
                    const result = await off.startRendering();
                    return result.getChannelData(0).slice();
                },
                async close() {
                    decoded = null;
                    await ac.close();
                }
            };
        }
    }
    function mapTranscriptOutput(out, segmentDuration) {
        return normalizeWords(Engine.mapOutput(out, segmentDuration));
    }
    function failAsrRequests(message) {
        for (const request of asrRequests.values())
            request.reject(new Error(message));
        asrRequests.clear();
        if (asrWorker) {
            asrWorker.terminate();
            asrWorker = null;
            activeAsrModel = '';
        }
    }
    function ensureAsrWorker(modelId) {
        if (asrWorker && modelId && activeAsrModel && modelId !== activeAsrModel) {
            if (asrRequests.size)
                throw new Error('Wait until the current speech analysis completes before switching models.');
            // Free the old model's WASM memory before loading a bigger model.
            asrWorker.terminate();
            asrWorker = null;
            activeAsrModel = '';
        }
        if (asrWorker)
            return asrWorker;
        if (typeof Worker === 'undefined')
            throw new Error('Web Workers are not supported by this browser. Use a recent Chrome or Edge.');
        const url = window.SCC_CONFIG && window.SCC_CONFIG.workerUrl;
        if (!url)
            throw new Error('Caption Studio worker URL is unavailable. Reload the page after upgrading.');
        const worker = new Worker(url, { type: 'module', name: 'Stackcroft Caption Studio ASR' });
        worker.onmessage = (event) => {
            const msg = event.data || {};
            if (msg.type === 'progress') {
                if (aiProgressTimer !== null)
                    return;
                if (aiJob && Number.isFinite(Number(msg.percent))) {
                    const completed = project.transcription?.next || 0;
                    const total = project.transcription?.total || 1;
                    aiUi(completed / total * 100, `Downloading AI model: ${Math.round(Number(msg.percent))}%`);
                }
                else if (aiJob && msg.message) {
                    aiUi((project.transcription?.next || 0) / Math.max(1, project.transcription?.total || 1) * 100, msg.message);
                }
                return;
            }
            const pending = asrRequests.get(msg.id);
            if (!pending)
                return;
            asrRequests.delete(msg.id);
            if (msg.type === 'error')
                pending.reject(new Error(msg.message || 'Local AI worker error'));
            else if (msg.type === 'result')
                pending.resolve(msg.result);
            else
                pending.reject(new Error('Unexpected response from local AI worker'));
        };
        worker.onerror = (event) => {
            console.error('Stackcroft AI worker:', event.message || event);
            failAsrRequests(`Local AI worker failed: ${event.message || 'unknown worker error'}. Check browser console and network access.`);
        };
        worker.onmessageerror = () => failAsrRequests('Could not receive a response from the local AI worker.');
        asrWorker = worker;
        activeAsrModel = modelId || '';
        return asrWorker;
    }
    function askAsrWorker(type, payload = {}, transfer = []) {
        const worker = ensureAsrWorker(payload.modelId);
        const id = ++asrRequestId;
        return new Promise((resolve, reject) => {
            asrRequests.set(id, { resolve, reject });
            try {
                worker.postMessage({ type, id, ...payload }, transfer);
            }
            catch (error) {
                asrRequests.delete(id);
                reject(error);
            }
        });
    }
    function updateModelInfo() {
        const model = $('aiModel').value;
        $('aiModelInfo').textContent = MODEL_DETAILS[model] || 'Select a local recognition model.';
    }
    function restorePreviousTranscript() {
        if (!project.previousTranscript || aiJob || renderJob)
            return;
        if (!confirm('Restore the saved transcript from before the last complete retranscription? The current transcript will be replaced.'))
            return;
        const prev = project.previousTranscript;
        project.previousTranscript = { words: project.words.map(w => ({ ...w })), transcription: project.transcription, savedAt: Date.now() };
        project.words = normalizeWords(prev.words || []);
        project.transcription = prev.transcription || null;
        selectedIndex = -1;
        if (project.transcription?.model && [...$('aiModel').options].some(o => o.value === project.transcription.model))
            $('aiModel').value = project.transcription.model;
        updateModelInfo();
        renderWords();
        renderInspector();
        showAiResumeStatus();
        markDirty();
        toast('Previous transcript restored. You can restore the other version using the same button.');
    }
    async function transcribe() {
        if (!canEdit())
            return;
        if (renderJob || aiJob)
            return toast('Finish or pause the other task first.', true);
        const isSeparateAudio = !!externalAudio;
        const file = externalAudio || project.video;
        if (!file)
            return;
        const signature = fileSignature(file, isSeparateAudio);
        const language = $('aiLanguage').value;
        const modelId = $('aiModel').value;
        const total = Math.max(1, Math.ceil(video.duration / AI_SEGMENT_SECONDS));
        let resume = !!project.transcription && !project.transcription.done &&
            project.transcription.signature === signature && project.transcription.model === modelId &&
            project.transcription.language === language &&
            project.transcription.total > 0 && project.transcription.total <= total &&
            project.transcription.next > 0;
        if (!resume && project.words.length && !confirm('Start a new AI transcript? Your existing words will be stored as a recoverable snapshot. Use Restore previous transcript to roll back. Export a JSON backup as an extra precaution.'))
            return;
        if (!resume) {
            if (project.words.length)
                project.previousTranscript = { words: project.words.map(w => ({ ...w })), transcription: project.transcription, savedAt: Date.now() };
            project.words = [];
            project.transcription = { signature, language, model: modelId, next: 0, total, done: false, source: isSeparateAudio ? 'separate audio' : 'video' };
            selectedIndex = -1;
            renderWords();
            renderInspector();
            await saveProject();
        }
        aiJob = { stop: false };
        aiStartedAt = performance.now();
        aiSectionAverage = 0;
        const button = $('aiTranscribe');
        button.textContent = resume ? 'Resuming…' : 'Starting AI…';
        $('aiStop').disabled = false;
        setEnabled();
        let reader = null;
        try {
            aiUi(project.transcription.next / total * 100, 'Preparing local audio decoder…');
            reader = await prepareAudioReader(file);
            if (Math.abs(reader.duration - video.duration) > 4) {
                // If an external file is longer than the video, never emit words beyond
                // the film, and clearly inform the user of any obvious mismatch.
                toast('Audio and video durations differ. Please check synchronization before publishing.', true);
            }
            const duration = Math.min(reader.duration, video.duration);
            if (!Number.isFinite(duration) || duration <= 0)
                throw new Error('Audio duration is unavailable or empty. Try a compatible MP4 or a separate WAV/MP3/M4A.');
            // If a separately selected audio track is shorter than the film, only
            // process sections with actual audio. Mark the real last section complete.
            const availableSections = Math.max(1, Math.ceil(duration / AI_SEGMENT_SECONDS));
            if (resume && project.transcription.total !== availableSections) {
                throw new Error('Selected audio length changed since this transcript started. Reattach the original audio, or export a JSON backup before restarting.');
            }
            project.transcription.total = availableSections;
            project.transcription.next = Math.min(project.transcription.next, availableSections);
            button.textContent = 'Loading model…';
            aiUi(project.transcription.next / availableSections * 100, `Loading ${modelId.split('/')[1]} locally…`);
            await askAsrWorker('load', { modelId });
            const plannedTotal = project.transcription.total;
            const first = project.transcription.next;
            for (let i = first; i < plannedTotal; i++) {
                if (aiJob.stop)
                    break;
                const coreStart = i * AI_SEGMENT_SECONDS;
                const coreEnd = Math.min(duration, (i + 1) * AI_SEGMENT_SECONDS);
                if (coreEnd <= coreStart)
                    break;
                const segmentStart = Math.max(0, coreStart - AI_CONTEXT_SECONDS);
                const segmentEnd = Math.min(duration, coreEnd + AI_CONTEXT_SECONDS);
                button.textContent = `Transcribing ${i + 1}/${plannedTotal}…`;
                aiUi((i / plannedTotal) * 100, `Section ${i + 1}/${plannedTotal}: ${formatTime(coreStart)}–${formatTime(coreEnd)} • processing locally`);
                const pcm = await reader.getChunk(segmentStart, segmentEnd);
                if (aiJob.stop)
                    break;
                const options = { return_timestamps: 'word', task: 'transcribe' };
                if (language !== 'auto')
                    options.language = language;
                // Transfer ownership of the PCM buffer to avoid copying multi-megabyte
                // audio arrays between threads on every section.
                startSectionProgress(i, plannedTotal);
                const output = await askAsrWorker('transcribe', { modelId, pcm: pcm.buffer, options }, [pcm.buffer]);
                finishSectionProgress();
                const nextWords = mapTranscriptOutput(output, segmentEnd - segmentStart)
                    .map(w => ({ ...w, start: w.start + segmentStart, end: w.end + segmentStart }))
                    .filter(w => (w.start + w.end) / 2 >= coreStart - .001 && (w.start + w.end) / 2 < coreEnd + .001)
                    .map(w => ({ ...w, start: clamp(w.start, coreStart, coreEnd), end: clamp(w.end, coreStart + .01, coreEnd) }))
                    .filter(w => w.end > w.start);
                project.words = normalizeWords([...project.words, ...nextWords]);
                project.transcription.next = i + 1;
                project.transcription.done = (i + 1 === plannedTotal);
                selectedIndex = -1;
                renderWords();
                renderInspector();
                // Write the checkpoint after *each* completed section so that Stop,
                // transient model errors and reloading do not discard prior segments.
                await saveProject();
                aiUi((i + 1) / plannedTotal * 100, `Completed ${i + 1}/${plannedTotal} sections • ${project.words.length} words saved`);
                await new Promise(resolve => setTimeout(resolve, 0));
            }
            if (aiJob.stop)
                toast(`AI paused after ${project.transcription.next}/${plannedTotal} sections. Click Transcribe again to resume.`);
            else if (project.transcription.done)
                toast(`Finished! ${project.words.length} words generated. Review the text and timings before export.`);
            else
                toast('Some sections could not be processed. Check source audio and resume.', true);
        }
        catch (err) {
            console.error('Stackcroft local transcription:', err);
            toast(`AI stopped at section ${(project.transcription?.next || 0) + 1}: ${err.message}. Completed sections remain saved.`, true);
            status('AI paused • transcript saved locally');
        }
        finally {
            try {
                await reader?.close?.();
            }
            catch (e) {
                console.warn('Audio reader cleanup', e);
            }
            aiJob = null;
            button.textContent = project.transcription && !project.transcription.done && project.transcription.next > 0 ? '↻ Resume local AI' : '✦ Transcribe with local AI';
            $('aiStop').disabled = true;
            stopSectionProgress();
            aiStartedAt = 0;
            $('aiProgressWrap').hidden = true;
            setEnabled();
            showAiResumeStatus();
            // Keep the extra audio file selected during this session so resume works.
        }
    }
    function exportBackup() {
        const data = { schema: 'stackcroft-caption-studio-project-v1', id: project.id, name: project.name, fileName: project.fileName, words: project.words, style: project.style, transcription: project.transcription, previousTranscript: project.previousTranscript, createdAt: project.createdAt };
        downloadText(JSON.stringify(data, null, 2), `${escapeFile(project.name)}_project.json`, 'application/json');
        toast('Project JSON downloaded. Save the original video separately.');
    }
    async function importBackup(file) {
        try {
            const data = JSON.parse(await file.text());
            if (data.schema !== 'stackcroft-caption-studio-project-v1' || !Array.isArray(data.words))
                throw new Error('Unsupported project JSON');
            if (renderJob)
                return;
            await newProject(false);
            project.name = String(data.name || 'Imported project').slice(0, 110);
            project.fileName = String(data.fileName || '');
            project.words = normalizeWords(data.words);
            project.transcription = data.transcription || null;
            const cleanStyle = { ...DEFAULT_STYLE };
            Object.keys(cleanStyle).forEach(key => {
                if (data.style && Object.hasOwn(data.style, key))
                    cleanStyle[key] = data.style[key];
            });
            project.style = cleanStyle;
            fillStyleInputs();
            renderWords();
            renderInspector();
            switchView('studio');
            markDirty();
            toast('Project settings loaded. Re-import the matching original video to preview and export.');
        }
        catch (e) {
            toast('Invalid project backup: ' + e.message, true);
        }
    }
    function updateCaptionPreviewToggle() {
        const button = $('previewCaptionsToggle');
        if (!button)
            return;
        button.setAttribute('aria-pressed', captionPreviewEnabled ? 'true' : 'false');
        button.textContent = captionPreviewEnabled ? 'CC: ON' : 'CC: OFF';
        button.title = captionPreviewEnabled ? 'Hide caption overlay in preview' : 'Show caption overlay in preview';
    }
    function bindEvents() {
        $('previewCaptionsToggle').addEventListener('click', () => {
            captionPreviewEnabled = !captionPreviewEnabled;
            updateCaptionPreviewToggle();
            draw(true);
        });
        for (const button of document.querySelectorAll('[data-view]'))
            button.addEventListener('click', () => switchView(button.dataset.view));
        $('chooseVideoButton').addEventListener('click', () => {
            $('videoInput').dataset.replace = (project.words.length > 0 && !project.video) ? '1' : '0';
            $('videoInput').click();
        });
        $('importVideoSecondary').addEventListener('click', () => {
            $('videoInput').dataset.replace = '1';
            $('videoInput').click();
        });
        $('videoInput').addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file)
                await importVideo(file, e.target.dataset.replace === '1' && (!!project.video || project.words.length > 0));
        });
        $('loadAudio').addEventListener('click', () => $('audioInput').click());
        $('audioInput').addEventListener('change', e => {
            externalAudio = e.target.files?.[0] || null;
            e.target.value = '';
            if (externalAudio)
                toast(`Audio file selected: ${externalAudio.name}. Press Transcribe with local AI.`);
        });
        $('dropZone').addEventListener('dragover', e => {
            e.preventDefault();
            $('dropZone').classList.add('dragging');
        });
        $('dropZone').addEventListener('dragleave', () => $('dropZone').classList.remove('dragging'));
        $('dropZone').addEventListener('drop', async (e) => {
            e.preventDefault();
            $('dropZone').classList.remove('dragging');
            const file = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith('video/'));
            if (file)
                await importVideo(file, false);
        });
        $('dropZone').addEventListener('keydown', e => {
            if ((e.key === 'Enter' || e.key === ' ') && !canEdit()) {
                $('videoInput').click();
                e.preventDefault();
            }
        });
        $('playPause').addEventListener('click', () => video.paused ? video.play().catch(e => toast(e.message, true)) : video.pause());
        $('seek').addEventListener('input', e => {
            video.currentTime = Number(e.target.value);
            draw(true);
        });
        video.addEventListener('timeupdate', syncPlaybackUI);
        video.addEventListener('play', syncPlaybackUI);
        video.addEventListener('pause', syncPlaybackUI);
        video.addEventListener('seeked', () => draw(true));
        video.addEventListener('loadeddata', () => draw(true));
        video.addEventListener('ended', syncPlaybackUI);
        $('saveProjectButton').addEventListener('click', () => {
            if (namedSaveBusy || aiJob || renderJob || compatibilityBusy)
                return toast('Finish the current operation first.', true);
            if (!project.video && !project.words.length)
                return toast('Add a video or transcript first.', true);
            $('saveProjectName').value = project.name;
            $('saveProjectDialog').showModal();
            $('saveProjectName').select();
        });
        $('saveProjectForm').addEventListener('submit', e => {
            e.preventDefault();
            void saveNamedProject(false);
        });
        $('saveAsNew').addEventListener('click', () => saveNamedProject(true));
        $('cancelSaveProject').addEventListener('click', () => $('saveProjectDialog').close());
        $('saveProjectDialog').addEventListener('cancel', e => {
            if (namedSaveBusy)
                e.preventDefault();
        });
        $('newProjectButton').addEventListener('click', () => newProject());
        $('projectCreate').addEventListener('click', () => newProject());
        $('manualTranscript').addEventListener('keydown', e => {
            if (e.ctrlKey && e.key === 'Enter')
                addTimedDraft(e.target.value);
        });
        $('buildFromText').addEventListener('click', () => addTimedDraft($('manualTranscript').value));
        $('addWord').addEventListener('click', () => {
            const start = Math.min(Math.max(0, video.currentTime), Math.max(0, video.duration - .3));
            project.words.push({ text: 'New', start, end: Math.min(video.duration, start + .35), highlighted: false, effect: 'pop' });
            project.words = normalizeWords(project.words);
            selectedIndex = project.words.findIndex(w => w.text === 'New' && w.start === start);
            renderWords();
            renderInspector();
            markDirty();
        });
        $('deleteWord').addEventListener('click', () => {
            if (selectedIndex < 0)
                return;
            project.words.splice(selectedIndex, 1);
            selectedIndex = -1;
            renderWords();
            renderInspector();
            markDirty();
        });
        $('wordText').addEventListener('change', e => changeWord('text', e.target.value));
        $('wordStart').addEventListener('change', e => changeWord('start', e.target.value));
        $('wordEnd').addEventListener('change', e => changeWord('end', e.target.value));
        $('wordHighlighted').addEventListener('change', e => changeWord('highlighted', e.target.checked));
        $('wordEffect').addEventListener('change', e => changeWord('effect', e.target.value));
        $('setWordStart').addEventListener('click', () => alignWordToPlayhead('start'));
        $('setWordEnd').addEventListener('click', () => alignWordToPlayhead('end'));
        $('selectedEarlier').addEventListener('click', () => shiftSelectedWord(-.05));
        $('selectedLater').addEventListener('click', () => shiftSelectedWord(.05));
        $('shiftAllEarlier').addEventListener('click', () => shiftWords(-.1));
        $('shiftAllLater').addEventListener('click', () => shiftWords(.1));
        $('repairTimes').addEventListener('click', fixTimingOverlaps);
        $('aiModel').addEventListener('change', updateModelInfo);
        $('aiTranscribe').addEventListener('click', transcribe);
        $('restoreTranscript').addEventListener('click', restorePreviousTranscript);
        $('aiStop').addEventListener('click', () => {
            if (aiJob) {
                aiJob.stop = true;
                $('aiStop').disabled = true;
                status('Stop requested — finishing current AI section…');
            }
        });
        $('wordPrev').addEventListener('click', () => {
            wordPage--;
            selectedIndex = -1;
            renderWords();
            renderInspector();
        });
        $('wordNext').addEventListener('click', () => {
            wordPage++;
            selectedIndex = -1;
            renderWords();
            renderInspector();
        });
        $('autoEmphasis').addEventListener('click', suggestEmphasis);
        $('analyzeScene').addEventListener('click', analyzeScene);
        $('jumpExport').addEventListener('click', () => switchView('export'));
        $('downloadSrt').addEventListener('click', () => subtitles('srt'));
        $('downloadVtt').addEventListener('click', () => subtitles('vtt'));
        ['exportResolution', 'exportFps', 'exportQuality', 'customBitrate'].forEach(id => $(id).addEventListener('change', () => {
            showExportInfo(sourceInfoCache?.file === project.video ? sourceInfoCache.info : null);
            if (project.video || project.words.length)
                markDirty();
        }));
        $('renderVideo').addEventListener('click', renderVideo);
        $('cancelRender').addEventListener('click', () => renderJob?.cancel());
        $('importProject').addEventListener('click', () => $('projectImportInput').click());
        $('projectImportInput').addEventListener('change', async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f)
                await importBackup(f);
        });
        $('exportProject').addEventListener('click', exportBackup);
        window.addEventListener('pagehide', () => {
            if (savedTimer) {
                clearTimeout(savedTimer);
                saveProject();
            }
            if (asrWorker) {
                asrWorker.terminate();
                asrWorker = null;
            }
        });
    }
    async function init() {
        bindEvents();
        updateModelInfo();
        updateCaptionPreviewToggle();
        fillStyleInputs();
        renderWords();
        setEnabled();
        loop();
        document.fonts?.ready.then(() => {
            draw(true);
            drawStyleSample();
        }).catch(() => { });
        try {
            db = await openDB();
            status('Saved in this browser');
            const all = await listProjects();
            if (all.length) {
                all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
                await loadProject(all[0].id);
            }
            showAiResumeStatus();
        }
        catch (err) {
            canStore = false;
            status('Session only • no storage');
            toast('Browser storage is unavailable. Your editing session works, but projects will not persist.', true);
        }
    }
    init();
})();
