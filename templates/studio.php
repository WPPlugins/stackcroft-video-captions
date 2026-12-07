<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}
?><!doctype html>
<html lang="en">
<head>
    <meta charset="<?php echo esc_attr( get_bloginfo( 'charset' ) ); ?>">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex,nofollow,noarchive">
    <title>Stackcroft Video Captions | <?php echo esc_html( get_bloginfo( 'name' ) ); ?></title>
    <link rel="icon" type="image/png" href="<?php echo esc_url( $asset_url . 'video-captions-logo.png' ); ?>">
    <?php wp_print_styles( array( 'stackcroft-video-captions-studio' ) ); ?>
</head>
<body class="scc-body">
<?php if ( ! $logged_in ) : ?>
    <main class="login-bg">
        <section class="login-box">
            <img class="brand-mark brand-logo-login" src="<?php echo esc_url( $asset_url . 'video-captions-logo.png' ); ?>" width="104" height="104" alt="Stackcroft Video Captions">
            <div class="eyebrow">STACKCROFT / PRIVATE WORKSPACE</div>
            <h1>Caption Studio<span class="accent">.</span></h1>
            <p class="muted">Sign in with your WordPress administrator account. No WordPress dashboard required.</p>
            <?php if ( $error ) : ?><div class="alert alert-error" role="alert"><?php echo esc_html( $error ); ?></div><?php endif; ?>
            <form method="post" class="login-form">
                <?php wp_nonce_field( 'stackcroft_video_captions_login', 'stackcroft_video_captions_login_nonce' ); ?>
                <input type="hidden" name="stackcroft_video_captions_login" value="1">
                <label for="login-user">Username or email</label>
                <input id="login-user" name="log" type="text" autocomplete="username" required autofocus>
                <label for="login-password">Password</label>
                <input id="login-password" name="pwd" type="password" autocomplete="current-password" required>
                <label class="checkline"><input name="rememberme" type="checkbox" value="1"> Keep me signed in</label>
                <button class="primary full" type="submit">Open workspace <span aria-hidden="true">→</span></button>
            </form>
            <p class="login-foot">Local-first video editing · Stackcroft</p>
        </section>
    </main>
<?php elseif ( ! $authorized ) : ?>
    <main class="login-bg"><section class="login-box">
        <img class="brand-mark brand-logo-login" src="<?php echo esc_url( $asset_url . 'video-captions-logo.png' ); ?>" width="104" height="104" alt="Stackcroft Video Captions"><h1>Restricted access</h1>
        <p class="muted">Only WordPress administrators can enter this studio in the current version.</p>
        <a class="primary full inline-action" href="<?php echo esc_url( wp_logout_url( Stackcroft_Video_Captions::url() ) ); ?>">Sign out</a>
    </section></main>
<?php else : ?>
    <div id="app" class="app-layout">
      <aside class="sidebar">
        <div class="sidebar-brand"><img class="brand-logo-sidebar" src="<?php echo esc_url( $asset_url . 'video-captions-logo.png' ); ?>" width="52" height="52" alt="Stackcroft Video Captions"><div><strong>STACKCROFT</strong><small>CAPTION STUDIO <span class="pro-pill">FREE</span></small></div></div>
        <div class="nav-label">WORKSPACE</div>
        <nav class="nav-list" aria-label="Studio sections">
          <button class="nav-btn active" data-view="studio"><span>▦</span> Editor</button>
          <button class="nav-btn" data-view="projects"><span>▤</span> My projects</button>
          <button class="nav-btn" data-view="style"><span>◈</span> Style studio <span class="locked-label">PRO</span></button>
          <button class="nav-btn" data-view="export"><span>⇩</span> Export center</button>
        </nav>
        <div class="side-bottom"><div class="trial-card"><strong class="trial-heading">Unlock Caption Studio Pro</strong><p>All styles, full Style Studio, 4K and watermark-free exports.</p><?php if ( $trial_active ) : ?><span class="trial-state">Trial active · Free edition installed</span><p>Install and activate the Pro edition to unlock every feature for the remainder of your trial.</p><a class="primary full inline-action" href="<?php echo esc_url( $account_url ); ?>">Finish Pro setup ↗</a><?php elseif ( $show_trial_cta ) : ?><a class="primary full inline-action" href="<?php echo esc_url( $trial_url ); ?>">Try Pro free for 7 days ↗</a><p class="trial-small-note">Full Pro access · No card required</p><?php else : ?><p>Your free trial is no longer available.</p><?php endif; ?><a class="ghost full inline-action" href="<?php echo esc_url( $upgrade_url ); ?>">View Pro plans ↗</a></div><div class="privacy">⌁ &nbsp; LOCAL-FIRST EDITING</div><p>Video and audio processing is local. Fonts are bundled locally or use your device fonts. AI model files are downloaded only when you request transcription.</p><a href="<?php echo esc_url( wp_logout_url( Stackcroft_Video_Captions::url() ) ); ?>" class="signout">Sign out ↗</a></div>
      </aside>
      <div class="main-col">
        <header class="topbar"><div><span class="breadcrumb">WORKSPACE</span><span class="crumb-slash">/</span><span id="pageTitle">Video editor</span></div><div class="topbar-right"><div class="project-global-actions"><button id="newProjectButton" class="ghost" type="button">＋ New Project</button><button id="saveProjectButton" class="primary" type="button">Save Project</button></div><span class="statusdot"></span><span class="top-status" id="storageStatus">Browser workspace</span><span class="user-bubble"><?php echo esc_html( strtoupper( substr( wp_get_current_user()->user_login, 0, 1 ) ) ); ?></span></div></header>
        <dialog id="saveProjectDialog" class="save-project-dialog"><form id="saveProjectForm"><h2>Save Project</h2><p class="muted">Save a named version without retranscribing the video.</p><label for="saveProjectName">Project name</label><input id="saveProjectName" type="text" maxlength="110" required><p class="small muted">Save as new keeps a separate copy of captions, style and export settings, sharing the source video.</p><div class="button-row"><button type="button" class="primary" id="saveAsNew">Save as new</button><button type="submit" class="ghost" id="saveExisting">Update current</button><button type="button" class="ghost" id="cancelSaveProject">Cancel</button></div></form></dialog>
        <main class="main-content"><div class="pro-offer-banner"><div><strong>Unlock the complete Caption Studio Pro</strong><p>All styles, full Style Studio, 4K and watermark-free export. 7-day free trial · No credit card required (subject to eligibility).</p><?php if ( $trial_active ) : ?><p class="trial-state">Your trial is active. Install and activate the Pro edition to access all features.</p><?php elseif ( ! $show_trial_cta ) : ?><p>Your trial is not currently available. View Pro plans for access.</p><?php endif; ?></div><div class="pro-offer-actions"><?php if ( $trial_active ) : ?><a class="primary inline-action" href="<?php echo esc_url( $account_url ); ?>">Finish Pro setup ↗</a><?php elseif ( $show_trial_cta ) : ?><a class="primary inline-action" href="<?php echo esc_url( $trial_url ); ?>">Try Pro free for 7 days ↗</a><?php endif; ?><a class="ghost inline-action" href="<?php echo esc_url( $upgrade_url ); ?>">View Pro plans ↗</a></div></div>
          <div id="workspaceLayout" class="workspace-layout">
            <div class="workspace-main">
          <section id="studioView" class="view">
            <div class="section-heading"><div><div class="eyebrow">CREATE / EDIT / EXPORT</div><h1>Make every word <em>matter.</em></h1><p>Smart captions, animated emphasis and High Contrast styling, right in your browser. Free video exports include a large monochrome Caption Studio logo. Try Pro for watermark-free exports and advanced tools.</p></div></div>
            <div class="editor-grid">
              <div class="work-area">
                <div class="workspace-card transcript-card">
                  <div class="card-top"><span>TRANSCRIPT & IMPACT WORDS</span><span id="wordsCount" class="chip">0 words</span></div>
                  <div class="transcript-controls"><button id="aiTranscribe" class="primary" disabled>✦ Transcribe with local AI</button><button class="ghost" id="loadAudio" disabled>Audio file</button><button class="ghost" id="autoEmphasis" disabled>✧ Suggest impact</button></div>
                  <div class="ai-config"><label for="aiLanguage">Speech language</label><select id="aiLanguage"><option value="auto">Auto-detect</option><option value="polish">Polski</option><option value="english">English</option><option value="german">Deutsch</option><option value="spanish">Español</option><option value="french">Français</option><option value="ukrainian">Українська</option></select><label for="aiModel">AI accuracy</label><select id="aiModel"><option value="Xenova/whisper-tiny">Fast · Whisper Tiny</option><option value="Xenova/whisper-base">Balanced · Whisper Base</option><option value="Xenova/whisper-small" selected>Ultra Accuracy · Whisper Small</option></select></div>
                  <p class="model-help" id="aiModelInfo" aria-live="polite">Ultra Accuracy: local Whisper Small. Choose the correct spoken language.</p>
                  <div class="hint-note" id="aiNotice">Long video: transcribes locally in ~25-second sections, saves progress after each section. For best word accuracy, use Ultra Accuracy and select the correct language. AI timing is approximate; refine with Sync & Timing tools. No subscription per minute; keep this browser tab open. Downloading the AI model requires internet the first time. The media engine is included in the plugin. No AI installation, account or API key required: the speech model runs on your own device. Chrome or Edge recommended.</div>
                  <div id="aiProgressWrap" class="ai-progress" hidden role="status" aria-live="polite"><div class="ai-progress-head"><strong id="aiProgressText">Preparing AI…</strong><span id="aiProgressPercent">0%</span></div><div class="progress-bar"><div id="aiProgressFill"></div></div><div class="ai-progress-actions"><button type="button" class="ghost" id="aiStop">Stop after current section</button><span id="aiProgressClock" class="progress-clock"></span><span id="aiPartialNotice">Completed sections are saved in your browser.</span></div></div>
                  <div id="transcriptEmpty" class="transcript-empty">Load a video and transcribe it, or paste text below to create a timed draft.</div>
                  <div id="wordGrid" class="word-grid" role="group" aria-label="Transcript words"></div><div id="wordPager" class="word-pager" hidden><button type="button" id="wordPrev" class="ghost">← Previous</button><span id="wordPageNumber">Page 1 / 1</span><button type="button" id="wordNext" class="ghost">Next →</button></div>
                </div>
                <div class="workspace-card inspector-card"><div class="card-top"><span>WORD INSPECTOR</span><span class="chip">Precise control</span></div>
                  <p class="inspector-help">Select a word, listen to the audio, then set the exact start and end from the playhead.</p>
                  <label for="wordText">Selected word</label><input id="wordText" type="text" placeholder="Choose a word" disabled>
                  <div class="dual-input"><div><label for="wordStart">Start (sec)</label><input id="wordStart" type="number" min="0" step="0.01" disabled></div><div><label for="wordEnd">End (sec)</label><input id="wordEnd" type="number" min="0" step="0.01" disabled></div></div>
                  <div class="timing-actions"><button id="setWordStart" class="ghost" type="button" disabled>↤ Start at playhead</button><button id="setWordEnd" class="ghost" type="button" disabled>End at playhead ↦</button></div>
                  <div class="timing-nudge"><button id="selectedEarlier" class="ghost" type="button" disabled>−0.05s</button><span>MOVE SELECTED WORD</span><button id="selectedLater" class="ghost" type="button" disabled>+0.05s</button></div><div class="timing-confidence" id="selectedTimingQuality">Choose a word to edit timing</div>
                  <label class="toggle-line"><input id="wordHighlighted" type="checkbox" disabled><span>Highlight this word</span></label>
                  <label for="wordEffect">Animation</label><select id="wordEffect" disabled><option value="none">None</option><option value="pop">Pop / scale</option><option value="pulse">Pulse</option><option value="glow">Glow</option><option value="underline">Underline</option><option value="bounce">Bounce</option></select>
                  <button class="text-btn danger-text" id="deleteWord" disabled>Delete selected word</button>
                </div>
                <div class="workspace-card timing-tools-card">
                  <div class="card-top">TRANSCRIPT TOOLS</div>
                  <div class="timing-panel"><div class="timing-title"><strong>SYNC & TIMING</strong><span id="timingQualityStatus">Transcribe to review timing.</span></div><div class="timing-toolbar"><span class="offset-readout">Global offset <strong id="timingOffsetValue">+0.00s</strong></span><button type="button" class="ghost" id="shiftAllEarlier">← Shift all −0.1s</button><button type="button" class="ghost" id="shiftAllLater">Shift all +0.1s →</button><button type="button" class="ghost" id="repairTimes">Repair overlaps</button></div><p>Compare subtitles with audio. Timing from AI is an estimate; these tools let you refine it without retranscribing.</p></div>
                  <div class="manual-entry"><textarea id="manualTranscript" rows="3" placeholder="Or paste your transcript here…"></textarea><div class="manual-actions"><button id="buildFromText" class="ghost" disabled>Create timed draft</button><button id="addWord" class="text-btn" disabled>+ Add word</button><button type="button" class="text-btn" id="restoreTranscript" disabled>Restore previous transcript</button></div></div>
                </div>
              </div>
              <div class="inspector-area">

                <div class="workspace-card quick-style"><div class="card-top"><span>SCENE STYLE</span><span class="chip">Curated</span></div><p class="inspector-help">High Contrast is included in Free. The separate Pro edition offers additional scene-aware colour styles.</p><button id="analyzeScene" class="ghost full" disabled>◈ Show High Contrast</button><div id="paletteSuggestions" class="palette-suggestions"><button type="button" class="palette-button" aria-pressed="true" disabled><span class="palette-swatches"><i style="background:#fff"></i><b style="background:#f6d164"></b></span><span class="palette-name">High contrast · FREE</span></button></div></div>
                <div class="workspace-card quick-export"><div class="card-top"><span>READY TO EXPORT?</span></div><p class="inspector-help">Download SRT/VTT or render video with the Caption Studio logo.</p><button class="primary full" id="jumpExport">Open export center →</button></div>
              </div>
            </div>
          </section>
          <section id="projectsView" class="view" hidden><div class="section-heading"><div><div class="eyebrow">YOUR CREATIVE LIBRARY</div><h1>My projects<span class="accent">.</span></h1><p>Saved privately inside this browser. Projects don't synchronize across devices.</p></div><button class="primary" id="projectCreate">＋ New project</button></div><div id="projectCards" class="projects-grid"></div><div class="utility-row"><button id="importProject" class="ghost">Import project JSON</button><button id="exportProject" class="ghost">Back up current project</button></div></section>
          <section id="styleView" class="view" hidden><div class="section-heading"><div><div class="eyebrow">PRO FEATURE</div><h1>Style studio<span class="accent">.</span></h1><p>Unlock full typography, colours, layouts, custom fonts and caption effects with Caption Studio Pro.</p></div></div><div class="workspace-card locked-style-card"><h2>Style Studio is available in Pro</h2><p>Free includes the High contrast caption style. Try the complete Pro edition for 7 days without a credit card, subject to trial eligibility.</p><?php if ( $trial_active ) : ?><a class="primary inline-action" href="<?php echo esc_url( $account_url ); ?>">Finish Pro setup ↗</a><?php elseif ( $show_trial_cta ) : ?><a class="primary inline-action" href="<?php echo esc_url( $trial_url ); ?>">Try Pro free for 7 days ↗</a><?php endif; ?><a class="ghost inline-action" href="<?php echo esc_url( $upgrade_url ); ?>">View Pro plans ↗</a></div></section>
          <section id="exportView" class="view" hidden><div class="section-heading"><div><div class="eyebrow">DELIVER / PUBLISH</div><h1>Export center<span class="accent">.</span></h1><p>Download timed subtitles or a finished captioned video.</p></div></div><div class="export-grid"><div class="workspace-card export-tile"><span class="file-icon">SRT</span><h2>Timed subtitles</h2><p>Standard subtitle files for YouTube, players and other editors.</p><div class="button-row"><button id="downloadSrt" class="ghost">Download .srt</button><button id="downloadVtt" class="ghost">Download .vtt</button></div></div><div class="workspace-card export-tile"><span class="file-icon">VIDEO</span><h2>Video with captions</h2><p>Free exports include a large monochrome Caption Studio logo in the centre of every frame. Upgrade to Pro for watermark-free exports, advanced styling and higher export quality. Captions are burned into the video. Frame-accurate offline export. Encoding may take longer than the video duration but avoids realtime recording frame drops. Chrome/Edge can save MP4 directly to disk.</p><label for="exportResolution">Output resolution</label><select id="exportResolution"><option value="720">Up to 720p</option><option value="1080" selected>Up to 1080p</option></select><label for="exportFps">Frame rate</label><select id="exportFps"><option value="original" selected>Original FPS · preserve source timing</option><option value="24">24 fps</option><option value="25">25 fps</option><option value="30">30 fps</option><option value="50">50 fps</option><option value="60">60 fps · smoother, heavier</option></select><label for="exportQuality">Encoding quality</label><select id="exportQuality"><option value="balanced">Balanced · smaller file</option><option value="high" selected>High · everyday quality</option></select><div id="customBitrateWrap" hidden><label for="customBitrate">Target video bitrate (Mbps)</label><input type="number" id="customBitrate" min="1" max="250" step="0.5" value="30"></div><p class="hint-note" id="sourceVideoInfo" aria-live="polite">Import a video to inspect source settings.</p><p class="hint-note" id="exportTargetInfo" aria-live="polite"></p><button id="renderVideo" class="primary full">Render & download video</button><button id="cancelRender" class="ghost full" hidden>Cancel render</button><div id="renderProgress" class="progress-wrap" hidden><div class="progress-bar"><div id="progressFill"></div></div><span id="progressLabel">0%</span></div><p class="muted small">Burned-in captions require re-encoding; lossless quality and HDR preservation are not guaranteed. Original resolution may be rounded down to even dimensions for H.264. Higher bitrates may exceed browser encoder limits; choose Balanced if needed. Video export uses WebCodecs and Mediabunny for frame-by-frame processing and keeps the original audio track when compatible. MP4/H.264 is required. For long videos keep this tab open and your computer awake. Unsupported browser codecs may prevent export; Chrome or Edge is recommended.</p></div></div></section>
            </div>
            <aside id="previewRail" class="preview-rail" aria-label="Live video preview">
                <div class="workspace-card video-workspace">
                  <div class="card-top"><span>LIVE VIDEO PREVIEW</span><div class="card-tools"><button type="button" id="previewCaptionsToggle" class="preview-caption-toggle" aria-pressed="true" aria-label="Toggle caption overlay in video preview">CC: ON</button><span class="chip">Local</span></div></div>
                  <div id="dropZone" class="preview-zone" tabindex="0" aria-label="Import a video or play the preview">
                    <div id="emptyVideo" class="empty-video"><div class="upload-symbol">↑</div><h2>Drop a video to begin</h2><p>MP4, MOV or WebM • Long videos supported in sections</p><button class="primary" type="button" id="chooseVideoButton">Choose a video</button></div>
                    <canvas id="previewCanvas" class="preview-canvas" width="720" height="1280" aria-label="Captioned video preview" hidden></canvas>
                    <video id="sourceVideo" class="source-video" playsinline preload="auto" crossorigin="anonymous"></video>
                  </div>
                  <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*" id="videoInput" hidden>
                  <input type="file" accept="audio/*" id="audioInput" hidden>
                  <input type="file" accept="application/json,.json" id="projectImportInput" hidden>
                  <div class="video-controls"><button id="playPause" class="round-control" type="button" disabled>▶</button><span class="time-text" id="currentTime">00:00</span><input type="range" id="seek" min="0" max="100" value="0" step="0.1" disabled aria-label="Seek"><span class="time-text" id="duration">00:00</span><button class="text-btn" id="importVideoSecondary">Replace</button></div>
                </div>
            </aside>
          </div>
        </main>
        <div class="toast" id="toast" role="status" aria-live="polite"></div>
      </div>
    </div>
    <dialog id="exportCompleteDialog" class="export-complete-dialog" aria-labelledby="exportCompleteTitle" aria-describedby="exportCompleteMessage">
      <div class="export-complete-heading">
        <img class="export-complete-logo" src="<?php echo esc_url( $asset_url . 'video-captions-logo.png' ); ?>" width="64" height="64" alt="Stackcroft Video Captions">
        <span class="export-complete-check" aria-hidden="true">✓</span>
      </div>
      <div class="eyebrow">EXPORT CENTER / COMPLETE</div>
      <h2 id="exportCompleteTitle">Your video is ready!</h2>
      <p id="exportCompleteMessage"></p>
      <div class="export-complete-file"><span class="export-complete-label">FILE NAME</span><strong id="exportCompleteFilename"></strong></div>
      <dl class="export-complete-grid">
        <div><dt>Render time</dt><dd id="exportCompleteTime"></dd></div>
        <div><dt>File size</dt><dd id="exportCompleteSize"></dd></div>
        <div><dt>Resolution</dt><dd id="exportCompleteResolution"></dd></div>
        <div><dt>Format</dt><dd>MP4 / H.264</dd></div>
        <div><dt>Frame rate setting</dt><dd id="exportCompleteFps"></dd></div>
        <div><dt>Quality setting</dt><dd id="exportCompleteQuality"></dd></div>
      </dl>
      <div class="export-complete-location"><span class="export-complete-label">SAVE LOCATION</span><p id="exportCompleteLocation"></p></div>
      <form method="dialog"><button class="primary full" autofocus>Done · Back to studio</button></form>
    </dialog>
    <?php wp_print_scripts( array( 'stackcroft-video-captions-app' ) ); ?>
<?php endif; ?>
</body></html>
