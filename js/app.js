(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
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

  const STYLE_EDIT_CHANNELS = [11, 12, 13, 14, 15, 16];

  const CHORD_INTERVALS = {
    C: [0, 4, 7],
    Dm: [2, 5, 9],
    Em: [4, 7, 11],
    F: [5, 9, 12],
    G: [7, 11, 14],
    Am: [9, 12, 16],
    Bdim: [11, 14, 17],
    Db: [1, 5, 8]
  };

  const DRUM_PIECES = [
    { note: 36, name: "Kick 1" },
    { note: 35, name: "Kick 2" },
    { note: 38, name: "Snare" },
    { note: 40, name: "Snare Tight" },
    { note: 37, name: "Side Stick" },
    { note: 42, name: "HH Closed" },
    { note: 46, name: "HH Open" },
    { note: 49, name: "Crash 1" },
    { note: 51, name: "Ride 1" },
    { note: 48, name: "Tom Hi" },
    { note: 45, name: "Tom Mid" },
    { note: 41, name: "Tom Low" },
    { note: 56, name: "Cowbell" },
    { note: 60, name: "Bongo Hi" },
    { note: 62, name: "Conga Hi" },
    { note: 64, name: "Conga Low" }
  ];

  const UI_PREFS_STORAGE_KEY = "psr_sx_ui_prefs_v1";

  const clamp = (val, min, max, fallback = min) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  const cloneObj = (obj) => {
    if (typeof structuredClone === "function") {
      try {
        return structuredClone(obj);
      } catch (_) {}
    }
    return JSON.parse(JSON.stringify(obj));
  };

  // =========================================================================
  // INSTANCIAS DE SOPORTE POR DOMINIO
  // =========================================================================
  const audio = typeof window.AudioEngine === "function" ? new window.AudioEngine() : null;
  const sty = typeof window.StyEngine === "function" ? new window.StyEngine() : null;
  const samples =
    window.sampleSupport ||
    (typeof window.SampleSupport === "function" ? new window.SampleSupport(audio) : null);

  if (audio) window.audioEngine = audio;
  if (sty) window.styEngine = sty;
  if (samples && audio && typeof samples.attachAudio === "function") {
    samples.attachAudio(audio);
  }

  /**
   * Delegación de canales de estilo (11-16) hacia StyEngine.
   */
  const styleSupport = {
    isStyleChannel(ch) {
      return sty?.isStyleChannel ? sty.isStyleChannel(ch) : STYLE_EDIT_CHANNELS.includes(Number(ch));
    },

    getChannelEdit(ch) {
      return sty?.getChannelEditConfig?.(ch) || {
        octaveShift: 0,
        volume: 0.9,
        pan: 0,
        transposeEnable: true,
        eq: { low: 0, mid: 0, high: 0 }
      };
    },

    setChannelEdit(ch, patch = {}) {
      return sty?.updateChannelEditConfig?.(ch, patch, audio) || null;
    },

    setStyleChannelEq(ch, band, dbValue) {
      sty?.setChannelEq?.(ch, band, dbValue, audio);
    },

    resetChannelEdit(ch) {
      sty?.resetChannelEditConfig?.(ch, audio);
    },

    transformNote(ch, baseNote, globalTranspose, chordSymbol) {
      const cfg = this.getChannelEdit(ch);
      const octDelta = (cfg.octaveShift || 0) * 12;
      const transDelta = cfg.transposeEnable !== false ? globalTranspose : 0;
      const raw = Math.round(clamp(Number(baseNote) + octDelta + transDelta, 0, 127, 60));
      return typeof sty?.transposeNote === "function" ? sty.transposeNote(raw, chordSymbol) : raw;
    }
  };

  const state = {
    isPlaying: false,
    tempo: sty?.tempo || 100,
    transpose: 0,
    currentSection: sty?.currentSection || "MAIN A",
    queuedSection: null,
    currentChord: sty?.currentChord || "C",
    acmp: true,
    autoFill: true,
    syncStart: true,
    syncStop: false,
    partR1: true,
    partR2: false,
    partLeft: true,
    leftHold: false,
    harmony: false,

    activeTab: "main",
    currentStep: 0,
    beatIndex: 0,
    timerId: null,
    lastTickTime: 0,
    accumulatorMs: 0,
    tapTimes: [],

    bankCount: 15,
    currentBankIndex: 0,
    activePadSlot: 0,
    activeOtsSlot: 0,
    editingBankIndex: null,
    bankNames: Array.from({ length: 15 }, (_, i) => `B${String(i + 1).padStart(2, "0")} • XP-10 / N364`),
    bankSlots: Array.from({ length: 15 }, (_, bIdx) =>
      Array.from({ length: 4 }, (__, pIdx) => ({
        title: `MEM ${bIdx + 1}-${pIdx + 1}`,
        sub: pIdx === 0 ? "Accordion / Brass" : pIdx === 1 ? "Strings / Lead" : pIdx === 2 ? "Guitar / Pad" : "Synth / Bell",
        program: [21, 48, 25, 80][pIdx % 4],
        sampleUid: ""
      }))
    ),

    creatorChannel: 10,
    creatorBar: 0,
    creatorBarsCount: 2,
    creatorTripletBars: {},
    creatorDeleteOneMode: false,
    creatorLiveRec: false,
    creatorSelectedNote: 36,
    selectedDrumPieceNote: 36,
    showStyleChEditor: false,
    styleEditorChannel: 11,
    showSampleEditor: false,
    editingSampleLayerId: null,

    soundFolder: "GM / XG",
    soundSearch: "",
    targetSoundChannel: 1,

    startKeyNote: 36,
    splitPointNote: 55,
    activeKeys: new Map(),
    heldLeftNotes: new Set(),
    activeLeftZoneCount: 0,
    pitchBendSemis: 0,
    modWheelAmount: 0,

    midiAccess: null,
    midiInputsCount: 0,
    midiLearnActive: false,
    midiLearnChannel: 10,
    midiLearnSlot: 0,
    midiLastNote: null
  };

  let lastPlayheadCell = null;

  function getGmOptionsList() {
    const mapObj = window.GM_XG_MAP || {};
    const list = [];
    for (let p = 0; p < 128; p++) {
      const info = mapObj[p];
      const name = info?.name || `Program ${p}`;
      list.push({
        program: p,
        name,
        family: info?.family || "GM/XG",
        short: info?.short || name,
        label: `${String(p + 1).padStart(3, "0")} • ${name}`
      });
    }
    return list;
  }

  function getGmName(program) {
    const p = Math.round(clamp(program, 0, 127, 0));
    return window.GM_XG_MAP?.[p]?.name || `Program ${p}`;
  }

  function formatNoteName(midiNote) {
    if (typeof window.formatYamahaKeyName === "function") {
      return window.formatYamahaKeyName(midiNote);
    }
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const n = Math.round(clamp(midiNote, 0, 127, 60));
    return `${names[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
  }

  function persistUiPreferences() {
    try {
      const payload = {
        tempo: state.tempo,
        transpose: state.transpose,
        currentSection: state.currentSection,
        currentChord: state.currentChord,
        acmp: state.acmp,
        autoFill: state.autoFill,
        syncStart: state.syncStart,
        syncStop: state.syncStop,
        partR1: state.partR1,
        partR2: state.partR2,
        partLeft: state.partLeft,
        leftHold: state.leftHold,
        harmony: state.harmony,
        activeTab: state.activeTab,
        currentBankIndex: state.currentBankIndex,
        activePadSlot: state.activePadSlot,
        activeOtsSlot: state.activeOtsSlot,
        bankNames: state.bankNames,
        bankSlots: state.bankSlots,
        creatorChannel: state.creatorChannel,
        creatorBar: state.creatorBar,
        creatorBarsCount: state.creatorBarsCount,
        creatorTripletBars: state.creatorTripletBars,
        creatorSelectedNote: state.creatorSelectedNote,
        selectedDrumPieceNote: state.selectedDrumPieceNote,
        styleEditorChannel: state.styleEditorChannel,
        targetSoundChannel: state.targetSoundChannel,
        splitPointNote: state.splitPointNote
      };
      window.localStorage?.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {}
  }

  function restoreUiPreferences() {
    try {
      const raw = window.localStorage?.getItem(UI_PREFS_STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (!p || typeof p !== "object") return;

      if (typeof p.tempo === "number") state.tempo = Math.round(clamp(p.tempo, 40, 280, 100));
      if (typeof p.transpose === "number") state.transpose = Math.round(clamp(p.transpose, -12, 12, 0));
      if (typeof p.currentSection === "string" && SECTIONS.includes(p.currentSection)) {
        state.currentSection = p.currentSection;
      }
      if (typeof p.currentChord === "string" && CHORD_INTERVALS[p.currentChord]) {
        state.currentChord = p.currentChord;
      }
      ["acmp", "autoFill", "syncStart", "syncStop", "partR1", "partR2", "partLeft", "leftHold", "harmony"].forEach((k) => {
        if (typeof p[k] === "boolean") state[k] = p[k];
      });
      if (typeof p.activeTab === "string") state.activeTab = p.activeTab;
      if (typeof p.currentBankIndex === "number") state.currentBankIndex = Math.round(clamp(p.currentBankIndex, 0, 14, 0));
      if (typeof p.activePadSlot === "number") state.activePadSlot = Math.round(clamp(p.activePadSlot, 0, 3, 0));
      if (typeof p.activeOtsSlot === "number") state.activeOtsSlot = Math.round(clamp(p.activeOtsSlot, 0, 3, 0));
      if (Array.isArray(p.bankNames) && p.bankNames.length === 15) state.bankNames = p.bankNames;
      if (Array.isArray(p.bankSlots) && p.bankSlots.length === 15) state.bankSlots = p.bankSlots;
      if (typeof p.creatorChannel === "number") state.creatorChannel = p.creatorChannel;
      if (typeof p.creatorBar === "number") state.creatorBar = Math.max(0, p.creatorBar);
      if (typeof p.creatorBarsCount === "number") state.creatorBarsCount = Math.round(clamp(p.creatorBarsCount, 1, 8, 2));
      if (p.creatorTripletBars && typeof p.creatorTripletBars === "object") state.creatorTripletBars = p.creatorTripletBars;
      if (typeof p.creatorSelectedNote === "number") state.creatorSelectedNote = p.creatorSelectedNote;
      if (typeof p.selectedDrumPieceNote === "number") state.selectedDrumPieceNote = p.selectedDrumPieceNote;
      if (typeof p.styleEditorChannel === "number" && styleSupport.isStyleChannel(p.styleEditorChannel)) {
        state.styleEditorChannel = p.styleEditorChannel;
      }
      if (typeof p.targetSoundChannel === "number") state.targetSoundChannel = p.targetSoundChannel;
      if (typeof p.splitPointNote === "number") state.splitPointNote = p.splitPointNote;
    } catch (_) {}
  }

  function getBarStepsCount(barIndex) {
    return state.creatorTripletBars?.[Number(barIndex)] ? 12 : 16;
  }

  function getTotalSectionSteps(sectionName = state.currentSection) {
    const secPatterns = sty?.patterns?.[sectionName];
    if (!secPatterns) return Math.max(16, state.creatorBarsCount * 16);
    return Math.max(
      16,
      ...Object.values(secPatterns).map((arr) => (Array.isArray(arr) ? arr.length : 0))
    );
  }

  function getBarIndexFromStep(stepIndex) {
    let rem = Math.max(0, Math.floor(Number(stepIndex) || 0));
    let bar = 0;
    while (bar < 16) {
      const len = getBarStepsCount(bar);
      if (rem < len) return { bar, offsetInBar: rem, barLen: len };
      rem -= len;
      bar++;
    }
    return { bar: 0, offsetInBar: rem % 16, barLen: 16 };
  }

  function getStepIntervalMs(stepIndex = state.currentStep) {
    const { barLen } = getBarIndexFromStep(stepIndex);
    const subdivisionsPerBeat = barLen === 12 ? 3 : 4;
    const msPerBeat = 60000 / Math.max(40, Math.min(280, Number(state.tempo) || 100));
    return msPerBeat / subdivisionsPerBeat;
  }

  function getChordMidiNotes(chordSymbol = state.currentChord, baseRoot = 48) {
    const intervals = CHORD_INTERVALS[chordSymbol] || CHORD_INTERVALS.C;
    const root = clamp(baseRoot + state.transpose, 24, 96, 48);
    return intervals.map((semi) => clamp(root + semi, 0, 127, 60));
  }

  function playStepEvents(stepIndex) {
    if (!audio || !sty) return;
    const secPatterns = sty.patterns?.[state.currentSection];
    if (!secPatterns) return;

    const stepDurationSec = Math.max(0.08, (getStepIntervalMs(stepIndex) / 1000) * 0.85);

    [10, 9].forEach((ch) => {
      const arr = secPatterns[ch];
      const notes = Array.isArray(arr) ? arr[stepIndex % arr.length] : null;
      if (!Array.isArray(notes) || !notes.length) return;
      notes.forEach((n) => {
        audio.playDrum(Number(n), ch === 10 ? 98 : 84, ch);
      });
    });

    if (!state.acmp) return;

    const bassArr = secPatterns[11];
    const bassNotes = Array.isArray(bassArr) ? bassArr[stepIndex % bassArr.length] : null;
    if (Array.isArray(bassNotes) && bassNotes.length) {
      const bassCfg = styleSupport.getChannelEdit(11);
      const bassVel = Math.round(clamp(92 * (bassCfg.volume ?? 0.9), 1, 127, 92));
      bassNotes.forEach((n) => {
        const transformed = styleSupport.transformNote(11, n, state.transpose, state.currentChord);
        const clampedBass = clamp(transformed, 28, 60, 36);
        audio.playSynthInstrument(
          audio.getChannelProgram(11, sty.channelPrograms?.[11] ?? 33),
          clampedBass,
          stepDurationSec * 1.1,
          bassVel,
          "accompaniment",
          11
        );
      });
    }

    const chordVoicing = getChordMidiNotes(state.currentChord, 48);
    [12, 13, 14, 15, 16].forEach((ch, idx) => {
      const arr = secPatterns[ch];
      const notes = Array.isArray(arr) ? arr[stepIndex % arr.length] : null;
      if (!Array.isArray(notes) || !notes.length) return;
      const prog = audio.getChannelProgram(ch, sty.channelPrograms?.[ch] ?? 0);
      const cfg = styleSupport.getChannelEdit(ch);
      const octDelta = (cfg.octaveShift || 0) * 12;
      const baseVel = ch === 14 ? 76 : 82;
      const vel = Math.round(clamp(baseVel * (cfg.volume ?? 0.9), 1, 127, baseVel));

      notes.forEach((rawNote, nIdx) => {
        const chordTone = chordVoicing[(idx + nIdx) % chordVoicing.length];
        const finalNote = clamp(chordTone + ((Number(rawNote) % 12) - 4) + octDelta, 36, 96, chordTone);
        audio.playSynthInstrument(prog, finalNote, stepDurationSec, vel, "accompaniment", ch);
      });
    });
  }

  function updateBeatLeds(beatIdx) {
    const dots = document.querySelectorAll(".beat-leds .beat-dot");
    dots.forEach((dot, idx) => {
      dot.classList.remove("on", "on-first");
      if (state.isPlaying && idx === beatIdx % dots.length) {
        dot.classList.add(idx === 0 ? "on-first" : "on");
      }
    });
  }

  function updateCreatorPlayhead(stepIndex) {
    if (state.activeTab !== "creator") return;
    if (lastPlayheadCell) {
      lastPlayheadCell.classList.remove("step-playhead");
      lastPlayheadCell = null;
    }
    const nextCell = document.querySelector(`.seq-cell[data-step="${stepIndex}"]`);
    if (nextCell) {
      nextCell.classList.add("step-playhead");
      lastPlayheadCell = nextCell;
    }
  }

  function toggleSingleStepCellVisual(stepIdx, noteNum, activeNow) {
    const cell = document.querySelector(`.seq-cell[data-step="${stepIdx}"][data-note="${noteNum}"]`);
    cell?.classList.toggle("has-note", activeNow);
  }

  function advanceSequencerTick() {
    if (!state.isPlaying) return;
    const totalSteps = getTotalSectionSteps(state.currentSection);
    const safeStep = ((state.currentStep % totalSteps) + totalSteps) % totalSteps;

    const { offsetInBar, barLen } = getBarIndexFromStep(safeStep);
    const stepsPerBeat = barLen / 4;
    const beatPos = Math.floor(offsetInBar / stepsPerBeat) % 4;
    state.beatIndex = beatPos;

    updateBeatLeds(beatPos);
    playStepEvents(safeStep);
    updateCreatorPlayhead(safeStep);

    const nextStep = safeStep + 1;
    const wrappedBar = nextStep % barLen === 0;

    if (wrappedBar && state.queuedSection) {
      const nextSec = state.queuedSection;
      state.queuedSection = null;
      setActiveSection(nextSec, { immediate: true, fromQueue: true });
      state.currentStep = 0;
      return;
    }

    state.currentStep = nextStep >= totalSteps ? 0 : nextStep;
  }

  function startPlayback() {
    if (!audio) return;
    audio.ensureContext();
    if (state.isPlaying) return;
    state.isPlaying = true;
    state.lastTickTime = performance.now();
    state.accumulatorMs = getStepIntervalMs(state.currentStep);
    syncTransportButtons();

    const loop = (now) => {
      if (!state.isPlaying) return;
      const dt = Math.max(0, now - state.lastTickTime);
      state.lastTickTime = now;
      state.accumulatorMs += dt;

      let guard = 0;
      while (state.accumulatorMs >= getStepIntervalMs(state.currentStep) && guard < 4) {
        state.accumulatorMs -= getStepIntervalMs(state.currentStep);
        advanceSequencerTick();
        guard++;
      }

      state.timerId = window.requestAnimationFrame(loop);
    };

    advanceSequencerTick();
    state.accumulatorMs = 0;
    state.timerId = window.requestAnimationFrame(loop);
  }

  function stopPlayback() {
    state.isPlaying = false;
    state.queuedSection = null;
    if (state.timerId) {
      window.cancelAnimationFrame(state.timerId);
      state.timerId = null;
    }
    state.currentStep = 0;
    state.beatIndex = 0;
    updateBeatLeds(0);
    if (lastPlayheadCell) {
      lastPlayheadCell.classList.remove("step-playhead");
      lastPlayheadCell = null;
    }
    if (!state.leftHold) {
      state.heldLeftNotes.clear();
      audio?.allNotesOff?.();
    }
    syncTransportButtons();
  }

  function toggleStartStop() {
    if (state.isPlaying) stopPlayback();
    else startPlayback();
  }

  function setActiveSection(sectionName, opts = {}) {
    if (!SECTIONS.includes(sectionName)) return;
    if (state.isPlaying && state.autoFill && !opts.immediate && sectionName !== "FILL A" && sectionName !== state.currentSection) {
      state.queuedSection = sectionName;
      updateLcdHeader();
      return;
    }
    state.currentSection = sectionName;
    sty?.setSection?.(sectionName, audio);
    if (!opts.fromQueue) state.currentStep = 0;
    persistUiPreferences();
    syncSectionButtons();
    updateLcdHeader();
    if (state.activeTab === "creator") renderActiveTab();
  }

  function setActiveChord(chordSymbol, opts = {}) {
    if (!CHORD_INTERVALS[chordSymbol]) return;
    state.currentChord = chordSymbol;
    sty?.setChord?.(chordSymbol);
    persistUiPreferences();
    syncChordButtons();
    updateLcdHeader();

    if (opts.preview !== false && audio && state.acmp) {
      const notes = getChordMidiNotes(chordSymbol, 48);
      notes.forEach((n, i) => {
        audio.playSynthInstrument(
          audio.getChannelProgram(13, sty?.channelPrograms?.[13] ?? 0),
          n,
          0.35,
          72 - i * 4,
          "accompaniment",
          13
        );
      });
    }

    if (!state.isPlaying && state.syncStart && opts.fromKey) {
      startPlayback();
    }
  }

  function getCurrentBankSlots() {
    return state.bankSlots[state.currentBankIndex] || [];
  }

  function applySlotToEngine(slotIdx, options = {}) {
    const idx = Math.round(clamp(slotIdx, 0, 3, 0));
    state.activePadSlot = idx;
    state.activeOtsSlot = idx;
    const slot = getCurrentBankSlots()[idx];
    if (!slot || !audio) return;

    const prog = Math.round(clamp(slot.program ?? 0, 0, 127, 0));
    if (state.partR1) {
      audio.selectGmXgProgram(prog, "r1", { persist: false });
      if (slot.sampleUid) {
        if (slot.sampleUid.startsWith("chwav:")) {
          const wavId = slot.sampleUid.split(":")[1];
          const wav = (audio.channelWavSamples || []).find((w) => w.id === wavId);
          if (wav) {
            audio.assignChannelSample(1, {
              type: "wav",
              wavId: wav.id,
              name: wav.name,
              rootKey: wav.rootKey ?? 60,
              label: `[WAV] ${wav.name}`
            });
          }
        } else if (slot.sampleUid.startsWith("sf2:")) {
          const [, bankId, pIdx] = slot.sampleUid.split(":");
          const bank = (audio.sf2Banks || []).find((b) => b.id === bankId);
          const preset = bank?.presets?.[Number(pIdx)];
          if (bank && preset) {
            audio.activateSf2Bank(bank.id, true);
            audio.sf2Assignments.r1 = Number(pIdx);
            audio.assignChannelSample(1, {
              type: "sf2",
              bankId: bank.id,
              presetIndex: Number(pIdx),
              label: `[SF2] ${bank.name} - ${preset.name}`
            });
          }
        }
      } else {
        audio.clearChannelSample(1);
      }
    }

    if (!options.silent && !audio.otsSilentOnAssign) {
      audio.playNote(60 + state.transpose, 0.35, 0.8, prog, "r1");
    }

    persistUiPreferences();
    syncOtsAndPadButtons();
    updateLcdHeader();
  }

  function triggerPadSlot(slotIdx) {
    const idx = Math.round(clamp(slotIdx, 0, 3, 0));
    state.activePadSlot = idx;
    if (!audio) return;
    audio.ensureContext();

    const layers = samples?.getPadLayers?.(idx) || [];
    if (layers.length > 0) {
      audio.triggerMultiSamplePad(idx, 60 + state.transpose, 100);
      syncOtsAndPadButtons();
      return;
    }

    if (audio.padBuffers?.[idx]) {
      const src = audio.ctx.createBufferSource();
      src.buffer = audio.padBuffers[idx];
      src.connect(audio.leadGain || audio.masterGain);
      src.start();
      audio.trackDrumSource?.(src);
      syncOtsAndPadButtons();
      return;
    }

    const slot = getCurrentBankSlots()[idx];
    const prog = slot?.program ?? 21;
    audio.playNote(60 + state.transpose, 0.4, 0.85, prog, "r1");
    syncOtsAndPadButtons();
  }

  function stopPadAndAudio() {
    state.activeKeys.clear();
    state.heldLeftNotes.clear();
    state.activeLeftZoneCount = 0;
    document.querySelectorAll("#keyboard .key-white.active, #keyboard .key-black.active").forEach((el) => {
      el.classList.remove("active");
    });
    audio?.stopSong?.();
    audio?.allNotesOff?.();
  }

  async function deleteSavedStyleDocument(docId) {
    if (!docId || !audio) return;
    if (audio.styleDocuments && Object.prototype.hasOwnProperty.call(audio.styleDocuments, docId)) {
      delete audio.styleDocuments[docId];
    }
    if (Array.isArray(audio.savedStyles)) {
      audio.savedStyles = audio.savedStyles.filter((item) => item?.id !== docId);
    }
    if (audio.activeStyleId === docId) {
      audio.activeStyleId = null;
    }
    updateLcdHeader();
  }

  function renderKeyboard() {
    const kbEl = document.getElementById("keyboard");
    if (!kbEl) return;
    kbEl.innerHTML = "";

    const totalKeys = 61;
    const isBlack = (n) => [1, 3, 6, 8, 10].includes(((n % 12) + 12) % 12);

    const whiteNotes = [];
    for (let i = 0; i < totalKeys; i++) {
      const note = state.startKeyNote + i;
      if (!isBlack(note)) whiteNotes.push(note);
    }

    const whiteCount = whiteNotes.length || 36;
    const whiteWidthPct = 100 / whiteCount;
    let whiteSeenBeforeCurrent = 0;

    for (let i = 0; i < totalKeys; i++) {
      const note = state.startKeyNote + i;
      const black = isBlack(note);

      if (!black) {
        const keyEl = document.createElement("button");
        keyEl.type = "button";
        keyEl.className = "key-white" + (note < state.splitPointNote ? " split-zone" : "");
        keyEl.dataset.note = String(note);
        if (note % 12 === 0 || i === 0) {
          keyEl.textContent = formatNoteName(note);
        }
        bindKeyPointerEvents(keyEl, note);
        kbEl.appendChild(keyEl);
        whiteSeenBeforeCurrent++;
      } else {
        const keyEl = document.createElement("button");
        keyEl.type = "button";
        keyEl.className = "key-black" + (note < state.splitPointNote ? " split-zone" : "");
        keyEl.dataset.note = String(note);
        const leftPct = whiteSeenBeforeCurrent * whiteWidthPct - 0.875;
        keyEl.style.left = `${leftPct}%`;
        bindKeyPointerEvents(keyEl, note);
        kbEl.appendChild(keyEl);
      }
    }
  }

  function bindKeyPointerEvents(el, midiNote) {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const token = `ptr:${e.pointerId}`;
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch (_) {}
      handleKeyDown(midiNote, 100, token);
    });

    const release = (e) => {
      const token = `ptr:${e.pointerId}`;
      handleKeyUp(midiNote, token);
    };

    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("lostpointercapture", release);
  }

  function handleKeyDown(rawNote, velocity = 100, token = null) {
    if (!audio) return;
    audio.ensureContext();

    const bendOffset = Math.round(state.pitchBendSemis);
    const note = Math.round(clamp(Number(rawNote) + state.transpose + bendOffset, 0, 127, 60));
    const voiceKey = token || `note:${rawNote}`;

    if (state.activeKeys.has(voiceKey)) {
      handleKeyUp(rawNote, voiceKey);
    }

    state.activeKeys.set(voiceKey, {
      rawNote: Number(rawNote),
      note,
      isLeft: rawNote < state.splitPointNote
    });

    const keyEl = document.querySelector(`#keyboard [data-note="${rawNote}"]`);
    keyEl?.classList.add("active");

    if (state.activeTab === "creator" && state.creatorLiveRec && state.isPlaying) {
      const totalSteps = getTotalSectionSteps(state.currentSection);
      const qStep = audio.quantizeStepIndex(state.currentStep, totalSteps);
      sty?.recordLiveNote(state.currentSection, state.creatorChannel, qStep, note);
      if (state.creatorChannel === 10 || state.creatorChannel === 9) {
        audio.play61KeyDrum(rawNote, velocity, state.creatorChannel);
      } else {
        audio.noteOn(state.creatorChannel, note, velocity, null, "accompaniment", `rec:${voiceKey}`);
      }
      toggleSingleStepCellVisual(qStep, note, true);
      return;
    }

    if (state.activeTab === "creator" && (state.creatorChannel === 10 || state.creatorChannel === 9)) {
      audio.play61KeyDrum(rawNote, velocity, state.creatorChannel);
      return;
    }

    if (rawNote < state.splitPointNote) {
      state.activeLeftZoneCount++;
      if (state.acmp) {
        const pitchClass = ((note % 12) + 12) % 12;
        const rootMap = { 0: "C", 1: "Db", 2: "Dm", 4: "Em", 5: "F", 7: "G", 9: "Am", 11: "Bdim" };
        if (rootMap[pitchClass]) {
          setActiveChord(rootMap[pitchClass], { preview: false, fromKey: true });
        }
      }
      if (state.partLeft) {
        if (state.leftHold) state.heldLeftNotes.add(note);
        audio.noteOn(3, note, velocity, audio.getChannelProgram(3), "accompaniment", `left:${voiceKey}`);
      }
      return;
    }

    const modBoost = Math.round(state.modWheelAmount * 14);
    if (state.partR1) {
      audio.noteOn(1, note, clamp(velocity + modBoost, 1, 127, velocity), audio.getChannelProgram(1), "lead", `r1:${voiceKey}`);
      if (state.harmony) {
        audio.noteOn(1, clamp(note + 4, 0, 127, 64), Math.round(velocity * 0.72), audio.getChannelProgram(1), "lead", `harm3:${voiceKey}`);
        audio.noteOn(1, clamp(note + 7, 0, 127, 67), Math.round(velocity * 0.68), audio.getChannelProgram(1), "lead", `harm5:${voiceKey}`);
      }
    }
    if (state.partR2) {
      audio.noteOn(2, note, Math.round(velocity * 0.8), audio.getChannelProgram(2), "lead", `r2:${voiceKey}`);
    }
  }

  function handleKeyUp(rawNote, token = null) {
    const voiceKey = token || `note:${rawNote}`;
    const entry = state.activeKeys.get(voiceKey);
    const effectiveRawNote = entry?.rawNote ?? Number(rawNote);
    const note = entry?.note ?? Math.round(clamp(effectiveRawNote + state.transpose, 0, 127, 60));

    state.activeKeys.delete(voiceKey);

    const stillPressedOnRaw = Array.from(state.activeKeys.values()).some((v) => v.rawNote === effectiveRawNote);
    if (!stillPressedOnRaw) {
      const keyEl = document.querySelector(`#keyboard [data-note="${effectiveRawNote}"]`);
      keyEl?.classList.remove("active");
    }

    if (effectiveRawNote < state.splitPointNote) {
      state.activeLeftZoneCount = Math.max(0, state.activeLeftZoneCount - 1);
      if (state.syncStop && state.isPlaying && state.activeLeftZoneCount === 0 && !state.leftHold) {
        stopPlayback();
      }
      if (!state.leftHold) {
        audio?.noteOff(3, note, `left:${voiceKey}`);
      }
      return;
    }

    audio?.noteOff(1, note, `r1:${voiceKey}`);
    if (state.harmony) {
      audio?.noteOff(1, clamp(note + 4, 0, 127, 64), `harm3:${voiceKey}`);
      audio?.noteOff(1, clamp(note + 7, 0, 127, 67), `harm5:${voiceKey}`);
    }
    if (state.partR2) {
      audio?.noteOff(2, note, `r2:${voiceKey}`);
    }
  }

  function initJoystick() {
    const pad = document.getElementById("joystickPad");
    const stick = document.getElementById("joystickStick");
    if (!pad || !stick) return;

    const resetStick = () => {
      stick.style.left = "50%";
      stick.style.top = "50%";
      state.pitchBendSemis = 0;
      state.modWheelAmount = 0;
      if (audio?.filterNode && audio?.ctx) {
        audio.filterNode.frequency.setTargetAtTime(16000, audio.ctx.currentTime, 0.03);
      }
    };

    const updateFromEvent = (e) => {
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = Math.max(12, rect.width * 0.36);
      const dx = clamp((e.clientX - cx) / maxR, -1, 1, 0);
      const dy = clamp((e.clientY - cy) / maxR, -1, 1, 0);

      stick.style.left = `${50 + dx * 32}%`;
      stick.style.top = `${50 + dy * 32}%`;
      state.pitchBendSemis = dx * 2;
      state.modWheelAmount = clamp(-dy, 0, 1, 0);

      if (audio?.filterNode && audio?.ctx) {
        const cutoff = clamp(1200 + state.modWheelAmount * 14000, 400, 18000, 12000);
        audio.filterNode.frequency.setTargetAtTime(cutoff, audio.ctx.currentTime, 0.025);
      }
    };

    pad.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try {
        pad.setPointerCapture?.(e.pointerId);
      } catch (_) {}
      updateFromEvent(e);
    });
    pad.addEventListener("pointermove", (e) => {
      if (e.buttons || pad.hasPointerCapture?.(e.pointerId)) {
        updateFromEvent(e);
      }
    });
    pad.addEventListener("pointerup", resetStick);
    pad.addEventListener("pointercancel", resetStick);
    pad.addEventListener("lostpointercapture", resetStick);
  }

  async function initWebMidi() {
    const statusEl = document.getElementById("midiStatus");
    if (typeof navigator === "undefined" || typeof navigator.requestMIDIAccess !== "function") {
      if (statusEl) statusEl.textContent = "MIDI: N/A";
      return;
    }

    try {
      const access = await navigator.requestMIDIAccess();
      state.midiAccess = access;

      const bindInputs = () => {
        const inputs = Array.from(access.inputs.values());
        state.midiInputsCount = inputs.length;
        if (statusEl) {
          statusEl.textContent = inputs.length > 0 ? `MIDI: ${inputs.length} IN` : "MIDI: Ready";
        }
        inputs.forEach((input) => {
          input.onmidimessage = onMidiMessage;
        });
      };

      bindInputs();
      access.onstatechange = bindInputs;
    } catch (_) {
      if (statusEl) statusEl.textContent = "MIDI: Blocked";
    }
  }

  function onMidiMessage(ev) {
    const [status, data1 = 0, data2 = 0] = ev.data || [];
    const cmd = status & 0xf0;
    const ch = (status & 0x0f) + 1;

    if (cmd === 0x90 && data2 > 0) {
      state.midiLastNote = data1;
      if (state.midiLearnActive) {
        state.midiLearnActive = false;
        sty?.setChannelKeyNote(state.midiLearnChannel, state.midiLearnSlot, data1, audio);
        renderActiveTab();
        return;
      }
      if ((ch === 10 || ch === 9) && data1 >= 36 && data1 <= 48 && state.activeTab === "creator") {
        audio?.play61KeyDrum(data1, data2, ch);
        return;
      }
      handleKeyDown(data1, data2, `midi:${ch}:${data1}`);
    } else if (cmd === 0x80 || (cmd === 0x90 && data2 === 0)) {
      handleKeyUp(data1, `midi:${ch}:${data1}`);
    }
  }

  function updateLcdHeader() {
    const chordEl = document.getElementById("chordDisplay");
    const styleNameEl = document.getElementById("lcdStyleName");
    const secBadgeEl = document.getElementById("lcdSectionBadge");
    const otsScreenEl = document.getElementById("otsBankScreen");

    if (chordEl) chordEl.textContent = state.currentChord;
    if (styleNameEl) {
      const baseTitle = sty?.styleName || "Estilo Base C";
      styleNameEl.textContent = `${baseTitle} • ${state.bankNames[state.currentBankIndex] || ""}`;
    }
    if (secBadgeEl) {
      const bars = Math.max(1, Math.round(getTotalSectionSteps(state.currentSection) / 16));
      const queueTxt = state.queuedSection ? ` → ${state.queuedSection}` : "";
      secBadgeEl.textContent = `${state.currentSection} (${bars}B)${queueTxt}`;
    }
    if (otsScreenEl) {
      const slot = getCurrentBankSlots()[state.activeOtsSlot];
      const slotLabel = slot?.title || `OTS ${state.activeOtsSlot + 1}`;
      otsScreenEl.textContent = `${state.bankNames[state.currentBankIndex]} • ${slotLabel}`;
    }
  }

  function syncTransportButtons() {
    const startBtn = document.getElementById("btnStartStop");
    const tempoInput = document.getElementById("inputTempo");
    const transVal = document.getElementById("transposeVal");

    startBtn?.classList.toggle("active", state.isPlaying);
    if (tempoInput && document.activeElement !== tempoInput) {
      tempoInput.value = String(state.tempo);
    }
    if (transVal) {
      transVal.textContent = state.transpose > 0 ? `+${state.transpose}` : String(state.transpose);
    }
  }

  function syncSectionButtons() {
    document.querySelectorAll(".style-sec[data-section]").forEach((btn) => {
      const sec = btn.getAttribute("data-section");
      btn.classList.toggle("active", sec === state.currentSection || sec === state.queuedSection);
    });
  }

  function syncChordButtons() {
    document.querySelectorAll(".chord-btn[data-chord]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-chord") === state.currentChord);
    });
  }

  function syncToggleButtons() {
    document.getElementById("btnAcmp")?.classList.toggle("active", state.acmp);
    document.getElementById("btnAutoFill")?.classList.toggle("active", state.autoFill);
    document.getElementById("btnSyncStart")?.classList.toggle("active", state.syncStart);
    document.getElementById("btnSyncStop")?.classList.toggle("active", state.syncStop);

    document.getElementById("btnPartR1")?.classList.toggle("active", state.partR1);
    document.getElementById("btnPartR2")?.classList.toggle("active", state.partR2);
    document.getElementById("btnPartLeft")?.classList.toggle("active", state.partLeft);
    document.getElementById("btnLeftHold")?.classList.toggle("active", state.leftHold);
    document.getElementById("btnHarmony")?.classList.toggle("active", state.harmony);
  }

  function syncOtsAndPadButtons() {
    document.querySelectorAll(".ots-btn[data-ots]").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-ots"));
      btn.classList.toggle("active", idx === state.activeOtsSlot);
    });
    document.querySelectorAll(".pad-btn[data-pad]").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-pad"));
      btn.classList.toggle("active", idx === state.activePadSlot);
    });
  }

  function syncCreatorFullscreen() {
    const shell = document.querySelector(".workstation-shell");
    const isFull = Boolean(sty?.creatorFullScreen) && state.activeTab === "creator";
    shell?.classList.toggle("creator-fullscreen", isFull);
  }

  function setActiveTab(tabName) {
    state.activeTab = tabName || "main";
    document.querySelectorAll(".tft-tab[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === state.activeTab);
    });
    syncCreatorFullscreen();
    persistUiPreferences();
    renderActiveTab();
  }

  function renderActiveTab() {
    const container = document.getElementById("tabContent");
    if (!container) return;
    lastPlayheadCell = null;
    syncCreatorFullscreen();

    switch (state.activeTab) {
      case "mixer":
        renderMixerTab(container);
        break;
      case "sounds":
        renderSoundsTab(container);
        break;
      case "files":
        renderFilesTab(container);
        break;
      case "creator":
        renderCreatorTab(container);
        break;
      case "latency":
        renderLatencyTab(container);
        break;
      case "main":
      default:
        renderHomeTab(container);
        break;
    }
  }

  function renderHomeTab(container) {
    const slots = getCurrentBankSlots();
    const gmList = getGmOptionsList();
    const editingSlot = state.editingBankIndex !== null ? slots[state.editingBankIndex] : null;
    const activePadLayers = samples?.getPadLayers?.(state.activePadSlot) || [];
    const editingLayer = activePadLayers.find((l) => l.id === state.editingSampleLayerId) || null;
    const savedStyles = audio?.listSavedStyles?.() || [];
    const libraryItems = samples?.getLibrary?.() || [];

    container.innerHTML = `
      <div class="tft-fixed-col">
        <div class="tft-bank-bar">
          <div class="tft-inline-group">
            <span class="tft-bank-label">BANK (1-15):</span>
            <select id="homeBankSelect" class="tft-select-sm">
              ${state.bankNames.map((bName, i) => `<option value="${i}" ${i === state.currentBankIndex ? "selected" : ""}>${bName}</option>`).join("")}
            </select>
            <button type="button" id="homeBankPrev" class="hw-btn small">◀</button>
            <button type="button" id="homeBankNext" class="hw-btn small">▶</button>
          </div>
          <div class="tft-bank-actions">
            <button type="button" id="homeRenameBank" class="hw-btn small">RENOMBRAR</button>
            <button type="button" id="homeExportStyle" class="hw-btn small">EXPORT .STY</button>
          </div>
        </div>

        <div class="tft-pads-grid">
          ${slots.map((slot, idx) => `
            <div class="tft-pad-card ${idx === state.activePadSlot ? "is-editing" : ""}">
              <button type="button" class="tft-pad-info" data-home-apply-slot="${idx}">
                <div class="tft-pad-title">${slot.title}</div>
                <div class="tft-pad-sub">${slot.sub || getGmName(slot.program)}</div>
              </button>
              <div class="tft-pad-actions">
                <button type="button" class="hw-btn small" data-home-trigger-pad="${idx}">PAD</button>
                <button type="button" class="hw-btn small" data-home-edit-slot="${idx}">EDIT</button>
              </div>
            </div>
          `).join("")}
        </div>

        ${editingSlot ? `
          <div class="tft-bank-editor">
            <div class="tft-quick-head">
              <span>EDITANDO SLOT ${state.editingBankIndex + 1} (${state.bankNames[state.currentBankIndex]})</span>
              <button type="button" id="homeCloseSlotEdit" class="hw-btn small">✕</button>
            </div>
            <div class="tft-inline-group">
              <input type="text" id="homeSlotTitleInput" class="tft-search-input" value="${editingSlot.title}" placeholder="Nombre del slot" />
              <select id="homeSlotProgSelect" class="tft-select">
                ${gmList.map((g) => `<option value="${g.program}" ${g.program === editingSlot.program ? "selected" : ""}>${g.label}</option>`).join("")}
              </select>
              <button type="button" id="homeSaveSlotEdit" class="hw-btn small led-blue active">GUARDAR</button>
            </div>
          </div>
        ` : ""}

        <div class="sx-home-grid">
          <div class="sx-tile">
            <div class="sx-tile-header">
              <span>ESTILO ACTIVO (.STY)</span>
              <span class="tft-bpm">${state.tempo} BPM</span>
            </div>
            <div class="tft-style-row">
              <select id="homeStylePresetSelect" class="tft-select">
                ${(sty?.library || []).map((item) => `
                  <option value="${item.id}" ${item.id === sty?.activePresetId ? "selected" : ""}>${item.name} (${item.bpm} BPM)</option>
                `).join("")}
                ${savedStyles.map((doc) => `
                  <option value="doc:${doc.id}" ${doc.id === audio?.activeStyleId ? "selected" : ""}>[SAVED] ${doc.name}</option>
                `).join("")}
              </select>
              <button type="button" id="homeDeleteSavedStyle" class="hw-btn small led-red" title="Borrar estilo guardado seleccionado">BORRAR</button>
              <label class="file-chip">
                CARGAR .STY
                <input type="file" id="homeLoadStyInput" accept=".sty,.json,application/json,application/octet-stream" />
              </label>
            </div>
            <div class="sx-tile-sub">${sty?.styleName || "Estilo Base C"} • ${state.currentSection}</div>
          </div>

          <div class="sx-tile">
            <div class="sx-tile-header">
              <span>SAMPLES / EDITOR PAD ${state.activePadSlot + 1}</span>
              <span class="tft-tag">${activePadLayers.length}/3 CAPAS</span>
            </div>
            <div class="tft-inline-group">
              <select id="homePadSampleSelect" class="tft-select">
                <option value="">-- Seleccionar sample / SF2 / WAV --</option>
                ${libraryItems.map((s) => `<option value="${s.uid}">${s.name}</option>`).join("")}
              </select>
              <button type="button" id="homeAddPadLayer" class="hw-btn small">+ CAPA</button>
            </div>
            <div class="tft-btn-row">
              ${activePadLayers.map((l) => `
                <button type="button" class="hw-btn small ${l.mute ? "" : "active"}" data-toggle-pad-layer="${l.id}">
                  ${l.name} ${l.mute ? "(M)" : ""}
                </button>
                <button type="button" class="hw-btn small ${state.editingSampleLayerId === l.id ? "active led-blue" : ""}" data-edit-sample-layer="${l.id}">
                  EDIT SAMPLE
                </button>
              `).join("")}
            </div>
            ${editingLayer ? `
              <div class="tft-inline-group">
                <span class="tft-row-label">PITCH: ${editingLayer.pitchSemis ?? 0}</span>
                <input type="range" id="sampleLayerPitch" min="-12" max="12" step="1" value="${editingLayer.pitchSemis ?? 0}" />
                <span class="tft-row-label">VOL: ${Math.round((editingLayer.volume ?? 0.85) * 100)}%</span>
                <input type="range" id="sampleLayerVol" min="0" max="1.2" step="0.05" value="${editingLayer.volume ?? 0.85}" />
              </div>
            ` : ""}
          </div>
        </div>
      </div>
    `;

    container.querySelector("#homeBankSelect")?.addEventListener("change", (e) => {
      state.currentBankIndex = Math.round(clamp(e.target.value, 0, 14, 0));
      state.editingBankIndex = null;
      persistUiPreferences();
      updateLcdHeader();
      renderHomeTab(container);
    });
    container.querySelector("#homeBankPrev")?.addEventListener("click", () => {
      state.currentBankIndex = (state.currentBankIndex + 14) % 15;
      state.editingBankIndex = null;
      persistUiPreferences();
      updateLcdHeader();
      renderHomeTab(container);
    });
    container.querySelector("#homeBankNext")?.addEventListener("click", () => {
      state.currentBankIndex = (state.currentBankIndex + 1) % 15;
      state.editingBankIndex = null;
      persistUiPreferences();
      updateLcdHeader();
      renderHomeTab(container);
    });
    container.querySelector("#homeRenameBank")?.addEventListener("click", () => {
      const nextName = window.prompt("Nombre del banco:", state.bankNames[state.currentBankIndex]);
      if (nextName && nextName.trim()) {
        state.bankNames[state.currentBankIndex] = nextName.trim();
        persistUiPreferences();
        updateLcdHeader();
        renderHomeTab(container);
      }
    });

    container.querySelectorAll("[data-home-apply-slot]").forEach((btn) => {
      btn.addEventListener("click", () => applySlotToEngine(Number(btn.dataset.homeApplySlot)));
    });
    container.querySelectorAll("[data-home-trigger-pad]").forEach((btn) => {
      btn.addEventListener("click", () => triggerPadSlot(Number(btn.dataset.homeTriggerPad)));
    });
    container.querySelectorAll("[data-home-edit-slot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.editingBankIndex = Number(btn.dataset.homeEditSlot);
        renderHomeTab(container);
      });
    });

    container.querySelector("#homeCloseSlotEdit")?.addEventListener("click", () => {
      state.editingBankIndex = null;
      renderHomeTab(container);
    });
    container.querySelector("#homeSaveSlotEdit")?.addEventListener("click", () => {
      if (state.editingBankIndex === null) return;
      const titleVal = container.querySelector("#homeSlotTitleInput")?.value?.trim();
      const progVal = Number(container.querySelector("#homeSlotProgSelect")?.value ?? 0);
      const slot = getCurrentBankSlots()[state.editingBankIndex];
      if (slot) {
        slot.title = titleVal || slot.title;
        slot.program = progVal;
        slot.sub = getGmName(progVal);
      }
      state.editingBankIndex = null;
      persistUiPreferences();
      renderHomeTab(container);
    });

    container.querySelector("#homeStylePresetSelect")?.addEventListener("change", async (e) => {
      const val = e.target.value;
      if (val.startsWith("doc:")) {
        const docId = val.slice(4);
        const rec = audio?.styleDocuments?.[docId];
        if (rec) {
          const restored = await audio.restoreStyleBackupBundle(rec);
          sty?.applyParsedStyleData(restored || rec.document || rec, audio);
          state.tempo = sty?.tempo || state.tempo;
          syncTransportButtons();
          updateLcdHeader();
          renderHomeTab(container);
        }
      } else if (sty) {
        const picked = sty.selectLibraryStyle(val, audio);
        if (picked) {
          state.tempo = sty.tempo;
          syncTransportButtons();
          updateLcdHeader();
          renderHomeTab(container);
        }
      }
    });

    container.querySelector("#homeDeleteSavedStyle")?.addEventListener("click", async () => {
      const sel = container.querySelector("#homeStylePresetSelect");
      const val = sel?.value || "";
      if (!val.startsWith("doc:")) {
        window.alert("Selecciona un estilo [SAVED] para borrarlo.");
        return;
      }
      await deleteSavedStyleDocument(val.slice(4));
      renderHomeTab(container);
    });

    container.querySelector("#homeLoadStyInput")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !sty) return;
      await sty.loadStyFile(file, audio);
      state.tempo = sty.tempo;
      syncTransportButtons();
      updateLcdHeader();
      renderHomeTab(container);
    });

    container.querySelector("#homeExportStyle")?.addEventListener("click", () => {
      if (!sty) return;
      const blob = sty.exportStyBlob(state.tempo);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(sty.styleName || "estilo").toLowerCase().replace(/[^a-z0-9]+/gi, "_")}.sty`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    container.querySelector("#homeAddPadLayer")?.addEventListener("click", () => {
      const selUid = container.querySelector("#homePadSampleSelect")?.value;
      if (!selUid || !samples) return;
      const libItem = samples.getLibrary().find((s) => s.uid === selUid);
      if (!libItem) return;
      samples.addSampleToPad(state.activePadSlot, {
        uid: libItem.uid,
        sourceType: libItem.kind,
        wavId: libItem.wavId || "",
        bankId: libItem.bankId || "",
        presetIndex: libItem.presetIndex ?? -1,
        name: libItem.name,
        volume: 0.85,
        pitchSemis: 0,
        mute: false
      });
      renderHomeTab(container);
    });

    container.querySelectorAll("[data-toggle-pad-layer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const layerId = btn.dataset.togglePadLayer;
        const layers = samples?.getPadLayers?.(state.activePadSlot) || [];
        const found = layers.find((l) => l.id === layerId);
        if (found) {
          samples.updatePadLayer(state.activePadSlot, layerId, { mute: !found.mute });
          renderHomeTab(container);
        }
      });
    });

    container.querySelectorAll("[data-edit-sample-layer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const layerId = btn.dataset.editSampleLayer;
        state.editingSampleLayerId = state.editingSampleLayerId === layerId ? null : layerId;
        renderHomeTab(container);
      });
    });

    container.querySelector("#sampleLayerPitch")?.addEventListener("input", (e) => {
      if (!editingLayer || !samples) return;
      samples.updatePadLayer(state.activePadSlot, editingLayer.id, { pitchSemis: Number(e.target.value) });
    });

    container.querySelector("#sampleLayerVol")?.addEventListener("input", (e) => {
      if (!editingLayer || !samples) return;
      samples.updatePadLayer(state.activePadSlot, editingLayer.id, { volume: Number(e.target.value) });
    });
  }

  function renderMixerTab(container) {
    const buses = [
      { key: "master", label: "MASTER", val: audio?.masterVolume ?? 0.85 },
      { key: "drums", label: "DRUMS", val: audio?.drumVolume ?? 0.92 },
      { key: "accompaniment", label: "ACMP", val: audio?.accompanimentVolume ?? 0.78 },
      { key: "lead", label: "LEAD", val: audio?.leadVolume ?? 0.88 },
      { key: "reverb", label: "REVERB", val: audio?.reverbAmount ?? 0.22 },
      { key: "delay", label: "DELAY", val: audio?.delayAmount ?? 0.14 }
    ];

    container.innerHTML = `
      <div class="tft-scroll-col">
        <div class="mixer-grid">
          ${buses.map((b) => `
            <div class="mixer-strip">
              <span class="mixer-ch-name">${b.label}</span>
              <input type="range" min="0" max="1.2" step="0.02" value="${b.val}" data-mixer-bus="${b.key}" />
              <span class="mixer-val" data-mixer-val="${b.key}">${Math.round(b.val * 100)}%</span>
            </div>
          `).join("")}
        </div>
      </div>
    `;

    container.querySelectorAll("[data-mixer-bus]").forEach((slider) => {
      slider.addEventListener("input", (e) => {
        const busKey = e.target.dataset.mixerBus;
        const numVal = Number(e.target.value);
        const valLabel = container.querySelector(`[data-mixer-val="${busKey}"]`);
        if (valLabel) valLabel.textContent = `${Math.round(numVal * 100)}%`;
        audio?.setChannelVolumes({ [busKey]: numVal });
      });
    });
  }

  function renderSoundsTab(container) {
    const gmList = getGmOptionsList();
    const search = state.soundSearch.trim().toLowerCase();
    const currentAssign = audio?.getChannelSample?.(state.targetSoundChannel);
    const currentProg = audio?.getChannelProgram?.(state.targetSoundChannel) ?? 0;

    let rows = [];
    if (state.soundFolder === "GM / XG") {
      rows = gmList
        .filter((g) => !search || g.name.toLowerCase().includes(search) || String(g.program).includes(search))
        .map((g) => ({
          id: `gm:${g.program}`,
          title: g.name,
          sub: `${g.family} • GM #${g.program + 1}`,
          onPreview: () => audio?.playSynthInstrument(g.program, 60 + state.transpose, 0.35, 95, "lead", state.targetSoundChannel),
          onAssign: () => {
            audio?.setChannelGmXgProgram(state.targetSoundChannel, g.program, { clearSample: true });
            renderSoundsTab(container);
          }
        }));
    } else if (state.soundFolder === "WAV / SF2") {
      (audio?.sf2Banks || []).forEach((bank) => {
        (bank.presets || []).forEach((preset, pIdx) => {
          const label = `[SF2] ${bank.name} - ${preset.name}`;
          if (search && !label.toLowerCase().includes(search)) return;
          rows.push({
            id: `sf2:${bank.id}:${pIdx}`,
            title: label,
            sub: `Bank ${preset.bank} / Prog ${preset.program}`,
            onPreview: () => {
              audio?.activateSf2Bank(bank.id, true);
              audio?.playSf2Preset(pIdx, 60 + state.transpose, 0.4, 0.85, "lead");
            },
            onAssign: () => {
              audio?.activateSf2Bank(bank.id, true);
              audio?.assignChannelSample(state.targetSoundChannel, {
                type: "sf2",
                bankId: bank.id,
                presetIndex: pIdx,
                label
              });
              renderSoundsTab(container);
            }
          });
        });
      });

      (audio?.channelWavSamples || []).forEach((wav) => {
        const label = `[WAV] ${wav.name}`;
        if (search && !label.toLowerCase().includes(search)) return;
        rows.push({
          id: `wav:${wav.id}`,
          title: label,
          sub: `Root C${Math.floor((wav.rootKey ?? 60) / 12) - 1} (${wav.rootKey ?? 60})`,
          onPreview: () => audio?.playSampleLibraryItem(`chwav:${wav.id}`, 60 + state.transpose, 0.4, 0.85),
          onAssign: () => {
            audio?.assignChannelSample(state.targetSoundChannel, {
              type: "wav",
              wavId: wav.id,
              name: wav.name,
              rootKey: wav.rootKey ?? 60,
              label
            });
            renderSoundsTab(container);
          }
        });
      });
    }

    container.innerHTML = `
      <div class="tft-fixed-col">
        <div class="tft-pad-bar">
          <div class="tft-inline-group">
            <span class="tft-row-label">CANAL:</span>
            <select id="soundTargetChSelect" class="tft-select-sm">
              ${Array.from({ length: 16 }, (_, i) => i + 1).map((ch) => `
                <option value="${ch}" ${ch === state.targetSoundChannel ? "selected" : ""}>CH ${ch}</option>
              `).join("")}
            </select>
            <label class="file-chip">
              + WAV CH${state.targetSoundChannel}
              <input type="file" id="soundUploadWavInput" accept="audio/*" />
            </label>
          </div>
          <div class="tft-pad-current">
            ACTIVO: <strong>${currentAssign?.label || `${String(currentProg + 1).padStart(3, "0")} • ${getGmName(currentProg)}`}</strong>
          </div>
        </div>

        <div class="tft-sounds-split">
          <div class="tft-folder-col">
            ${["GM / XG", "WAV / SF2"].map((fName) => `
              <button type="button" class="hw-btn small tft-folder-btn ${state.soundFolder === fName ? "active led-blue" : ""}" data-sound-folder="${fName}">
                ${fName}
              </button>
            `).join("")}
          </div>

          <div class="tft-sound-list-col">
            <input type="text" id="soundSearchInput" class="tft-search-input" value="${state.soundSearch}" placeholder="Buscar voz, preset SF2 o WAV..." />
            <div class="tft-sound-list">
              ${rows.length ? rows.slice(0, 60).map((r, i) => `
                <div class="tft-sound-row">
                  <div class="tft-sound-meta">
                    <div class="tft-sound-name">${r.title}</div>
                    <div class="tft-sound-sub">${r.sub}</div>
                  </div>
                  <div class="tft-sound-actions">
                    <button type="button" class="hw-btn small" data-sound-preview="${i}">▶</button>
                    <button type="button" class="hw-btn small led-blue active" data-sound-assign="${i}">ASIGNAR</button>
                  </div>
                </div>
              `).join("") : `<div class="tft-lib-sub">Sin resultados para el filtro actual.</div>`}
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector("#soundTargetChSelect")?.addEventListener("change", (e) => {
      state.targetSoundChannel = Number(e.target.value);
      persistUiPreferences();
      renderSoundsTab(container);
    });

    container.querySelectorAll("[data-sound-folder]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.soundFolder = btn.dataset.soundFolder;
        renderSoundsTab(container);
      });
    });

    container.querySelector("#soundSearchInput")?.addEventListener("input", (e) => {
      state.soundSearch = e.target.value;
      renderSoundsTab(container);
    });

    container.querySelector("#soundUploadWavInput")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      await samples?.loadChannelWavFile?.(state.targetSoundChannel, file, 60);
      renderSoundsTab(container);
    });

    rows.slice(0, 60).forEach((r, i) => {
      container.querySelector(`[data-sound-preview="${i}"]`)?.addEventListener("click", r.onPreview);
      container.querySelector(`[data-sound-assign="${i}"]`)?.addEventListener("click", r.onAssign);
    });
  }

  function renderFilesTab(container) {
    const sf2Banks = audio?.sf2Banks || [];
    const savedStyles = audio?.listSavedStyles?.() || [];

    container.innerHTML = `
      <div class="tft-scroll-col">
        <div class="tft-load-bar">
          <label class="file-chip">
            CARGAR .SF2
            <input type="file" id="filesUploadSf2" accept=".sf2" />
          </label>
          <label class="file-chip">
            CARGAR PAD WAV ${state.activePadSlot + 1}
            <input type="file" id="filesUploadPad" accept="audio/*" />
          </label>
          <label class="file-chip">
            CARGAR CANCIÓN
            <input type="file" id="filesUploadSong" accept="audio/*" />
          </label>
          <label class="file-chip">
            IMPORTAR RESPALDO
            <input type="file" id="filesImportBackup" accept=".sty,.json,application/json,application/octet-stream" />
          </label>
        </div>

        <div class="sx-home-grid">
          <div class="sx-tile">
            <div class="sx-tile-header">
              <span>SOUNDFONTS (.SF2)</span>
              <span class="tft-tag">${sf2Banks.length} BANCOS</span>
            </div>
            <div class="tft-lib-list">
              ${sf2Banks.length ? sf2Banks.map((b) => `
                <div class="tft-lib-row ${b.id === audio?.activeSf2BankId ? "is-active" : ""}">
                  <div class="tft-lib-info">
                    <div class="tft-lib-title">${b.name}</div>
                    <div class="tft-lib-sub">${b.sizeMB} MB • ${(b.presets || []).length} presets</div>
                  </div>
                  <button type="button" class="hw-btn small ${b.id === audio?.activeSf2BankId ? "active led-blue" : ""}" data-activate-sf2="${b.id}">
                    ${b.id === audio?.activeSf2BankId ? "ACTIVO" : "ACTIVAR"}
                  </button>
                </div>
              `).join("") : `<div class="tft-lib-sub">No hay archivos .SF2 cargados.</div>`}
            </div>
          </div>

          <div class="sx-tile">
            <div class="sx-tile-header">
              <span>ESTILOS GUARDADOS</span>
              <span class="tft-tag">${savedStyles.length}</span>
            </div>
            <div class="tft-lib-list">
              ${savedStyles.length ? savedStyles.map((doc) => `
                <div class="tft-lib-row ${doc.id === audio?.activeStyleId ? "is-active" : ""}">
                  <div class="tft-lib-info">
                    <div class="tft-lib-title">${doc.name}</div>
                    <div class="tft-lib-sub">${doc.tempo || 100} BPM • ${doc.timeSignature || "4/4"}</div>
                  </div>
                  <div class="tft-inline-group">
                    <button type="button" class="hw-btn small" data-restore-style-doc="${doc.id}">CARGAR</button>
                    <button type="button" class="hw-btn small led-red" data-delete-style-doc="${doc.id}">BORRAR</button>
                  </div>
                </div>
              `).join("") : `<div class="tft-lib-sub">Aún no hay estilos guardados en memoria.</div>`}
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector("#filesUploadSf2")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file && audio) {
        await audio.loadSf2File(file, 1);
        renderFilesTab(container);
      }
    });

    container.querySelector("#filesUploadPad")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file && audio) {
        await audio.loadAudioFile(file, "pad", state.activePadSlot);
        renderFilesTab(container);
      }
    });

    container.querySelector("#filesUploadSong")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file && audio) {
        await audio.loadAudioFile(file, "song", 0);
        renderFilesTab(container);
      }
    });

    container.querySelector("#filesImportBackup")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file && audio) {
        const restored = await audio.importStyleFile(file);
        if (restored && sty) {
          sty.applyParsedStyleData(restored, audio);
          state.tempo = sty.tempo;
          syncTransportButtons();
          updateLcdHeader();
        }
        renderFilesTab(container);
      }
    });

    container.querySelectorAll("[data-activate-sf2]").forEach((btn) => {
      btn.addEventListener("click", () => {
        audio?.activateSf2Bank(btn.dataset.activateSf2, true);
        renderFilesTab(container);
      });
    });

    container.querySelectorAll("[data-restore-style-doc]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const rec = audio?.styleDocuments?.[btn.dataset.restoreStyleDoc];
        if (rec && audio) {
          const restored = await audio.restoreStyleBackupBundle(rec);
          sty?.applyParsedStyleData(restored || rec.document || rec, audio);
          state.tempo = sty?.tempo || state.tempo;
          syncTransportButtons();
          updateLcdHeader();
          renderFilesTab(container);
        }
      });
    });

    container.querySelectorAll("[data-delete-style-doc]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await deleteSavedStyleDocument(btn.dataset.deleteStyleDoc);
        renderFilesTab(container);
      });
    });
  }

  function renderCreatorTab(container) {
    const secName = state.currentSection;
    const ch = state.creatorChannel;
    const isTriplet = Boolean(state.creatorTripletBars[state.creatorBar]);
    const barLen = isTriplet ? 12 : 16;
    const barStartStep = state.creatorBar * 16;
    const secArr = sty?._ensureChannelArray(secName, ch) || [];
    const qCfg = audio?.getQuantizeConfig?.() || { enabled: false, resolution: "1/8" };
    const isFullScreen = Boolean(sty?.creatorFullScreen);

    const styleCh = styleSupport.isStyleChannel(state.styleEditorChannel) ? state.styleEditorChannel : 11;
    const styleEditCfg = styleSupport.getChannelEdit(styleCh);
    const drumPieceCfg = samples?.getSpd20NoteConfig?.(state.selectedDrumPieceNote) || {
      gain: 1.0,
      tuneSemis: 0,
      mute: false
    };

    const rowNotes = ch === 10 || ch === 9
      ? DRUM_PIECES.map((p) => ({ note: p.note, label: p.name }))
      : [
          { note: state.creatorSelectedNote, label: formatNoteName(state.creatorSelectedNote) },
          { note: 60, label: "C4" },
          { note: 62, label: "D4" },
          { note: 64, label: "E4" },
          { note: 65, label: "F4" },
          { note: 67, label: "G4" },
          { note: 69, label: "A4" },
          { note: 72, label: "C5" }
        ];

    container.innerHTML = `
      <div class="tft-fixed-col">
        <div class="tft-toolbar-strip">
          <select id="creatorChSelect" class="tft-select-sm">
            ${CREATOR_CHANNELS.map((c) => `<option value="${c.ch}" ${c.ch === ch ? "selected" : ""}>${c.label}</option>`).join("")}
          </select>

          <button type="button" id="creatorBarPrev" class="hw-btn small">◀</button>
          <span class="tft-row-label">BAR ${state.creatorBar + 1}/${state.creatorBarsCount}</span>
          <button type="button" id="creatorBarNext" class="hw-btn small">▶</button>
          <button type="button" id="creatorAddBar" class="hw-btn small">+ BAR</button>

          <button type="button" id="creatorToggleTriplet" class="hw-btn small ${isTriplet ? "active led-amber" : ""}">3-TPL (${barLen})</button>
          <button type="button" id="creatorDeleteMode" class="hw-btn small ${state.creatorDeleteOneMode ? "active led-red" : ""}">BORRAR 1</button>
          <button type="button" id="creatorLiveRecBtn" class="hw-btn small ${state.creatorLiveRec ? "active led-red" : ""}">● REC</button>
          <button type="button" id="creatorQuantizeBtn" class="hw-btn small ${qCfg.enabled ? "active led-blue" : ""}">Q:${qCfg.resolution}</button>
          <button type="button" id="styleChEditorToggle" class="hw-btn small ${state.showStyleChEditor ? "active led-amber" : ""}">STYLE 11-16</button>
          <button type="button" id="sampleEditorToggle" class="hw-btn small ${state.showSampleEditor ? "active led-blue" : ""}">EDITOR SAMPLE</button>
          <button type="button" id="creatorFullScreenBtn" class="hw-btn small ${isFullScreen ? "active led-blue" : ""}">${isFullScreen ? "SALIR FULL" : "FULL"}</button>
        </div>

        <div class="tft-btn-row">
          <button type="button" id="creatorDupBar1" class="hw-btn small">DUP B1</button>
          <button type="button" id="creatorCopyCh" class="hw-btn small">COPIAR</button>
          <button type="button" id="creatorPasteCh" class="hw-btn small">PEGAR</button>
          <button type="button" id="creatorClearBar" class="hw-btn small">LIMPIAR BAR</button>
          <button type="button" id="creatorSaveStyle" class="hw-btn small led-blue active">GUARDAR</button>
          <label class="file-chip">
            + WAV PIEZA
            <input type="file" id="creatorDrumWavInput" accept="audio/*" />
          </label>
        </div>

        ${state.showStyleChEditor ? `
          <div class="tft-bank-editor">
            <div class="tft-inline-group">
              <span class="tft-row-label">SOPORTE STYLE CH:</span>
              <select id="styleEditorChSelect" class="tft-select-sm">
                ${STYLE_EDIT_CHANNELS.map((sc) => `<option value="${sc}" ${sc === styleCh ? "selected" : ""}>CH ${sc}</option>`).join("")}
              </select>
              <span class="tft-row-label">OCT: ${styleEditCfg.octaveShift > 0 ? `+${styleEditCfg.octaveShift}` : styleEditCfg.octaveShift}</span>
              <button type="button" id="styleChOctDown" class="hw-btn small">-</button>
              <button type="button" id="styleChOctUp" class="hw-btn small">+</button>
              <span class="tft-row-label">VOL: ${Math.round((styleEditCfg.volume ?? 0.9) * 100)}%</span>
              <input type="range" id="styleChVol" min="0" max="1.2" step="0.05" value="${styleEditCfg.volume ?? 0.9}" />
              <span class="tft-row-label">LOW (${styleEditCfg.eq?.low ?? 0}dB)</span>
              <input type="range" min="-12" max="12" step="0.5" value="${styleEditCfg.eq?.low ?? 0}" data-style-ch-eq="low" />
              <span class="tft-row-label">MID (${styleEditCfg.eq?.mid ?? 0}dB)</span>
              <input type="range" min="-12" max="12" step="0.5" value="${styleEditCfg.eq?.mid ?? 0}" data-style-ch-eq="mid" />
              <span class="tft-row-label">HIGH (${styleEditCfg.eq?.high ?? 0}dB)</span>
              <input type="range" min="-12" max="12" step="0.5" value="${styleEditCfg.eq?.high ?? 0}" data-style-ch-eq="high" />
              <button type="button" id="styleChReset" class="hw-btn small">RESET</button>
            </div>
          </div>
        ` : ""}

        ${state.showSampleEditor ? `
          <div class="tft-bank-editor">
            <div class="tft-inline-group">
              <span class="tft-row-label">EDITOR SAMPLE PIEZA ${state.selectedDrumPieceNote}:</span>
              <span class="tft-row-label">TUNE: ${drumPieceCfg.tuneSemis ?? 0}st</span>
              <input type="range" id="sampleDrumTune" min="-12" max="12" step="1" value="${drumPieceCfg.tuneSemis ?? 0}" />
              <span class="tft-row-label">GAIN: ${Math.round((drumPieceCfg.gain ?? 1) * 100)}%</span>
              <input type="range" id="sampleDrumGain" min="0" max="1.5" step="0.05" value="${drumPieceCfg.gain ?? 1}" />
              <button type="button" id="sampleDrumMute" class="hw-btn small ${drumPieceCfg.mute ? "active led-red" : ""}">${drumPieceCfg.mute ? "MUTE" : "ON"}</button>
            </div>
          </div>
        ` : ""}

        <div class="seq-grid-scroll">
          ${rowNotes.map((rInfo) => {
            const cellsHtml = Array.from({ length: barLen }, (_, idx) => {
              const globalStep = barStartStep + idx;
              const notesAtStep = secArr[globalStep] || [];
              const hasNote = Array.isArray(notesAtStep) && notesAtStep.includes(rInfo.note);
              const isBeat = isTriplet ? idx % 3 === 0 : idx % 4 === 0;
              const isPlayhead = state.isPlaying && state.currentStep === globalStep;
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
              <div class="seq-row">
                <div class="seq-row-label ${rInfo.note === state.selectedDrumPieceNote ? "active" : ""}" data-select-row-note="${rInfo.note}">${rInfo.label}</div>
                ${cellsHtml}
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;

    container.querySelector("#creatorChSelect")?.addEventListener("change", (e) => {
      const nextCh = Number(e.target.value);
      state.creatorChannel = nextCh;
      if (styleSupport.isStyleChannel(nextCh)) {
        state.styleEditorChannel = nextCh;
      }
      persistUiPreferences();
      renderCreatorTab(container);
    });

    container.querySelector("#creatorBarPrev")?.addEventListener("click", () => {
      state.creatorBar = (state.creatorBar + state.creatorBarsCount - 1) % state.creatorBarsCount;
      renderCreatorTab(container);
    });

    container.querySelector("#creatorBarNext")?.addEventListener("click", () => {
      state.creatorBar = (state.creatorBar + 1) % state.creatorBarsCount;
      renderCreatorTab(container);
    });

    container.querySelector("#creatorAddBar")?.addEventListener("click", () => {
      state.creatorBarsCount = Math.min(8, state.creatorBarsCount + 1);
      sty?.setSectionBars(secName, state.creatorBarsCount);
      persistUiPreferences();
      updateLcdHeader();
      renderCreatorTab(container);
    });

    container.querySelector("#creatorToggleTriplet")?.addEventListener("click", () => {
      state.creatorTripletBars[state.creatorBar] = !state.creatorTripletBars[state.creatorBar];
      persistUiPreferences();
      renderCreatorTab(container);
    });

    container.querySelector("#creatorDeleteMode")?.addEventListener("click", () => {
      state.creatorDeleteOneMode = !state.creatorDeleteOneMode;
      renderCreatorTab(container);
    });

    container.querySelector("#creatorLiveRecBtn")?.addEventListener("click", () => {
      state.creatorLiveRec = !state.creatorLiveRec;
      renderCreatorTab(container);
    });

    container.querySelector("#creatorQuantizeBtn")?.addEventListener("click", () => {
      const order = ["1/8", "1/16", "1/12", "1/4"];
      const nextRes = order[(order.indexOf(qCfg.resolution) + 1) % order.length];
      const nextEnabled = !qCfg.enabled ? true : nextRes !== "1/8";
      audio?.setQuantizeConfig({ enabled: nextEnabled, resolution: nextRes });
      renderCreatorTab(container);
    });

    container.querySelector("#styleChEditorToggle")?.addEventListener("click", () => {
      state.showStyleChEditor = !state.showStyleChEditor;
      if (state.showStyleChEditor && styleSupport.isStyleChannel(ch)) {
        state.styleEditorChannel = ch;
      }
      renderCreatorTab(container);
    });

    container.querySelector("#sampleEditorToggle")?.addEventListener("click", () => {
      state.showSampleEditor = !state.showSampleEditor;
      renderCreatorTab(container);
    });

    container.querySelector("#creatorFullScreenBtn")?.addEventListener("click", () => {
      if (sty) sty.setCreatorFullScreen(!sty.creatorFullScreen);
      syncCreatorFullscreen();
      renderCreatorTab(container);
    });

    // Soporte Style (canales 11-16)
    container.querySelector("#styleEditorChSelect")?.addEventListener("change", (e) => {
      state.styleEditorChannel = Number(e.target.value);
      persistUiPreferences();
      renderCreatorTab(container);
    });

    container.querySelector("#styleChOctDown")?.addEventListener("click", () => {
      styleSupport.setChannelEdit(styleCh, { octaveShift: (styleEditCfg.octaveShift || 0) - 1 });
      renderCreatorTab(container);
    });

    container.querySelector("#styleChOctUp")?.addEventListener("click", () => {
      styleSupport.setChannelEdit(styleCh, { octaveShift: (styleEditCfg.octaveShift || 0) + 1 });
      renderCreatorTab(container);
    });

    container.querySelector("#styleChVol")?.addEventListener("input", (e) => {
      styleSupport.setChannelEdit(styleCh, { volume: Number(e.target.value) });
    });

    container.querySelectorAll("[data-style-ch-eq]").forEach((slider) => {
      slider.addEventListener("input", (e) => {
        styleSupport.setStyleChannelEq(styleCh, e.target.dataset.styleChEq, Number(e.target.value));
      });
    });

    container.querySelector("#styleChReset")?.addEventListener("click", () => {
      styleSupport.resetChannelEdit(styleCh);
      renderCreatorTab(container);
    });

    // Editor propio de Samples
    container.querySelector("#sampleDrumTune")?.addEventListener("input", (e) => {
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { tuneSemis: Number(e.target.value) });
      samples?.setDrumWavParams?.(state.selectedDrumPieceNote, { pitchSemis: Number(e.target.value) });
    });

    container.querySelector("#sampleDrumGain")?.addEventListener("input", (e) => {
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { gain: Number(e.target.value) });
    });

    container.querySelector("#sampleDrumMute")?.addEventListener("click", () => {
      samples?.updateSpd20NoteConfig?.(state.selectedDrumPieceNote, { mute: !drumPieceCfg.mute });
      renderCreatorTab(container);
    });

    container.querySelector("#creatorDupBar1")?.addEventListener("click", () => {
      sty?.duplicateBar1ToAll(secName, ch);
      renderCreatorTab(container);
    });

    container.querySelector("#creatorCopyCh")?.addEventListener("click", () => {
      sty?.copyChannel(secName, ch);
    });

    container.querySelector("#creatorPasteCh")?.addEventListener("click", () => {
      sty?.pasteChannel(secName, ch);
      renderCreatorTab(container);
    });

    container.querySelector("#creatorClearBar")?.addEventListener("click", () => {
      sty?.clearChannel(secName, ch, state.creatorBar);
      renderCreatorTab(container);
    });

    container.querySelector("#creatorSaveStyle")?.addEventListener("click", async () => {
      if (!audio || !sty) return;
      await audio.saveStyleDocumentWithBackup({
        name: sty.styleName,
        tempo: state.tempo,
        currentSection: state.currentSection,
        patterns: cloneObj(sty.patterns),
        channelPrograms: cloneObj(sty.channelPrograms),
        channelBanks: cloneObj(sty.channelBanks)
      });
      renderCreatorTab(container);
    });

    container.querySelector("#creatorDrumWavInput")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file) {
        await samples?.loadDrumWavFile?.(state.selectedDrumPieceNote, file);
        renderCreatorTab(container);
      }
    });

    container.querySelectorAll("[data-select-row-note]").forEach((lbl) => {
      lbl.addEventListener("click", () => {
        const n = Number(lbl.dataset.selectRowNote);
        state.creatorSelectedNote = n;
        state.selectedDrumPieceNote = n;
        if (ch === 10 || ch === 9) audio?.playDrum(n, 100, ch);
        else audio?.playSynthInstrument(audio.getChannelProgram(ch, sty?.channelPrograms?.[ch] ?? 0), n, 0.25, 90, "accompaniment", ch);
        renderCreatorTab(container);
      });
    });

    container.querySelectorAll(".seq-cell").forEach((cell) => {
      cell.addEventListener("click", () => {
        const stepIdx = Number(cell.dataset.step);
        const noteNum = Number(cell.dataset.note);
        const arr = sty?._ensureChannelArray(secName, ch);
        if (!arr || !Array.isArray(arr[stepIdx])) return;

        if (state.creatorDeleteOneMode) {
          const pos = arr[stepIdx].indexOf(noteNum);
          if (pos >= 0) arr[stepIdx].splice(pos, 1);
        } else {
          sty?.toggleStepNote(secName, ch, stepIdx, noteNum);
        }

        const activeNow = arr[stepIdx].includes(noteNum);
        toggleSingleStepCellVisual(stepIdx, noteNum, activeNow);

        if (activeNow && audio) {
          if (ch === 10 || ch === 9) audio.playDrum(noteNum, 96, ch);
          else audio.playSynthInstrument(audio.getChannelProgram(ch, sty?.channelPrograms?.[ch] ?? 0), noteNum, 0.22, 88, "accompaniment", ch);
        }
      });
    });
  }

  function renderLatencyTab(container) {
    const metrics = audio?.getLatencyMetrics?.() || {
      sampleRate: 44100,
      outputMs: "5.8",
      totalWiredMs: "12",
      estimatedBluetoothMs: "120"
    };
    const bufSize = audio?.bufferSize || 256;

    container.innerHTML = `
      <div class="tft-scroll-col">
        <div class="sx-home-grid">
          <div class="sx-tile">
            <div class="sx-tile-header">
              <span>AUDIO ENGINE METRICS</span>
              <span class="tft-code">${metrics.outputMs} ms</span>
            </div>
            <div class="sx-tile-sub">Sample Rate: ${metrics.sampleRate} Hz</div>
            <div class="sx-tile-sub">Wired est.: ${metrics.totalWiredMs} ms • BT est.: ${metrics.estimatedBluetoothMs} ms</div>
            <div class="tft-inline-group">
              <span class="tft-row-label">BUFFER:</span>
              ${[128, 256, 512, 1024].map((sz) => `
                <button type="button" class="hw-btn small ${bufSize === sz ? "active led-blue" : ""}" data-buf-size="${sz}">${sz}</button>
              `).join("")}
            </div>
          </div>

          <div class="sx-tile">
            <div class="sx-tile-header">
              <span>MIDI & OCTAVE</span>
              <span class="tft-tag">${state.midiInputsCount} IN</span>
            </div>
            <div class="tft-inline-group">
              <button type="button" id="utilMidiOctDown" class="hw-btn small">OCT -</button>
              <span class="tft-row-label">SHIFT: ${sty?.midiOctaveShift ?? 0}</span>
              <button type="button" id="utilMidiOctUp" class="hw-btn small">OCT +</button>
              <button type="button" id="utilMidiLearn" class="hw-btn small ${state.midiLearnActive ? "active led-amber" : ""}">LEARN</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-buf-size]").forEach((btn) => {
      btn.addEventListener("click", () => {
        audio?.setBufferSize(Number(btn.dataset.bufSize));
        renderLatencyTab(container);
      });
    });

    container.querySelector("#utilMidiOctDown")?.addEventListener("click", () => {
      sty?.stepMidiOctave(-1, audio);
      renderLatencyTab(container);
    });

    container.querySelector("#utilMidiOctUp")?.addEventListener("click", () => {
      sty?.stepMidiOctave(1, audio);
      renderLatencyTab(container);
    });

    container.querySelector("#utilMidiLearn")?.addEventListener("click", () => {
      state.midiLearnActive = !state.midiLearnActive;
      renderLatencyTab(container);
    });
  }

  function bindMainControls() {
    document.getElementById("btnStartStop")?.addEventListener("click", toggleStartStop);

    document.getElementById("btnTapTempo")?.addEventListener("click", () => {
      const now = performance.now();
      state.tapTimes = state.tapTimes.filter((t) => now - t < 2500);
      state.tapTimes.push(now);
      if (state.tapTimes.length >= 2) {
        let sum = 0;
        for (let i = 1; i < state.tapTimes.length; i++) {
          sum += state.tapTimes[i] - state.tapTimes[i - 1];
        }
        const avgMs = sum / (state.tapTimes.length - 1);
        state.tempo = Math.round(clamp(60000 / avgMs, 40, 280, state.tempo));
        if (sty) sty.tempo = state.tempo;
        syncTransportButtons();
        updateLcdHeader();
        persistUiPreferences();
      }
    });

    const applyTempo = (newTempo) => {
      state.tempo = Math.round(clamp(newTempo, 40, 280, 100));
      if (sty) sty.tempo = state.tempo;
      syncTransportButtons();
      updateLcdHeader();
      persistUiPreferences();
    };

    document.getElementById("btnTempoDown")?.addEventListener("click", () => applyTempo(state.tempo - 1));
    document.getElementById("btnTempoUp")?.addEventListener("click", () => applyTempo(state.tempo + 1));
    document.getElementById("inputTempo")?.addEventListener("change", (e) => applyTempo(e.target.value));

    const applyTranspose = (delta) => {
      state.transpose = Math.round(clamp(state.transpose + delta, -12, 12, 0));
      syncTransportButtons();
      persistUiPreferences();
    };

    document.getElementById("btnTransDown")?.addEventListener("click", () => applyTranspose(-1));
    document.getElementById("btnTransUp")?.addEventListener("click", () => applyTranspose(1));

    document.getElementById("masterVolume")?.addEventListener("input", (e) => {
      audio?.setChannelVolumes({ master: Number(e.target.value) });
    });

    document.querySelectorAll(".tft-tab[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => setActiveTab(btn.getAttribute("data-tab")));
    });

    document.querySelectorAll(".style-sec[data-section]").forEach((btn) => {
      btn.addEventListener("click", () => setActiveSection(btn.getAttribute("data-section")));
    });

    const toggleMap = [
      ["btnAcmp", "acmp"],
      ["btnAutoFill", "autoFill"],
      ["btnSyncStart", "syncStart"],
      ["btnSyncStop", "syncStop"],
      ["btnPartR1", "partR1"],
      ["btnPartR2", "partR2"],
      ["btnPartLeft", "partLeft"],
      ["btnLeftHold", "leftHold"],
      ["btnHarmony", "harmony"]
    ];

    toggleMap.forEach(([id, prop]) => {
      document.getElementById(id)?.addEventListener("click", () => {
        state[prop] = !state[prop];
        if (prop === "leftHold" && !state.leftHold) {
          state.heldLeftNotes.clear();
          audio?.allNotesOff?.();
        }
        syncToggleButtons();
        persistUiPreferences();
      });
    });

    document.getElementById("btnOtsBankPrev")?.addEventListener("click", () => {
      state.currentBankIndex = (state.currentBankIndex + 14) % 15;
      updateLcdHeader();
      persistUiPreferences();
      if (state.activeTab === "main") renderActiveTab();
    });

    document.getElementById("btnOtsBankNext")?.addEventListener("click", () => {
      state.currentBankIndex = (state.currentBankIndex + 1) % 15;
      updateLcdHeader();
      persistUiPreferences();
      if (state.activeTab === "main") renderActiveTab();
    });

    document.querySelectorAll(".ots-btn[data-ots]").forEach((btn) => {
      btn.addEventListener("click", () => applySlotToEngine(Number(btn.getAttribute("data-ots"))));
    });

    document.querySelectorAll(".pad-btn[data-pad]").forEach((btn) => {
      btn.addEventListener("click", () => triggerPadSlot(Number(btn.getAttribute("data-pad"))));
    });

    document.getElementById("btnPadStop")?.addEventListener("click", stopPadAndAudio);

    document.querySelectorAll(".chord-btn[data-chord]").forEach((btn) => {
      btn.addEventListener("click", () => setActiveChord(btn.getAttribute("data-chord"), { preview: true }));
    });
  }

  async function initApp() {
    restoreUiPreferences();
    bindMainControls();
    initJoystick();
    renderKeyboard();
    initWebMidi();

    if (samples && audio && typeof samples.attachAudio === "function") {
      samples.attachAudio(audio);
      samples.refreshLibrary?.();
    }

    if (sty && audio) {
      sty.tempo = state.tempo;
      sty.currentSection = state.currentSection;
      sty.currentChord = state.currentChord;
      sty.syncToAudioEngine(audio);
    }

    syncTransportButtons();
    syncSectionButtons();
    syncChordButtons();
    syncToggleButtons();
    syncOtsAndPadButtons();
    updateLcdHeader();
    renderActiveTab();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initApp, { once: true });
  } else {
    initApp();
  }
})();
