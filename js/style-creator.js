(function () {
  "use strict";

  const CREATOR_CHANNELS = [
    { ch: 10, label: "BAT 1/2 (CH10)" },
    { ch: 9, label: "PERC (CH9)" },
    { ch: 11, label: "BASS (CH11)" },
    { ch: 12, label: "GUITAR (CH12)" },
    { ch: 13, label: "KEYS (CH13)" },
    { ch: 14, label: "STRINGS (CH14)" },
    { ch: 15, label: "BRASS (CH15)" },
    { ch: 16, label: "ACCORD (CH16)" }
  ];

  const STYLE_SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const STYLE_CHORDS = ["C", "Dm", "Em", "F", "G", "Am", "Bdim", "Db"];
  const STYLE_EDIT_CHANNELS = [11, 12, 13, 14, 15, 16];

  const DRUM_PIECES = [
    { note: 36, name: "Kick 1" },
    { note: 35, name: "Kick 2" },
    { note: 38, name: "Snare" },
    { note: 40, name: "Snare Tight" },
    { note: 37, name: "Side Stick" },
    { note: 42, name: "HH Closed" },
    { note: 44, name: "HH Pedal" },
    { note: 46, name: "HH Open" },
    { note: 49, name: "Crash 1" },
    { note: 57, name: "Crash 2" },
    { note: 51, name: "Ride 1" },
    { note: 53, name: "Ride Bell" },
    { note: 50, name: "Tom Hi 2" },
    { note: 48, name: "Tom Hi" },
    { note: 47, name: "Tom Mid 2" },
    { note: 45, name: "Tom Mid" },
    { note: 43, name: "Tom Low 2" },
    { note: 41, name: "Tom Low" },
    { note: 56, name: "Cowbell" },
    { note: 39, name: "Clap" },
    { note: 54, name: "Tambourine" },
    { note: 60, name: "Bongo Hi" },
    { note: 61, name: "Bongo Low" },
    { note: 62, name: "Conga Hi" },
    { note: 63, name: "Conga Mute" },
    { note: 64, name: "Conga Low" }
  ];

  const MELODIC_SEMITONES_2_OCT = [
    24, 23, 21, 19, 17, 16, 14, 12,
    11, 9, 7, 5, 4, 2, 1, 0
  ];

  const FILE_ACCEPT = "audio/*,.wav,.wave,.mp3,.ogg,.m4a";

  const state = {
    active: false,
    channel: 10,
    bar: 0,
    barsCount: 2,
    tripletBars: {},
    deleteOneMode: false,
    liveRec: false,
    selectedNote: 60,
    selectedDrumPieceNote: 36,
    melodicOctave: 4,
    showMixFaders: false,
    showPieceFaders: false,
    styleEditorChannel: 11,
    lastWavStatus: ""
  };

  let host = null;
  let overlayEl = null;
  let playheadCellsByStep = new Map();
  let activePlayheadList = [];
  let lastPlayheadStep = -1;
  const customDrumBuffers = new Map();
  const customDrumMeta = new Map();

  const cloneObj = (obj) => {
    if (typeof structuredClone === "function") {
      try {
        return structuredClone(obj);
      } catch (_) {}
    }
    return JSON.parse(JSON.stringify(obj));
  };

  function getAudioCtx() {
    const audio = host?.getAudio?.();
    try {
      audio?.ensureContext?.();
    } catch (_) {}
    const ctx = audio?.ctx || audio?.audioCtx || audio?.context || window._scFallbackAudioCtx || null;
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      window._scFallbackAudioCtx = new AudioCtx();
      if (window._scFallbackAudioCtx.state === "suspended") {
        window._scFallbackAudioCtx.resume?.().catch(() => {});
      }
      return window._scFallbackAudioCtx;
    }
    return null;
  }

  function decodeBufferFallback(ctx, arrayBuffer) {
    return new Promise((resolve, reject) => {
      try {
        const res = ctx.decodeAudioData(
          arrayBuffer.slice(0),
          (buf) => resolve(buf),
          (err) => reject(err || new Error("decodeAudioData error"))
        );
        if (res && typeof res.then === "function") {
          res.then(resolve, reject);
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  function playCustomDrumBuffer(noteNum, velocity = 100) {
    const buf = customDrumBuffers.get(Number(noteNum));
    if (!buf) return false;
    const ctx = getAudioCtx();
    if (!ctx) return false;
    try {
      if (ctx.state === "suspended") {
        ctx.resume?.().catch(() => {});
      }
      const samples = host?.getSamples?.();
      const cfg = samples?.getSpd20NoteConfig?.(Number(noteNum)) || {};
      if (cfg.mute) return true;

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const tuneSemis = Number(cfg.tuneSemis ?? 0) || 0;
      if (tuneSemis !== 0) {
        src.playbackRate.value = Math.pow(2, tuneSemis / 12);
      }

      const gainNode = ctx.createGain();
      const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 100));
      const pieceGain = Number(cfg.gain ?? 1) || 1;
      gainNode.gain.value = Math.max(0, Math.min(2, velScale * pieceGain));

      const cutoffHz = Number(cfg.cutoffHz ?? 18000);
      if (cutoffHz < 17900) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = Math.max(120, Math.min(20000, cutoffHz));
        src.connect(filter);
        filter.connect(gainNode);
      } else {
        src.connect(gainNode);
      }

      gainNode.connect(ctx.destination);
      src.start(0);
      return true;
    } catch (_) {
      return false;
    }
  }

  function ensureOverlayElement() {
    if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
    overlayEl = document.getElementById("styleCreatorOverlay");
    if (!overlayEl) {
      overlayEl = document.createElement("div");
      overlayEl.id = "styleCreatorOverlay";
      overlayEl.className = "sc-fullscreen-overlay";
      overlayEl.hidden = true;
      document.body.appendChild(overlayEl);
    }
    return overlayEl;
  }

  function clearPlayheadHighlights() {
    for (let i = 0; i < activePlayheadList.length; i++) {
      activePlayheadList[i].classList.remove("step-playhead");
    }
    activePlayheadList = [];
    lastPlayheadStep = -1;
  }

  function rebuildPlayheadIndex() {
    playheadCellsByStep.clear();
    clearPlayheadHighlights();
    if (!overlayEl) return;
    const cells = overlayEl.querySelectorAll(".seq-cell[data-step]");
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const stepNum = Number(cell.dataset.step);
      let list = playheadCellsByStep.get(stepNum);
      if (!list) {
        list = [];
        playheadCellsByStep.set(stepNum, list);
      }
      list.push(cell);
    }
  }

  const isStyleChannel = (ch) => {
    const sty = host?.getSty?.();
    return sty?.isStyleChannel ? sty.isStyleChannel(ch) : STYLE_EDIT_CHANNELS.includes(Number(ch));
  };

  const getStyleEdit = (ch) => {
    const sty = host?.getSty?.();
    const audio = host?.getAudio?.();
    const engineCfg = typeof audio?.getChannelEditConfig === "function"
      ? audio.getChannelEditConfig(ch)
      : {};
    const styCfg = sty?.getChannelEditConfig?.(ch) || {};
    const baseEq = styCfg.eq || {};
    return {
      octaveShift: styCfg.octaveShift ?? engineCfg.octave ?? 0,
      volume: styCfg.volume ?? engineCfg.volume ?? 0.9,
      pan: styCfg.pan ?? engineCfg.pan ?? 0,
      transposeEnable: styCfg.transposeEnable ?? true,
      cutoffHz: engineCfg.cutoffHz ?? 18000,
      driveAmount: engineCfg.driveAmount ?? 0,
      chorusMix: engineCfg.chorusMix ?? 0,
      delayMix: engineCfg.delayMix ?? 0,
      reverbMix: engineCfg.reverbMix ?? 0,
      eq: {
        low: baseEq.low ?? engineCfg.lowDb ?? 0,
        mid: baseEq.mid ?? engineCfg.midDb ?? 0,
        high: baseEq.high ?? engineCfg.highDb ?? 0
      }
    };
  };

  const setStyleEdit = (ch, patch = {}) => {
    const sty = host?.getSty?.();
    const audio = host?.getAudio?.();
    if (typeof audio?.setChannelEditConfig === "function") {
      const enginePatch = {};
      if ("volume" in patch) enginePatch.volume = patch.volume;
      if ("pan" in patch) enginePatch.pan = patch.pan;
      if ("octaveShift" in patch) enginePatch.octave = patch.octaveShift;
      if ("cutoffHz" in patch) enginePatch.cutoffHz = patch.cutoffHz;
      if ("driveAmount" in patch) enginePatch.driveAmount = patch.driveAmount;
      if ("chorusMix" in patch) enginePatch.chorusMix = patch.chorusMix;
      if ("delayMix" in patch) enginePatch.delayMix = patch.delayMix;
      if ("reverbMix" in patch) enginePatch.reverbMix = patch.reverbMix;
      if (Object.keys(enginePatch).length) {
        audio.setChannelEditConfig(ch, enginePatch);
      }
    }
    return sty?.updateChannelEditConfig?.(ch, patch, audio) || null;
  };

  const setStyleEq = (ch, band, dbValue) => {
    const sty = host?.getSty?.();
    const audio = host?.getAudio?.();
    sty?.setChannelEq?.(ch, band, dbValue, audio);
    if (typeof audio?.setChannelEditConfig === "function") {
      const eqMap = { low: "lowDb", mid: "midDb", high: "highDb" };
      if (eqMap[band]) {
        audio.setChannelEditConfig(ch, { [eqMap[band]]: dbValue });
      }
    }
  };

  const resetStyleEdit = (ch) => {
    const sty = host?.getSty?.();
    const audio = host?.getAudio?.();
    sty?.resetChannelEditConfig?.(ch, audio);
    if (typeof audio?.resetChannelEditConfig === "function") {
      audio.resetChannelEditConfig(ch);
    }
  };

  const formatNote = (midiNote) => {
    if (host?.formatNoteName) return host.formatNoteName(midiNote);
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const n = Math.max(0, Math.min(127, Number(midiNote) || 60));
    return `${names[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
  };

  function triggerPreviewSound(ch, noteNum) {
    const audio = host?.getAudio?.();
    const sty = host?.getSty?.();
    try {
      const ctx = getAudioCtx();
      if (ctx && ctx.state === "suspended") {
        ctx.resume?.().catch(() => {});
      }
      if (ch === 10 || ch === 9) {
        if (customDrumBuffers.has(Number(noteNum))) {
          playCustomDrumBuffer(noteNum, 100);
          return;
        }
        if (typeof audio?.playDrum === "function") {
          audio.playDrum(noteNum, 100, ch);
        } else if (typeof audio?.play61KeyDrum === "function") {
          audio.play61KeyDrum(noteNum, 100, ch);
        }
      } else if (audio) {
        const prog = typeof audio.getChannelProgram === "function"
          ? audio.getChannelProgram(ch, sty?.channelPrograms?.[ch] ?? 0)
          : (sty?.channelPrograms?.[ch] ?? 0);
        if (typeof audio.playSynthInstrument === "function") {
          audio.playSynthInstrument(prog, noteNum, 0.22, 90, "accompaniment", ch);
        } else if (typeof audio.playNote === "function") {
          audio.playNote(noteNum, 0.22, 0.85, prog, "accompaniment");
        }
      }
    } catch (_) {}
  }

  async function loadWavForPiece(noteNum, file) {
    if (!file) return;
    const targetNote = Number(noteNum);
    const samples = host?.getSamples?.();
    const audio = host?.getAudio?.();
    let loaded = false;

    try {
      const ctx = getAudioCtx();
      if (ctx && ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }

      if (typeof samples?.loadDrumWavFile === "function") {
        await samples.loadDrumWavFile(targetNote, file);
        loaded = true;
      } else if (typeof audio?.loadDrumWavFile === "function") {
        await audio.loadDrumWavFile(targetNote, file);
        loaded = true;
      }

      if (ctx) {
        const arrayBuf = await file.arrayBuffer();
        const decoded = await decodeBufferFallback(ctx, arrayBuf);
        if (decoded) {
          customDrumBuffers.set(targetNote, decoded);
          customDrumMeta.set(targetNote, file.name || `Sample ${targetNote}`);
          loaded = true;
        }
      }

      state.selectedDrumPieceNote = targetNote;
      state.lastWavStatus = loaded
        ? `MIDI ${targetNote}: ${file.name || "WAV"}`
        : `Error al decodificar ${file.name || "archivo"}`;

      if (loaded) {
        playCustomDrumBuffer(targetNote, 110);
      }
      render();
    } catch (_) {
      state.lastWavStatus = `Error cargando ${file.name || "WAV"}`;
      render();
    }
  }

  function ensureStepArray(sty, secName, ch, stepIdx) {
    if (!sty) return null;
    if (typeof sty._ensureChannelArray === "function") {
      const arr = sty._ensureChannelArray(secName, ch);
      if (Array.isArray(arr)) {
        if (!Array.isArray(arr[stepIdx])) arr[stepIdx] = [];
        return arr[stepIdx];
      }
    }
    sty.patterns = sty.patterns || {};
    sty.patterns[secName] = sty.patterns[secName] || {};
    sty.patterns[secName][ch] = sty.patterns[secName][ch] || [];
    if (!Array.isArray(sty.patterns[secName][ch][stepIdx])) {
      sty.patterns[secName][ch][stepIdx] = [];
    }
    return sty.patterns[secName][ch][stepIdx];
  }

  function syncFullscreen(active) {
    state.active = Boolean(active);
    const sty = host?.getSty?.();
    if (sty) sty.creatorFullScreen = state.active;

    const root = ensureOverlayElement();
    root.hidden = !state.active;
    document.body.style.overflow = state.active ? "hidden" : "";

    if (!state.active) {
      clearPlayheadHighlights();
    }
  }

  function toggleStepCellVisual(stepIdx, noteNum, activeNow) {
    const root = ensureOverlayElement();
    const cell = root.querySelector(`.seq-cell[data-step="${stepIdx}"][data-note="${noteNum}"]`);
    cell?.classList.toggle("has-note", activeNow);
  }

  function updatePlayhead(stepIndex) {
    if (!state.active) return;
    const numericStep = Number(stepIndex);
    if (numericStep === lastPlayheadStep) return;

    clearPlayheadHighlights();
    const nextCells = playheadCellsByStep.get(numericStep);
    if (nextCells && nextCells.length) {
      for (let i = 0; i < nextCells.length; i++) {
        nextCells[i].classList.add("step-playhead");
      }
      activePlayheadList = nextCells;
      lastPlayheadStep = numericStep;
    }
  }

  function handleLiveKeyDown(rawNote, note, velocity, voiceKey) {
    if (!state.active || !state.liveRec || !host?.getAppState?.().isPlaying) return false;
    const audio = host.getAudio();
    const sty = host.getSty();
    const appState = host.getAppState();
    const totalSteps = host.getTotalSectionSteps(appState.currentSection);
    const qStep = audio?.quantizeStepIndex ? audio.quantizeStepIndex(appState.currentStep, totalSteps) : appState.currentStep;

    sty?.recordLiveNote?.(appState.currentSection, state.channel, qStep, note);
    if (state.channel === 10 || state.channel === 9) {
      if (!playCustomDrumBuffer(note, velocity)) {
        audio?.play61KeyDrum?.(rawNote, velocity, state.channel);
      }
    } else {
      audio?.noteOn?.(state.channel, note, velocity, null, "accompaniment", `rec:${voiceKey}`);
    }
    toggleStepCellVisual(qStep, note, true);
    return true;
  }

  function toggleOrSetStepNote(secName, ch, stepIdx, noteNum) {
    const sty = host?.getSty?.();
    const stepList = ensureStepArray(sty, secName, ch, stepIdx);
    if (!stepList) return false;

    const idx = stepList.indexOf(noteNum);
    let activeNow = false;

    if (state.deleteOneMode) {
      if (idx >= 0) stepList.splice(idx, 1);
      activeNow = false;
    } else if (typeof sty.toggleStepNote === "function") {
      sty.toggleStepNote(secName, ch, stepIdx, noteNum);
      const updated = ensureStepArray(sty, secName, ch, stepIdx) || [];
      activeNow = updated.includes(noteNum);
    } else {
      if (idx >= 0) {
        stepList.splice(idx, 1);
        activeNow = false;
      } else {
        stepList.push(noteNum);
        activeNow = true;
      }
    }

    toggleStepCellVisual(stepIdx, noteNum, activeNow);
    if (activeNow) {
      triggerPreviewSound(ch, noteNum);
    }
    return activeNow;
  }

  function render() {
    if (!host) return;
    const target = ensureOverlayElement();
    clearPlayheadHighlights();
    syncFullscreen(true);

    const audio = host.getAudio();
    const sty = host.getSty();
    const samples = host.getSamples();
    const appState = host.getAppState();

    const secName = appState.currentSection;
    const ch = state.channel;
    const isDrumCh = ch === 10 || ch === 9;
    const activeChMeta = CREATOR_CHANNELS.find((c) => c.ch === ch) || { ch, label: `CH ${ch}` };
    const isTriplet = Boolean(state.tripletBars[state.bar]);
    const barLen = isTriplet ? 12 : 16;
    const barStartStep = state.bar * 16;
    const qCfg = audio?.getQuantizeConfig?.() || { enabled: false, resolution: "1/8" };

    const styleCh = isStyleChannel(ch)
      ? ch
      : (isStyleChannel(state.styleEditorChannel) ? state.styleEditorChannel : 11);
    const styleEditCfg = getStyleEdit(styleCh);
    const drumPieceCfg = samples?.getSpd20NoteConfig?.(state.selectedDrumPieceNote) || {
      gain: 1.0,
      tuneSemis: 0,
      cutoffHz: 18000,
      reverbMix: 0,
      mute: false
    };

    const baseMidi = Math.max(24, Math.min(96, (state.melodicOctave + 1) * 12));
    const rowNotes = isDrumCh
      ? DRUM_PIECES.map((p) => ({ note: p.note, label: p.name }))
      : MELODIC_SEMITONES_2_OCT.map((semi) => {
          const midi = Math.max(0, Math.min(127, baseMidi + semi));
          return { note: midi, label: formatNote(midi) };
        });

    const stepIndices = Array.from({ length: barLen }, (_, idx) => idx);
    const activePieceWavName = customDrumMeta.get(Number(state.selectedDrumPieceNote)) || "";

    target.innerHTML = `
      <div class="daw-creator-app">
        <div class="daw-topbar">
          <div class="daw-brand-group">
            <span class="daw-badge">STYLE CREATOR</span>
            <span class="daw-project-meta">${activeChMeta.label} • <strong>${secName}</strong> • <strong>${appState.currentChord}</strong></span>
          </div>

          <div class="daw-transport-inline">
            <button type="button" id="dawStartStop" class="hw-btn small led-blue ${appState.isPlaying ? "active" : ""}">${appState.isPlaying ? "■ STOP" : "▶ PLAY"}</button>
            <button type="button" id="dawTempoDown" class="hw-btn small">−</button>
            <span class="daw-bpm-readout">${appState.tempo}</span>
            <button type="button" id="dawTempoUp" class="hw-btn small">+</button>
          </div>

          <button type="button" id="creatorExitToMainBtn" class="hw-btn small led-amber active daw-switch-main-btn">
            ⇄ PANEL PRINCIPAL
          </button>
        </div>

        <div class="daw-subbar">
          <div class="daw-mini-pills">
            ${STYLE_SECTIONS.map((s) => `
              <button type="button" class="daw-pill-btn ${s === secName ? "active" : ""}" data-creator-sec="${s}">${s}</button>
            `).join("")}
          </div>
          <div class="daw-mini-pills">
            ${STYLE_CHORDS.map((c) => `
              <button type="button" class="daw-pill-btn ${c === appState.currentChord ? "active" : ""}" data-creator-chord="${c}">${c}</button>
            `).join("")}
          </div>
        </div>

        <div class="daw-toolbar">
          <select id="creatorChSelect" class="tft-select-sm">
            ${CREATOR_CHANNELS.map((c) => `<option value="${c.ch}" ${c.ch === ch ? "selected" : ""}>${c.label}</option>`).join("")}
          </select>

          <button type="button" id="creatorBarPrev" class="hw-btn small">◀</button>
          <span class="daw-bar-pill">B${state.bar + 1}/${state.barsCount}</span>
          <button type="button" id="creatorBarNext" class="hw-btn small">▶</button>
          <button type="button" id="creatorAddBar" class="hw-btn small">+BAR</button>

          ${!isDrumCh ? `
            <button type="button" id="creatorMelOctDown" class="hw-btn small">OCT-</button>
            <span class="daw-bar-pill">C${state.melodicOctave}</span>
            <button type="button" id="creatorMelOctUp" class="hw-btn small">OCT+</button>
          ` : ""}

          <button type="button" id="creatorToggleTriplet" class="hw-btn small ${isTriplet ? "active led-amber" : ""}">3-TPL</button>
          <button type="button" id="creatorDeleteMode" class="hw-btn small ${state.deleteOneMode ? "active led-red" : ""}">${state.deleteOneMode ? "BORRAR 1" : "LÁPIZ"}</button>
          <button type="button" id="creatorLiveRecBtn" class="hw-btn small ${state.liveRec ? "active led-red" : ""}">● REC</button>
          <button type="button" id="creatorQuantizeBtn" class="hw-btn small ${qCfg.enabled ? "active led-blue" : ""}">Q:${qCfg.resolution}</button>

          <button type="button" id="toggleVerticalMixFaders" class="hw-btn small ${state.showMixFaders ? "active led-blue" : ""}">FADERS CH</button>
          <button type="button" id="toggleVerticalPieceFaders" class="hw-btn small ${state.showPieceFaders ? "active led-amber" : ""}">FADERS PIEZA</button>

          <button type="button" id="creatorDupBar1" class="hw-btn small">DUP B1</button>
          <button type="button" id="creatorCopyCh" class="hw-btn small">COPIAR</button>
          <button type="button" id="creatorPasteCh" class="hw-btn small">PEGAR</button>
          <button type="button" id="creatorClearBar" class="hw-btn small">LIMPIAR B</button>
          <button type="button" id="creatorClearAllCh" class="hw-btn small led-red">LIMPIAR CH</button>
          <button type="button" id="creatorSaveStyle" class="hw-btn small led-blue active">GUARDAR</button>
          <button type="button" id="creatorExportSty" class="hw-btn small">.STY</button>
          <label class="file-chip">
            + WAV (${state.selectedDrumPieceNote})
            <input type="file" id="creatorDrumWavInput" accept="${FILE_ACCEPT}" />
          </label>
          ${state.lastWavStatus ? `<span class="daw-bar-pill">${state.lastWavStatus}</span>` : ""}
        </div>

        ${state.showMixFaders ? `
          <div class="v-fader-dock">
            <div class="v-fader-dock-head">
              <span>CH ${styleCh} • OCT ${styleEditCfg.octaveShift > 0 ? `+${styleEditCfg.octaveShift}` : styleEditCfg.octaveShift} • FX</span>
              <div class="tft-inline-group">
                <button type="button" id="styleChOctDown" class="hw-btn small">OCT-</button>
                <button type="button" id="styleChOctUp" class="hw-btn small">OCT+</button>
                <button type="button" id="styleChReset" class="hw-btn small">RESET</button>
                <button type="button" id="closeVerticalMixFaders" class="hw-btn small led-red">✕</button>
              </div>
            </div>
            <div class="v-fader-bank">
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((styleEditCfg.volume ?? 0.9) * 100)}%</span>
                <input type="range" class="v-fader-range" id="styleChVol" min="0" max="1.5" step="0.05" value="${styleEditCfg.volume ?? 0.9}" />
                <span class="v-fader-lbl">VOL</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${styleEditCfg.eq?.low ?? 0}</span>
                <input type="range" class="v-fader-range" min="-12" max="12" step="0.5" value="${styleEditCfg.eq?.low ?? 0}" data-style-ch-eq="low" />
                <span class="v-fader-lbl">LOW</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${styleEditCfg.eq?.mid ?? 0}</span>
                <input type="range" class="v-fader-range" min="-12" max="12" step="0.5" value="${styleEditCfg.eq?.mid ?? 0}" data-style-ch-eq="mid" />
                <span class="v-fader-lbl">MID</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${styleEditCfg.eq?.high ?? 0}</span>
                <input type="range" class="v-fader-range" min="-12" max="12" step="0.5" value="${styleEditCfg.eq?.high ?? 0}" data-style-ch-eq="high" />
                <span class="v-fader-lbl">HIGH</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((styleEditCfg.cutoffHz ?? 18000) / 100) / 10}k</span>
                <input type="range" class="v-fader-range" id="styleChCutoff" min="200" max="18000" step="100" value="${styleEditCfg.cutoffHz ?? 18000}" />
                <span class="v-fader-lbl">TONO</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((styleEditCfg.driveAmount ?? 0) * 100)}%</span>
                <input type="range" class="v-fader-range" id="styleChDrive" min="0" max="1" step="0.02" value="${styleEditCfg.driveAmount ?? 0}" />
                <span class="v-fader-lbl">DRIVE</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((styleEditCfg.chorusMix ?? 0) * 100)}%</span>
                <input type="range" class="v-fader-range" id="styleChChorus" min="0" max="1" step="0.02" value="${styleEditCfg.chorusMix ?? 0}" />
                <span class="v-fader-lbl">CHORUS</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((styleEditCfg.delayMix ?? 0) * 100)}%</span>
                <input type="range" class="v-fader-range" id="styleChDelay" min="0" max="1" step="0.02" value="${styleEditCfg.delayMix ?? 0}" />
                <span class="v-fader-lbl">DELAY</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((styleEditCfg.reverbMix ?? 0) * 100)}%</span>
                <input type="range" class="v-fader-range" id="styleChReverb" min="0" max="1" step="0.02" value="${styleEditCfg.reverbMix ?? 0}" />
                <span class="v-fader-lbl">REVERB</span>
              </div>
            </div>
          </div>
        ` : ""}

        ${state.showPieceFaders ? `
          <div class="v-fader-dock">
            <div class="v-fader-dock-head">
              <span>PIEZA MIDI ${state.selectedDrumPieceNote}${activePieceWavName ? ` • ${activePieceWavName}` : ""}</span>
              <div class="tft-inline-group">
                <label class="file-chip" style="padding:2px 6px;font-size:9px;">
                  WAV PIEZA
                  <input type="file" id="dockPieceWavInput" accept="${FILE_ACCEPT}" />
                </label>
                <button type="button" id="sampleDrumMute" class="hw-btn small ${drumPieceCfg.mute ? "active led-red" : ""}">${drumPieceCfg.mute ? "MUTE" : "ON"}</button>
                <button type="button" id="closeVerticalPieceFaders" class="hw-btn small led-red">✕</button>
              </div>
            </div>
            <div class="v-fader-bank">
              <div class="v-fader-col">
                <span class="v-fader-val">${drumPieceCfg.tuneSemis ?? 0}st</span>
                <input type="range" class="v-fader-range" id="sampleDrumTune" min="-12" max="12" step="1" value="${drumPieceCfg.tuneSemis ?? 0}" />
                <span class="v-fader-lbl">TUNE</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((drumPieceCfg.gain ?? 1) * 100)}%</span>
                <input type="range" class="v-fader-range" id="sampleDrumGain" min="0" max="1.5" step="0.05" value="${drumPieceCfg.gain ?? 1}" />
                <span class="v-fader-lbl">GAIN</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((drumPieceCfg.cutoffHz ?? 18000) / 100) / 10}k</span>
                <input type="range" class="v-fader-range" id="sampleDrumCutoff" min="200" max="18000" step="100" value="${drumPieceCfg.cutoffHz ?? 18000}" />
                <span class="v-fader-lbl">TONO</span>
              </div>
              <div class="v-fader-col">
                <span class="v-fader-val">${Math.round((drumPieceCfg.reverbMix ?? 0) * 100)}%</span>
                <input type="range" class="v-fader-range" id="sampleDrumReverb" min="0" max="1" step="0.02" value="${drumPieceCfg.reverbMix ?? 0}" />
                <span class="v-fader-lbl">REVERB</span>
              </div>
            </div>
          </div>
        ` : ""}

        <div class="daw-arranger-pane">
          <div class="daw-matrix-inner">
            <div class="daw-ruler">
              <div class="daw-ruler-track-col">PISTA</div>
              <div class="daw-ruler-steps">
                ${stepIndices.map((sIdx) => {
                  const isBeatMarker = isTriplet ? sIdx % 3 === 0 : sIdx % 4 === 0;
                  const beatNum = isTriplet ? Math.floor(sIdx / 3) + 1 : Math.floor(sIdx / 4) + 1;
                  return `<div class="daw-ruler-tick ${isBeatMarker ? "is-beat-tick" : ""}">${isBeatMarker ? `B${beatNum}` : `${sIdx + 1}`}</div>`;
                }).join("")}
              </div>
            </div>

            <div class="seq-grid-scroll daw-grid-scroll">
              ${rowNotes.map((rInfo) => {
                const isSelectedRow = isDrumCh
                  ? rInfo.note === state.selectedDrumPieceNote
                  : rInfo.note === state.selectedNote;

                const hasWav = isDrumCh && customDrumMeta.has(Number(rInfo.note));

                const cellsHtml = stepIndices.map((idx) => {
                  const globalStep = barStartStep + idx;
                  const notesAtStep = ensureStepArray(sty, secName, ch, globalStep) || [];
                  const hasNote = notesAtStep.includes(rInfo.note);
                  const isBeat = isTriplet ? idx % 3 === 0 : idx % 4 === 0;
                  const isPlayhead = appState.isPlaying && appState.currentStep === globalStep;
                  return `
                    <button
                      type="button"
                      class="seq-cell ${isBeat ? "is-beat" : ""} ${hasNote ? "has-note" : ""} ${isPlayhead ? "step-playhead" : ""}"
                      data-step="${globalStep}"
                      data-note="${rInfo.note}"
                      title="${rInfo.label} • Paso ${idx + 1}"
                    ></button>
                  `;
                }).join("");

                return `
                  <div class="seq-row daw-seq-row">
                    <button type="button" class="seq-row-label daw-lane-btn ${isSelectedRow ? "active" : ""}" data-select-row-note="${rInfo.note}">${rInfo.label}${hasWav ? " •" : ""}</button>
                    ${cellsHtml}
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        </div>
      </div>
    `;

    rebuildPlayheadIndex();

    target.querySelector("#creatorExitToMainBtn")?.addEventListener("click", () => {
      syncFullscreen(false);
      host.exitToMain();
    });

    target.querySelectorAll("[data-creator-sec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        host.setSection?.(btn.dataset.creatorSec);
        render();
      });
    });

    target.querySelectorAll("[data-creator-chord]").forEach((btn) => {
      btn.addEventListener("click", () => {
        host.setChord?.(btn.dataset.creatorChord);
        render();
      });
    });

    target.querySelector("#dawStartStop")?.addEventListener("click", () => {
      getAudioCtx();
      host.toggleStartStop();
      render();
    });

    target.querySelector("#dawTempoDown")?.addEventListener("click", () => {
      host.setTempo(host.getAppState().tempo - 1);
      render();
    });

    target.querySelector("#dawTempoUp")?.addEventListener("click", () => {
      host.setTempo(host.getAppState().tempo + 1);
      render();
    });

    target.querySelector("#creatorChSelect")?.addEventListener("change", (e) => {
      const nextCh = Number(e.target.value);
      state.channel = nextCh;
      if (isStyleChannel(nextCh)) state.styleEditorChannel = nextCh;
      render();
    });

    target.querySelector("#creatorBarPrev")?.addEventListener("click", () => {
      state.bar = (state.bar + state.barsCount - 1) % state.barsCount;
      render();
    });

    target.querySelector("#creatorBarNext")?.addEventListener("click", () => {
      state.bar = (state.bar + 1) % state.barsCount;
      render();
    });

    target.querySelector("#creatorAddBar")?.addEventListener("click", () => {
      state.barsCount = Math.min(8, state.barsCount + 1);
      sty?.setSectionBars?.(secName, state.barsCount);
      host.updateLcdHeader();
      render();
    });

    target.querySelector("#creatorMelOctDown")?.addEventListener("click", () => {
      state.melodicOctave = Math.max(1, state.melodicOctave - 1);
      state.selectedNote = Math.max(24, state.selectedNote - 12);
      render();
    });

    target.querySelector("#creatorMelOctUp")?.addEventListener("click", () => {
      state.melodicOctave = Math.min(7, state.melodicOctave + 1);
      state.selectedNote = Math.min(108, state.selectedNote + 12);
      render();
    });

    target.querySelector("#creatorToggleTriplet")?.addEventListener("click", () => {
      state.tripletBars[state.bar] = !state.tripletBars[state.bar];
      render();
    });

    target.querySelector("#creatorDeleteMode")?.addEventListener("click", () => {
      state.deleteOneMode = !state.deleteOneMode;
      render();
    });

    target.querySelector("#creatorLiveRecBtn")?.addEventListener("click", () => {
      state.liveRec = !state.liveRec;
      render();
    });

    target.querySelector("#creatorQuantizeBtn")?.addEventListener("click", () => {
      const order = ["1/8", "1/16", "1/12", "1/4"];
      const nextRes = order[(order.indexOf(qCfg.resolution) + 1) % order.length];
      const nextEnabled = !qCfg.enabled ? true : nextRes !== "1/8";
      audio?.setQuantizeConfig?.({ enabled: nextEnabled, resolution: nextRes });
      render();
    });

    target.querySelector("#toggleVerticalMixFaders")?.addEventListener("click", () => {
      state.showMixFaders = !state.showMixFaders;
      if (state.showMixFaders) state.showPieceFaders = false;
      render();
    });

    target.querySelector("#closeVerticalMixFaders")?.addEventListener("click", () => {
      state.showMixFaders = false;
      render();
    });

    target.querySelector("#toggleVerticalPieceFaders")?.addEventListener("click", () => {
      state.showPieceFaders = !state.showPieceFaders;
      if (state.showPieceFaders) state.showMixFaders = false;
      render();
    });

    target.querySelector("#closeVerticalPieceFaders")?.addEventListener("click", () => {
      state.showPieceFaders = false;
      render();
    });

    target.querySelector("#styleChOctDown")?.addEventListener("click", () => {
      setStyleEdit(styleCh, { octaveShift: (styleEditCfg.octaveShift || 0) - 1 });
      render();
    });

    target.querySelector("#styleChOctUp")?.addEventListener("click", () => {
      setStyleEdit(styleCh, { octaveShift: (styleEditCfg.octaveShift || 0) + 1 });
      render();
    });

    const bindPercentFader = (selector, key, scale = 100) => {
      target.querySelector(selector)?.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        setStyleEdit(styleCh, { [key]: val });
        const lbl = e.target.parentElement?.querySelector(".v-fader-val");
        if (lbl) lbl.textContent = `${Math.round(val * scale)}%`;
      });
    };

    bindPercentFader("#styleChVol", "volume", 100);
    bindPercentFader("#styleChDrive", "driveAmount", 100);
    bindPercentFader("#styleChChorus", "chorusMix", 100);
    bindPercentFader("#styleChDelay", "delayMix", 100);
    bindPercentFader("#styleChReverb", "reverbMix", 100);

    target.querySelector("#styleChCutoff")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      setStyleEdit(styleCh, { cutoffHz: val });
      const lbl = e.target.parentElement?.querySelector(".v-fader-val");
      if (lbl) lbl.textContent = `${Math.round(val / 100) / 10}k`;
    });

    target.querySelectorAll("[data-style-ch-eq]").forEach((slider) => {
      slider.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        setStyleEq(styleCh, e.target.dataset.styleChEq, val);
        const lbl = e.target.parentElement?.querySelector(".v-fader-val");
        if (lbl) lbl.textContent = `${val}`;
      });
    });

    target.querySelector("#styleChReset")?.addEventListener("click", () => {
      resetStyleEdit(styleCh);
      render();
    });

    target.querySelector("#dockPieceWavInput")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file) {
        await loadWavForPiece(state.selectedDrumPieceNote, file);
      }
    });

    target.querySelector("#sampleDrumTune")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { tuneSemis: val });
      samples?.setDrumWavParams?.(state.selectedDrumPieceNote, { pitchSemis: val });
      const lbl = e.target.parentElement?.querySelector(".v-fader-val");
      if (lbl) lbl.textContent = `${val}st`;
    });

    target.querySelector("#sampleDrumGain")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { gain: val });
      const lbl = e.target.parentElement?.querySelector(".v-fader-val");
      if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;
    });

    target.querySelector("#sampleDrumCutoff")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { cutoffHz: val });
      const lbl = e.target.parentElement?.querySelector(".v-fader-val");
      if (lbl) lbl.textContent = `${Math.round(val / 100) / 10}k`;
    });

    target.querySelector("#sampleDrumReverb")?.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { reverbMix: val });
      const lbl = e.target.parentElement?.querySelector(".v-fader-val");
      if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;
    });

    target.querySelector("#sampleDrumMute")?.addEventListener("click", () => {
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { mute: !drumPieceCfg.mute });
      render();
    });

    target.querySelector("#creatorDupBar1")?.addEventListener("click", () => {
      sty?.duplicateBar1ToAll?.(secName, ch);
      render();
    });

    target.querySelector("#creatorCopyCh")?.addEventListener("click", () => {
      sty?.copyChannel?.(secName, ch);
    });

    target.querySelector("#creatorPasteCh")?.addEventListener("click", () => {
      sty?.pasteChannel?.(secName, ch);
      render();
    });

    target.querySelector("#creatorClearBar")?.addEventListener("click", () => {
      sty?.clearChannel?.(secName, ch, state.bar);
      render();
    });

    target.querySelector("#creatorClearAllCh")?.addEventListener("click", () => {
      sty?.clearChannel?.(secName, ch);
      render();
    });

    target.querySelector("#creatorSaveStyle")?.addEventListener("click", async () => {
      if (!audio || !sty) return;
      await audio.saveStyleDocumentWithBackup({
        name: sty.styleName,
        tempo: host.getAppState().tempo,
        currentSection: secName,
        patterns: cloneObj(sty.patterns),
        channelPrograms: cloneObj(sty.channelPrograms),
        channelBanks: cloneObj(sty.channelBanks)
      });
      render();
    });

    target.querySelector("#creatorExportSty")?.addEventListener("click", () => {
      if (!sty) return;
      const blob = sty.exportStyBlob(host.getAppState().tempo);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(sty.styleName || "estilo").toLowerCase().replace(/[^a-z0-9]+/gi, "_")}.sty`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    target.querySelector("#creatorDrumWavInput")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file) {
        await loadWavForPiece(state.selectedDrumPieceNote, file);
      }
    });

    target.querySelectorAll("[data-select-row-note]").forEach((lbl) => {
      lbl.addEventListener("click", () => {
        const n = Number(lbl.dataset.selectRowNote);
        state.selectedNote = n;
        state.selectedDrumPieceNote = n;
        triggerPreviewSound(ch, n);
        render();
      });
    });

    const gridScrollEl = target.querySelector(".daw-grid-scroll");
    if (gridScrollEl) {
      gridScrollEl.addEventListener("click", (e) => {
        const cell = e.target.closest?.(".seq-cell");
        if (!cell) return;
        const stepIdx = Number(cell.dataset.step);
        const noteNum = Number(cell.dataset.note);
        toggleOrSetStepNote(secName, ch, stepIdx, noteNum);
      });
    }
  }

  window.StyleCreatorApp = {
    mount(hostApi) {
      host = hostApi;
      ensureOverlayElement();
    },
    isActive() {
      return state.active;
    },
    getBarStepsCount(barIndex) {
      return state.tripletBars?.[Number(barIndex)] ? 12 : 16;
    },
    getBarsCount() {
      return state.barsCount;
    },
    getChannel() {
      return state.channel;
    },
    enter() {
      syncFullscreen(true);
      render();
    },
    exit() {
      syncFullscreen(false);
    },
    render,
    updatePlayhead,
    handleLiveKeyDown,
    playCustomDrumBuffer
  };
})();
