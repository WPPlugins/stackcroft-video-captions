/* Stackcroft Caption Studio Pro — timing and caption grouping engine v0.5.0.
 * Kept independent of the DOM so timestamp rules are unit-testable.
 * GPL-2.0-or-later.
 */
(function (root, factory) {
    const engine = factory();
    if (typeof module === 'object' && module.exports)
        module.exports = engine;
    else
        root.SCCCaptionEngine = engine;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const finite = (v, f) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? f : Number(v);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    function splitWords(text) {
        return String(text || '').trim().split(/\s+/u).filter(Boolean);
    }
    function distribute(text, start, end, quality) {
        const bits = splitWords(text);
        if (!bits.length)
            return [];
        const weights = bits.map(x => Math.max(1.5, [...x.replace(/[^\p{L}\p{N}]/gu, '')].length * .72 + .8));
        const total = weights.reduce((a, b) => a + b, 0);
        const gap = Math.max(.025, end - start);
        let accum = 0;
        return bits.map((bit, i) => {
            const t0 = start + gap * (accum / total);
            accum += weights[i];
            const t1 = i === bits.length - 1 ? end : start + gap * (accum / total);
            return { text: bit, start: t0, end: Math.max(t0 + .015, t1), highlighted: false, effect: 'pop', timingQuality: quality };
        });
    }
    function mapOutput(out, duration) {
        duration = Math.max(.01, finite(duration, 25));
        const chunks = Array.isArray(out && out.chunks) ? out.chunks : [];
        if (!chunks.length) {
            const txt = String(out && out.text || '').trim();
            return txt ? distribute(txt, 0, duration, 'estimated') : [];
        }
        const result = [];
        for (let i = 0; i < chunks.length; i++) {
            const c = chunks[i];
            const text = String(c?.text || '').trim();
            if (!text)
                continue;
            const stamp = Array.isArray(c?.timestamp) ? c.timestamp : [];
            const start = clamp(finite(stamp[0], result.length ? result[result.length - 1].end : 0), 0, duration);
            const next = chunks[i + 1];
            const nextStart = Array.isArray(next?.timestamp) ? finite(next.timestamp[0], NaN) : NaN;
            const estimatedEnd = Number.isFinite(nextStart) && nextStart > start ? nextStart : start + .38;
            const end = clamp(finite(stamp[1], estimatedEnd), start + .02, Math.max(start + .02, duration));
            const hasBoth = finite(stamp[0], NaN) >= 0 && Number.isFinite(finite(stamp[1], NaN)) && finite(stamp[1], NaN) > start;
            const bits = splitWords(text);
            const quality = (hasBoth && bits.length === 1) ? 'model' : 'estimated';
            result.push(...distribute(text, start, end, quality));
        }
        return result;
    }
    function groupWords(words, mode = 'karaoke') {
        const out = [];
        let group = [];
        const wordLimit = mode === 'word' ? 1 : mode === 'duo' ? 2 : 5;
        const maxDuration = mode === 'word' ? 2 : 2.2;
        for (const w of words) {
            if (!w || !w.text)
                continue;
            const last = group[group.length - 1];
            const pause = last ? w.start - last.end : 0;
            const sentenceEnd = last && /[!?…]$/.test(last.text);
            const commaBreak = last && /[,;:]$/.test(last.text) && group.length >= 3;
            if (group.length && (group.length >= wordLimit || w.end - group[0].start > maxDuration || pause > .32 || sentenceEnd || commaBreak)) {
                out.push(group);
                group = [];
            }
            group.push(w);
        }
        if (group.length)
            out.push(group);
        return out;
    }
    function groupAt(groups, time, shift = 0) {
        const t = time - shift;
        let l = 0, r = groups.length - 1, match = -1;
        while (l <= r) {
            const m = (l + r) >> 1;
            if (groups[m][0].start <= t + .035) {
                match = m;
                l = m + 1;
            }
            else
                r = m - 1;
        }
        if (match >= 0) {
            const g = groups[match];
            if (t >= g[0].start - .035 && t < g[g.length - 1].end + .07)
                return g;
        }
        return [];
    }
    function inspect(words) {
        let overlaps = 0, short = 0, long = 0, gaps = 0, estimated = 0;
        for (let i = 0; i < words.length; i++) {
            const w = words[i];
            if (w.end - w.start < .065)
                short++;
            if (w.end - w.start > 1.65)
                long++;
            if (w.timingQuality === 'estimated')
                estimated++;
            if (i > 0) {
                if (w.start < words[i - 1].end - .025)
                    overlaps++;
                if (w.start - words[i - 1].end > 1.1)
                    gaps++;
            }
        }
        return { overlaps, short, long, gaps, estimated, total: words.length };
    }
    // Intentionally conservative: trim only overlaps, and do not fabricate speech.
    function repair(words) {
        const out = words.map(w => ({ ...w })).sort((a, b) => a.start - b.start);
        for (let i = 0; i < out.length; i++) {
            const w = out[i];
            w.start = Math.max(0, w.start);
            w.end = Math.max(w.start + .06, w.end);
            const next = out[i + 1];
            if (next && w.end > next.start && next.start > w.start + .045) {
                w.end = Math.max(w.start + .035, next.start - .008);
            }
        }
        return out;
    }
    return { mapOutput, groupWords, groupAt, inspect, repair };
});
