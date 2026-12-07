=== Stackcroft Video Captions ===
Contributors: stackcroft, freemius
Tags: captions, subtitles, video, transcription, whisper
Requires at least: 6.2
Requires PHP: 7.4
Tested up to: 7.1
Stable tag: 0.7.45
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Create and edit timed subtitles locally in your browser, then export SRT, VTT and branded MP4 files.

== Description ==

Stackcroft Video Captions provides a private, administrator-only caption workspace at /caption/. Import a local video, generate a transcript with Whisper Tiny, Base or Small (Ultra Accuracy), edit words and timestamps, preview High contrast captions, save named browser-local projects and separate project versions, and export SRT, VTT or MP4 up to 1080p without artificial usage limits. Free MP4 files include a mandatory large, monochrome, semi-transparent Caption Studio logo centered in every frame; the original video is unchanged. No paid transcription API is required. The first AI transcription starts an internet download of model data from Hugging Face; browser hardware, codecs and storage affect performance. Review AI output before publishing.

An optional separately distributed Pro edition adds the full Style Studio, additional scene palettes, watermark-free MP4 export, additional export quality controls, up to 4K resolution and optional Smart Audio Enhancement for MP4 exports. Pro also offers an all-word Bounce option, fixed caption font size. Purchases, licensing and trial activation are handled through Freemius.

Video import checks local playback compatibility and can convert a source to H.264/AAC using available browser codecs. A bundled HEVC software decoder supports Main/Main 10 4:2:0 streams when native playback is unavailable; compatible H.264 encoding is still required. Other unsupported streams may need external conversion.

== External services and privacy ==

* Hugging Face Hub: when a user explicitly starts local transcription, the browser downloads Whisper model weights, graphs, tokenizers and configuration. Requested URLs and network metadata are visible to Hugging Face and its delivery infrastructure; the plugin does not upload the user video or audio to this service. https://huggingface.co/terms-of-service and https://huggingface.co/privacy
* Typography: uses bundled OFL fonts, installed device fonts and local user-selected font files in Pro. No external font requests are made by the workspace.
* Freemius: provides opt-in account connection, trial, purchases, licensing and premium updates; some SDK connectivity and technical data collection may occur under its disclosed SDK consent and settings. Freemius may process account, site, installation and license metadata as described in its privacy policy. https://freemius.com/privacy/ and https://freemius.com/terms/
* Browser storage: imported media, captions and projects are stored in the current browser profile/origin, not synchronized between accounts or devices. Back up projects before clearing site data. Administrators sharing a browser profile may share stored projects.

See docs/THIRD-PARTY.txt and docs/EXTERNAL-CONNECTIONS.txt for component license inventory, source links and disclosures. Bundled JavaScript and WebAssembly runtimes are served from this WordPress installation. Model files are fetched from Hugging Face only when local inference is requested; source media is not uploaded by the caption engine. The separate Premium edition is not distributed through WordPress.org.

== Source code and build information ==

The first-party PHP, JavaScript, MJS and CSS shipped with this plugin are editable source, not generated or minified bundles. No first-party compilation is required. Free workspace: assets/studio.js, assets/caption-engine.js, assets/asr-worker.js, assets/video-compatibility.mjs, assets/studio.css, templates/studio.php and stackcroft-video-captions.php. See docs/SOURCE-CODE.txt for build details and local dependency adaptations.

* Transformers.js 3.8.1 (Apache-2.0): https://github.com/huggingface/transformers.js/tree/3.8.1 — upstream source, build scripts and a bundled source map.
* ONNX Runtime Web 1.22.0-dev.20250409-89f8206ba4 (MIT): official upstream repository currently unavailable (HTTP 404); exact published package: https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.22.0-dev.20250409-89f8206ba4.tgz . Official Web build instructions: https://onnxruntime.ai/docs/build/web.html . Source revision: 89f8206ba4f1c22c39e0297fb55272e8ce8cd7d0 (see https://bugzilla.mozilla.org/show_bug.cgi?id=2039901 ). Independent record of the source archive fetch failure for the exact revision: https://bugzilla.mozilla.org/show_bug.cgi?id=2096201 . The matching native source tree and release-specific notices remain unverified; the package and build documentation do not replace the source tree. Embedded ONNX Runtime Common also includes 1.21.0. See docs/SOURCE-CODE.txt for the outstanding exact native-source verification.
* Jinja 0.5.3 (MIT, lockfile resolution): https://github.com/huggingface/huggingface.js/tree/main/packages/jinja — exact package https://registry.npmjs.org/@huggingface/jinja/-/jinja-0.5.3.tgz .
* Mediabunny 1.65.2 (MPL-2.0): https://github.com/Vanilagy/mediabunny — TypeScript source is bundled in assets/vendor/mediabunny/source/.
* HEVC.js core 1.9.1 and Mediabunny plugin 0.1.4 (MIT per package metadata): https://github.com/lid-labs/hevc.js/ — upstream C++ decoder, JS/TS wrapper and build instructions; bundled source maps and notices. Exact package links in docs/SOURCE-CODE.txt.
* Freemius WordPress SDK 2.13.5 (GPL-3.0): https://github.com/Freemius/wordpress-sdk — bundled SDK in vendor/freemius/.

The following compiled browser runtimes are shipped locally because they are used by the application, rather than fetched as executable files from an external CDN:

* assets/vendor/transformers/ort-wasm-simd-threaded.jsep.wasm — ONNX Runtime Web inference binary paired with the .mjs loader. The speech-recognition worker explicitly selects the WASM backend and local runtime path. Removing this file breaks local Whisper inference with this bundle.
* assets/vendor/hevcjs/hevc-decode.wasm — local H.265/HEVC decoder paired with hevc-decode.js. Loaded only when an imported HEVC video requires software decoding because native browser decoding/playback is unavailable. Removing this binary breaks that fallback.

See docs/THIRD-PARTY.txt, docs/SOURCE-CODE.txt and docs/UPSTREAM-LOCK-EXCERPT.json for licenses, provenance, checksums and upstream sources. Neither binary runs on the WordPress server. ONNX Runtime is required for local transcription; the HEVC runtime is required for the software fallback only. The HEVC binary and JS loader match the supplied original core 1.9.1 npm archive byte-for-byte. See docs/WASM-REVIEW.txt for the actual code paths, verification results and remaining source-availability questions. The downloaded Whisper model data is described under External services and privacy.

== Installation ==

1. Install and activate the plugin.
2. Open Caption Studio in the WordPress admin or visit /caption/ and sign in as an administrator.
3. Import a video and run local transcription or enter captions manually.
4. Export captions as SRT or VTT, or render a branded MP4 video. Use a recent compatible browser; Chrome or Edge is recommended.

== Changelog ==

= 0.7.45 =
* Review documentation: explain why the two bundled WASM files are required, record the upstream ONNX source-fetch failure, and document verification of the HEVC binary and loader against the supplied release archive. No media runtime changes.

= 0.7.44 =
* Documentation: removed unavailable ONNX Runtime repository links; recorded exact package and source revision, alternative source reference and remaining verification limitations. Browser runtime files unchanged.

= 0.7.43 =
* Documentation: added official Web build documentation. Browser runtime files unchanged.

= 0.7.42 =
* Free: Save Project, Save as new and Update current, using local project storage and shared source video.
* Preserve Free export settings in saved projects; existing automatic saving remains active.

= 0.7.41 =
* WordPress.org review update based on 0.7.38: readable first-party code, documented source locations and local WASM purpose.
* Free: retain High Contrast and remove generation of unavailable Pro colour previews; all actual Pro scene matching remains in the separately distributed Pro workspace.
* Keep the existing 0.7.38 media engines, interface and premium features.

= 0.7.38 =
* Modern visual identity across Free and Pro, including local gradient accents, redesigned controls and interactive Pro font tiles. Existing caption rendering and project storage unchanged.

= 0.7.37 =
* Styled the local custom font picker to match Style Studio.

= 0.7.36 =
* Reorganized Style Studio, real-frame colour previews, visual-clutter placement suggestion and original signature style gallery.

= 0.7.35 =
* Restores the 0.7.33 caption renderer and original Style Studio controls; scene matching first, optional Creator Collection.

= 0.7.33 =
* Local video thumbnails in My Projects, including existing saved projects and shared source variants.

= 0.7.32 =
* Premium workspace: dedicated audio view, named project versions, shared source media, new caption styles and stable style navigation.

= 0.7.31 =
* Scene Style: 16 local video samples, curated accent colours, perceptual hue matching and conservative contrast protection; four recommendations in Pro with font and size preserved.
* Free retains its fixed High Contrast style (historical 0.7.31 behavior updated in 0.7.41).


See docs/CHANGELOG.txt for the complete earlier changelog.
