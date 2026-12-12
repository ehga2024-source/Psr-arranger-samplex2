(function () {
  "use strict";

  const SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
  const STYLE_EDIT_CHANNELS = [11, 12, 13, 14, 15, 16];

  const CHORD_INTERVALS = {
    C: [0, 4, 7],
    D: [2, 6, 9],
    E: [4, 8, 11],
    F: [5, 9, 12],
    G: [7, 11, 14],
    A: [9, 13, 16],
    B: [11, 15, 18]
  };

  const PSR_BASS_MIN_NOTE = 28; // E1
  const PSR_BASS_MAX_NOTE = 55; // G3
  const PSR_BASS_DEFAULT_NOTE = 36; // C2

  const UI_PREFS_STORAGE_KEY = "psr_sx_ui_prefs_v1";

  const clamp = (val, min, max, fallback = min) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  function fitBassToRange(midiNote) {
    let n = Math.round(Number(midiNote));
    if (!Number.isFinite(n)) return PSR_BASS_DEFAULT_NOTE;
    while (n < PSR_BASS_MIN_NOTE) n += 12;
    while (n > PSR_BASS_MAX_NOTE) n -= 12;
    return clamp(n, PSR_BASS_MIN_NOTE, PSR_BASS_MAX_NOTE, PSR_BASS_DEFAULT_NOTE);
  }

  function resolveBassNote(rawNote, chordSymbol, globalTranspose, octDelta) {
    const noteNum = Number(rawNote);
    const baseNote = Number.isFinite(noteNum) ? Math.round(noteNum) : PSR_BASS_DEFAULT_NOTE;
    const fittedBase = fitBassToRange(baseNote);
    const chordRootSemi = CHORD_INTERVALS[chordSymbol]?.[0] ?? 0;
    const transSemi = Number(globalTranspose) || 0;
    const octSemi = (Number(octDelta) || 0) * 12;
    return fitBassToRange(fittedBase + chordRootSemi + transSemi + octSemi);
  }

  function getGuitarLogicNote(rawNote, ch, chordSymbol, globalTranspose, extraOctaves = 0, channelEditFn = null) {
    const cfg = typeof channelEditFn === "function" ? channelEditFn(ch) : { octaveShift: 0, transposeEnable: true };
    const chordRootSemi = CHORD_INTERVALS[chordSymbol]?.[0] ?? 0;
    const transDelta = cfg.transposeEnable !== false ? Number(globalTranspose) || 0 : 0;
    const octDelta = ((Number(cfg.octaveShift) || 0) + (Number(extraOctaves) || 0)) * 12;

    const noteNum = Number(rawNote);
    const baseNote = Number.isFinite(noteNum) ? noteNum : 48;
    const targetNote = baseNote + chordRootSemi + transDelta + octDelta;

    return clamp(targetNote, 0, 127, baseNote);
  }

  function createFallbackStyleEngine() {
    const sections = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "BREAK", "ENDING A"];
    const patterns = {};
    sections.forEach((sec) => {
      patterns[sec] = {};
      for (let ch = 9; ch <= 16; ch++) {
        patterns[sec][ch] = Array.from({ length: 32 }, () => []);
      }
    });

    return {
      styleName: "Estilo Base C",
      activePresetId: "base_c",
      tempo: 100,
      timeSignature: "4/4",
      currentSection: "MAIN A",
      currentChord: "C",
      midiOctaveShift: 0,
      creatorFullScreen: false,
      sectionBars: { "INTRO A": 2, "MAIN A": 2, "MAIN B": 2, "FILL A": 2, "BREAK": 2, "ENDING A": 2 },
      channelPrograms: { 9: 0, 10: 0, 11: 33, 12: 25, 13: 0, 14: 48, 15: 56, 16: 21 },
      channelBanks: {},
      patterns,
      library: [{ id: "base_c", name: "Estilo Base C", bpm: 100, chord: "C" }],
      isStyleChannel(ch) {
        return STYLE_EDIT_CHANNELS.includes(Number(ch));
      },
      getSectionBars(secName) {
        return this.sectionBars?.[secName] || 2;
      },
      setSectionBars(secName, bars) {
        this.sectionBars[secName] = Math.max(1, Math.min(8, Number(bars) || 2));
      },
      _ensureChannelArray(secName, ch) {
        if (!this.patterns[secName]) this.patterns[secName] = {};
        if (!Array.isArray(this.patterns[secName][ch])) {
          this.patterns[secName][ch] = Array.from({ length: 32 }, () => []);
        }
        return this.patterns[secName][ch];
      },
      setSection(secName) {
        if (sections.includes(secName)) this.currentSection = secName;
      },
      setChord(chordName) {
        if (Object.prototype.hasOwnProperty.call(CHORD_INTERVALS, chordName)) {
          this.currentChord = chordName;
        }
      },
      getChannelEditConfig() {
        return { octaveShift: 0, volume: 0.9, pan: 0, transposeEnable: true, eq: { low: 0, mid: 0, high: 0 } };
      },
      updateChannelEditConfig() {
        return this.getChannelEditConfig();
      },
      setChannelEq() {},
      resetChannelEditConfig() {},
      stepMidiOctave(delta) {
        this.midiOctaveShift = clamp((this.midiOctaveShift || 0) + Number(delta || 0), -3, 3, 0);
      },
      selectLibraryStyle(presetId) {
        const item = this.library.find((x) => x.id === presetId);
        if (!item) return null;
        this.activePresetId = item.id;
        this.styleName = item.name;
        this.tempo = item.bpm || 100;
        if (item.chord) this.currentChord = item.chord;
        return item;
      },
      applyParsedStyleData(parsed) {
        if (!parsed || typeof parsed !== "object") return;
        if (typeof parsed.name === "string" && parsed.name.trim()) this.styleName = parsed.name.trim();
        if (typeof parsed.tempo === "number") this.tempo = Math.round(clamp(parsed.tempo, 40, 280, 100));
        if (typeof parsed.currentSection === "string" && sections.includes(parsed.currentSection)) {
          this.currentSection = parsed.currentSection;
        }
        if (parsed.patterns && typeof parsed.patterns === "object") {
          this.patterns = JSON.parse(JSON.stringify(parsed.patterns));
        }
      },
      async loadStyFile(file) {
        if (!file) return null;
        const text = await file.text();
        try {
          const parsed = JSON.parse(text);
          this.applyParsedStyleData(parsed);
          return parsed;
        } catch (_) {
          this.styleName = file.name.replace(/\.[^.]+$/, "") || "Estilo Cargado";
          return null;
        }
      },
      exportStyBlob(bpm = 100) {
        return new Blob(
          [JSON.stringify({ name: this.styleName, tempo: bpm, patterns: this.patterns }, null, 2)],
          { type: "application/json" }
        );
      },
      syncToAudioEngine() {}
    };
  }

  let audio = null;
  try {
    audio = typeof window.AudioEngine === "function" ? new window.AudioEngine() : null;
  } catch (_) {
    audio = null;
  }

  let sty = null;
  try {
    sty = typeof window.StyEngine === "function" ? new window.StyEngine() : createFallbackStyleEngine();
  } catch (_) {
    sty = createFallbackStyleEngine();
  }

  const samples =
    window.sampleSupport ||
    (typeof window.SampleSupport === "function" ? new window.SampleSupport(audio) : null);

  function getCreatorApp() {
    return window.StyleCreatorApp || null;
  }

  if (audio) window.audioEngine = audio;
  if (sty) window.styEngine = sty;
  if (samples && audio && typeof samples.attachAudio === "function") {
    samples.attachAudio(audio);
  }

  function getChannelPatternSource(sectionName, ch, fallbackArr) {
    const app = getCreatorApp();
    const fromGetter = app?.getChannelPattern?.(sectionName, ch);
    if (Array.isArray(fromGetter)) return fromGetter;

    const fromProp = app?.patterns?.[sectionName]?.[ch];
    if (Array.isArray(fromProp)) return fromProp;

    const fromStateProp = app?.state?.patterns?.[sectionName]?.[ch];
    if (Array.isArray(fromStateProp)) return fromStateProp;

    return Array.isArray(fallbackArr) ? fallbackArr : null;
  }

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
    activeOtsSlot: 0,
    bankNames: Array.from({ length: 15 }, (_, i) => `B${String(i + 1).padStart(2, "0")} • XP-10 / N364`),
    bankSlots: Array.from({ length: 15 }, () =>
      Array.from({ length: 4 }, (__, pIdx) => ({
        title: `OTS ${pIdx + 1}`,
        sub: pIdx === 0 ? "Accordion / Brass" : pIdx === 1 ? "Strings / Lead" : pIdx === 2 ? "Guitar / Pad" : "Synth / Bell",
        program: [21, 48, 25, 80][pIdx % 4],
        sampleUid: ""
      }))
    ),

    soundFolder: "GM / XG",
    soundSearch: "",
    targetSoundChannel: 1,
    targetOtsSlot: 0,

    startKeyNote: 24,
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
        activeOtsSlot: state.activeOtsSlot,
        targetOtsSlot: state.targetOtsSlot,
        bankNames: state.bankNames,
        bankSlots: state.bankSlots,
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
      if (typeof p.activeTab === "string") {
        state.activeTab = p.activeTab === "creator" ? "main" : p.activeTab;
      }
      if (typeof p.currentBankIndex === "number") state.currentBankIndex = Math.round(clamp(p.currentBankIndex, 0, 14, 0));
      if (typeof p.activeOtsSlot === "number") state.activeOtsSlot = Math.round(clamp(p.activeOtsSlot, 0, 3, 0));
      if (typeof p.targetOtsSlot === "number") state.targetOtsSlot = Math.round(clamp(p.targetOtsSlot, 0, 3, 0));
      if (Array.isArray(p.bankNames) && p.bankNames.length === 15) state.bankNames = p.bankNames;
      if (Array.isArray(p.bankSlots) && p.bankSlots.length === 15) state.bankSlots = p.bankSlots;
      if (typeof p.targetSoundChannel === "number") state.targetSoundChannel = p.targetSoundChannel;
      if (typeof p.splitPointNote === "number") state.splitPointNote = p.splitPointNote;
    } catch (_) {}
  }

  function getBarStepsCount(barIndex) {
    const app = getCreatorApp();
    if (app?.getBarStepsCount) return app.getBarStepsCount(barIndex);
    return 16;
  }

  function getTotalSectionSteps(sectionName = state.currentSection) {
    const app = getCreatorApp();
    const secPatterns = sty?.patterns?.[sectionName];
    const fallbackBars = app?.getBarsCount?.() || 2;
    const lengths = [Math.max(16, fallbackBars * 16)];

    [9, 10, 11, 12, 13, 14, 15, 16].forEach((ch) => {
      const arr = getChannelPatternSource(sectionName, ch, secPatterns?.[ch]);
      if (Array.isArray(arr) && arr.length > 0) lengths.push(arr.length);
    });

    if (secPatterns) {
      Object.values(secPatterns).forEach((arr) => {
        if (Array.isArray(arr) && arr.length > 0) lengths.push(arr.length);
      });
    }

    return Math.max(...lengths);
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

  function triggerChannelNote(ch, noteNum, velocity, durationSec, fallbackProgram, bus = "accompaniment") {
    if (!audio) return;
    const channel = Number(ch);
    const isDrum = channel === 10 || channel === 9;
    const finalNote = channel === 11 ? fitBassToRange(noteNum) : noteNum;
    const app = getCreatorApp();

    if (app && typeof app.playCustomSample === "function") {
      if (app.playCustomSample(channel, finalNote, velocity)) {
        return;
      }
    }

    if (samples && typeof samples.playChannelSample === "function") {
      if (samples.playChannelSample(channel, finalNote, velocity, durationSec)) {
        return;
      }
    }

    if (typeof audio.playChannelWavSample === "function") {
      if (audio.playChannelWavSample(channel, finalNote, velocity, bus)) {
        return;
      }
    }

    if (isDrum) {
      audio.playDrum(finalNote, velocity, channel);
      return;
    }

    if (typeof audio.playChannelSf2Preset === "function") {
      if (audio.playChannelSf2Preset(channel, finalNote, durationSec, velocity, bus)) {
        return;
      }
    }

    audio.playSynthInstrument(fallbackProgram, finalNote, durationSec, velocity, bus, channel);
  }

  function playStepEvents(stepIndex) {
    if (!audio || !sty) return;
    const secPatterns = sty.patterns?.[state.currentSection] || {};
    const stepDurationSec = Math.max(0.08, (getStepIntervalMs(stepIndex) / 1000) * 0.85);

    [10, 9].forEach((ch) => {
      const arr = getChannelPatternSource(state.currentSection, ch, secPatterns[ch]);
      const notes = Array.isArray(arr) && arr.length ? arr[stepIndex % arr.length] : null;
      if (!Array.isArray(notes) || !notes.length) return;
      notes.forEach((n) => {
        triggerChannelNote(ch, Number(n), ch === 10 ? 98 : 84, stepDurationSec, 0, "drums");
      });
    });

    if (!state.acmp) return;

    const bassArr = getChannelPatternSource(state.currentSection, 11, secPatterns[11]);
    const bassNotes = Array.isArray(bassArr) && bassArr.length ? bassArr[stepIndex % bassArr.length] : null;
    if (Array.isArray(bassNotes) && bassNotes.length) {
      const bassCfg = styleSupport.getChannelEdit(11);
      const bassVel = Math.round(clamp(96 * (bassCfg.volume ?? 0.9), 1, 127, 96));
      const bassProg = audio.getChannelProgram(11, sty.channelPrograms?.[11] ?? 33);
      const globalTrans = bassCfg.transposeEnable !== false ? Number(state.transpose) || 0 : 0;
      const octDelta = Number(bassCfg.octaveShift) || 0;

      bassNotes.forEach((rawNote) => {
        const cleanBass = resolveBassNote(rawNote, state.currentChord, globalTrans, octDelta);
        triggerChannelNote(11, cleanBass, bassVel, stepDurationSec * 1.1, bassProg, "accompaniment");
      });
    }

    const chordRootSemi = CHORD_INTERVALS[state.currentChord]?.[0] ?? 0;
    [12, 13, 14, 15, 16].forEach((ch) => {
      const arr = getChannelPatternSource(state.currentSection, ch, secPatterns[ch]);
      const notes = Array.isArray(arr) && arr.length ? arr[stepIndex % arr.length] : null;
      if (!Array.isArray(notes) || !notes.length) return;
      const prog = audio.getChannelProgram(ch, sty.channelPrograms?.[ch] ?? 0);
      const cfg = styleSupport.getChannelEdit(ch);
      const octDelta = (Number(cfg.octaveShift) || 0) * 12;
      const transDelta = cfg.transposeEnable !== false ? Number(state.transpose) || 0 : 0;
      const baseVel = ch === 14 ? 76 : 82;
      const vel = Math.round(clamp(baseVel * (cfg.volume ?? 0.9), 1, 127, baseVel));

      notes.forEach((rawNote) => {
        const baseMidi = Number(rawNote);
        if (!Number.isFinite(baseMidi)) return;
        const shiftedNote = ch === 12
          ? getGuitarLogicNote(baseMidi, ch, state.currentChord, state.transpose, 0, (c) => styleSupport.getChannelEdit(c))
          : clamp(baseMidi + chordRootSemi + transDelta + octDelta, 0, 127, baseMidi);
        triggerChannelNote(ch, shiftedNote, vel, stepDurationSec, prog, "accompaniment");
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
    if (state.activeTab === "creator") {
      getCreatorApp()?.updatePlayhead?.(safeStep);
    }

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
    if (state.activeTab === "creator") {
      getCreatorApp()?.updatePlayhead?.(-1);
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
    if (!opts.fromCreator && (state.activeTab === "creator" || state.activeTab === "main")) {
      renderActiveTab();
    }
  }

  function setActiveChord(chordSymbol, opts = {}) {
    if (!CHORD_INTERVALS[chordSymbol]) return;
    state.currentChord = chordSymbol;
    sty?.setChord?.(chordSymbol);
    persistUiPreferences();
    syncChordButtons();
    updateLcdHeader();

    if (opts.preview !== false && audio && state.acmp) {
      const bassCfg = styleSupport.getChannelEdit(11);
      const globalTrans = bassCfg.transposeEnable !== false ? Number(state.transpose) || 0 : 0;
      const bassNote = resolveBassNote(PSR_BASS_DEFAULT_NOTE, chordSymbol, globalTrans, bassCfg.octaveShift || 0);
      triggerChannelNote(
        11,
        bassNote,
        94,
        0.4,
        audio.getChannelProgram(11, sty?.channelPrograms?.[11] ?? 33),
        "accompaniment"
      );

      const notes = getChordMidiNotes(chordSymbol, 48);
      notes.forEach((n, i) => {
        triggerChannelNote(
          13,
          n,
          74 - i * 4,
          0.35,
          audio.getChannelProgram(13, sty?.channelPrograms?.[13] ?? 0),
          "accompaniment"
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

  function assignProgramOrSampleToOts(otsIdx, { program, sampleUid = "", subLabel = "" }) {
    const idx = Math.round(clamp(otsIdx, 0, 3, 0));
    const slot = getCurrentBankSlots()[idx];
    if (!slot) return;
    const p = Math.round(clamp(program ?? slot.program ?? 0, 0, 127, 0));
    slot.program = p;
    slot.sampleUid = sampleUid || "";
    slot.sub = subLabel || getGmName(p);
    persistUiPreferences();
    updateLcdHeader();
  }

  function applySlotToEngine(slotIdx, options = {}) {
    const idx = Math.round(clamp(slotIdx, 0, 3, 0));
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
    syncOtsButtons();
    updateLcdHeader();
    if (state.activeTab === "main") renderActiveTab();
  }

  function stopAllAudio() {
    state.activeKeys.clear();
    state.heldLeftNotes.clear();
    state.activeLeftZoneCount = 0;
    document.querySelectorAll("#keyboard .key-white.active, #keyboard .key-black.active").forEach((el) => {
      el.classList.remove("active");
    });
    stopPlayback();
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

    const app = getCreatorApp();
    if (state.activeTab === "creator" && app?.handleLiveKeyDown?.(rawNote, note, velocity, voiceKey)) {
      return;
    }

    const creatorCh = app?.getChannel?.() ?? 10;
    if (state.activeTab === "creator" && (creatorCh === 10 || creatorCh === 9)) {
      audio.play61KeyDrum(rawNote, velocity, creatorCh);
      return;
    }

    if (rawNote < state.splitPointNote) {
      state.activeLeftZoneCount++;
      if (state.acmp) {
        const pitchClass = ((note % 12) + 12) % 12;
        const rootMap = { 0: "C", 2: "D", 4: "E", 5: "F", 7: "G", 9: "A", 11: "B" };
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
          statusEl.textContent = inputs.length > 0 ? `${inputs.length} IN` : "MIDI: Ready";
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
      const creatorCh = getCreatorApp()?.getChannel?.() ?? 10;
      if ((ch === 10 || ch === 9) && data1 >= 36 && data1 <= 48 && state.activeTab === "creator") {
        audio?.play61KeyDrum(data1, data2, creatorCh);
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
      const slotLabel = slot?.sub || `OTS ${state.activeOtsSlot + 1}`;
      otsScreenEl.textContent = `${state.bankNames[state.currentBankIndex]} • OTS ${state.activeOtsSlot + 1} (${slotLabel})`;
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

  function syncOtsButtons() {
    document.querySelectorAll(".ots-big-btn[data-ots], .ots-btn[data-ots]").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-ots"));
      btn.classList.toggle("active", idx === state.activeOtsSlot);
    });
  }

  function mountCreatorHostIfNeeded() {
    const app = getCreatorApp();
    if (!app || typeof app.mount !== "function") return null;
    app.mount({
      getAudio: () => audio,
      getSty: () => sty,
      getSamples: () => samples,
      getAppState: () => state,
      formatNoteName,
      getTotalSectionSteps,
      setSection: (nextSec) => setActiveSection(nextSec, { immediate: true, fromCreator: true }),
      setChord: (nextChord) => setActiveChord(nextChord, { preview: true }),
      exitToMain: () => setActiveTab("main"),
      toggleStartStop,
      setTempo: (nextBpm) => {
        state.tempo = Math.round(clamp(nextBpm, 40, 280, 100));
        if (sty) sty.tempo = state.tempo;
        syncTransportButtons();
        updateLcdHeader();
        persistUiPreferences();
      },
      updateLcdHeader
    });
    return app;
  }

  function syncCreatorFullscreen() {
    const app = mountCreatorHostIfNeeded();
    const screenEl = document.querySelector(".tft-screen");
    const isCreator = state.activeTab === "creator";
    screenEl?.classList.toggle("crystal-yellow-screen", state.activeTab === "main");
    if (isCreator && app) {
      app.enter();
    } else {
      app?.exit?.();
    }
  }

  function setActiveTab(tabName) {
    state.activeTab = tabName || "main";
    document.querySelectorAll(".tft-tab[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === state.activeTab);
    });
    syncCreatorFullscreen();
    if (state.activeTab !== "creator") {
      persistUiPreferences();
    }
    renderActiveTab();
  }

  function renderActiveTab() {
    const container = document.getElementById("tabContent");
    if (!container) return;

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
      case "creator": {
        const app = mountCreatorHostIfNeeded();
        if (app) {
          app.enter();
        } else {
          container.innerHTML = `<div class="sx-tile"><div class="sx-tile-sub">Error: módulo StyleCreatorApp no cargado.</div></div>`;
        }
        break;
      }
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
    const savedStyles = audio?.listSavedStyles?.() || [];
    const transText = state.transpose > 0 ? `+${state.transpose}` : String(state.transpose);
    const r1Assign = audio?.getChannelSample?.(1);
    const r1Prog = audio?.getChannelProgram?.(1) ?? 0;
    const activeFlags = [
      state.acmp ? "ACMP ON" : "ACMP OFF",
      state.autoFill ? "AUTO FILL" : null,
      state.syncStart ? "SYNC START" : null,
      state.syncStop ? "SYNC STOP" : null,
      state.partR1 ? "R1" : null,
      state.partR2 ? "R2" : null,
      state.partLeft ? "LEFT" : null,
      state.leftHold ? "HOLD" : null,
      state.harmony ? "HARMONY" : null
    ].filter(Boolean);

    container.innerHTML = `
      <div class="tft-fixed-col">
        <div class="crystal-status-strip">
          <span class="crystal-pill">TEMPO: <strong>${state.tempo} BPM</strong></span>
          <span class="crystal-pill">TRANS: <strong>${transText}</strong></span>
          <span class="crystal-pill">SECTION: <strong>${state.currentSection}</strong></span>
          <span class="crystal-pill">CHORD: <strong>${state.currentChord}</strong></span>
          <span class="crystal-pill">MIDI: <strong>${state.midiInputsCount > 0 ? `${state.midiInputsCount} IN` : "READY"}</strong></span>
        </div>

        <div class="crystal-flags-bar">
          ${activeFlags.map((f) => `<span class="crystal-flag-tag">${f}</span>`).join("")}
        </div>

        <div class="sx-tile">
          <div class="sx-tile-header">
            <span>VOZ ACTIVA R1</span>
            <span class="tft-tag">OTS ${state.activeOtsSlot + 1}</span>
          </div>
          <div class="sx-tile-sub">
            ${r1Assign?.label || `${String(r1Prog + 1).padStart(3, "0")} • ${getGmName(r1Prog)}`}
          </div>
        </div>

        <div class="sx-tile">
          <div class="sx-tile-header">
            <span>RESUMEN OTS (${state.bankNames[state.currentBankIndex]})</span>
            <span class="tft-tag">ASIGNAR EN SOUNDS</span>
          </div>
          <div class="crystal-ots-summary">
            ${slots.map((slot, idx) => `
              <div class="crystal-ots-mini ${idx === state.activeOtsSlot ? "is-active" : ""}">
                <strong>OTS ${idx + 1}:</strong> ${slot.sub || getGmName(slot.program)}
              </div>
            `).join("")}
          </div>
        </div>

        <div class="sx-tile">
          <div class="sx-tile-header">
            <span>ESTILO (.STY)</span>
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
            <button type="button" id="homeExportStyle" class="hw-btn small">EXPORT .STY</button>
          </div>
          <div class="sx-tile-sub">${sty?.styleName || "Estilo Base C"} • ${state.currentSection} • Canales Style 11-16</div>
        </div>
      </div>
    `;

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
    const currentOtsSlot = getCurrentBankSlots()[state.targetOtsSlot];

    let rows = [];
    if (state.soundFolder === "GM / XG") {
      rows = gmList
        .filter((g) => !search || g.name.toLowerCase().includes(search) || String(g.program).includes(search))
        .map((g) => ({
          id: `gm:${g.program}`,
          title: g.name,
          sub: `${g.family} • GM #${g.program + 1}`,
          onPreview: () => audio?.playSynthInstrument(g.program, 60 + state.transpose, 0.35, 95, "lead", state.targetSoundChannel),
          onAssignCh: () => {
            audio?.setChannelGmXgProgram(state.targetSoundChannel, g.program, { clearSample: true });
            renderSoundsTab(container);
          },
          onAssignOts: () => {
            assignProgramOrSampleToOts(state.targetOtsSlot, {
              program: g.program,
              sampleUid: "",
              subLabel: g.name
            });
            renderSoundsTab(container);
          }
        }));
    } else if (state.soundFolder === "WAV / SF2") {
      (audio?.sf2Banks || []).forEach((bank) => {
        (bank.presets || []).forEach((preset, pIdx) => {
          const label = `[SF2] ${bank.name} - ${preset.name}`;
          if (search && !label.toLowerCase().includes(search)) return;
          const uid = `sf2:${bank.id}:${pIdx}`;
          rows.push({
            id: uid,
            title: label,
            sub: `Bank ${preset.bank} / Prog ${preset.program}`,
            onPreview: () => {
              audio?.activateSf2Bank(bank.id, true);
              audio?.playSf2Preset(pIdx, 60 + state.transpose, 0.4, 0.85, "lead");
            },
            onAssignCh: () => {
              audio?.activateSf2Bank(bank.id, true);
              audio?.assignChannelSample(state.targetSoundChannel, {
                type: "sf2",
                bankId: bank.id,
                presetIndex: pIdx,
                label
              });
              renderSoundsTab(container);
            },
            onAssignOts: () => {
              assignProgramOrSampleToOts(state.targetOtsSlot, {
                program: clamp(preset.program ?? 0, 0, 127, 0),
                sampleUid: uid,
                subLabel: label
              });
              renderSoundsTab(container);
            }
          });
        });
      });

      (audio?.channelWavSamples || []).forEach((wav) => {
        const label = `[WAV] ${wav.name}`;
        if (search && !label.toLowerCase().includes(search)) return;
        const uid = `chwav:${wav.id}`;
        rows.push({
          id: uid,
          title: label,
          sub: `Root C${Math.floor((wav.rootKey ?? 60) / 12) - 1} (${wav.rootKey ?? 60})`,
          onPreview: () => audio?.playSampleLibraryItem(uid, 60 + state.transpose, 0.4, 0.85),
          onAssignCh: () => {
            audio?.assignChannelSample(state.targetSoundChannel, {
              type: "wav",
              wavId: wav.id,
              name: wav.name,
              rootKey: wav.rootKey ?? 60,
              label
            });
            renderSoundsTab(container);
          },
          onAssignOts: () => {
            assignProgramOrSampleToOts(state.targetOtsSlot, {
              program: currentProg,
              sampleUid: uid,
              subLabel: label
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

            <span class="tft-row-label">OTS:</span>
            <select id="soundTargetOtsSelect" class="tft-select-sm">
              ${[0, 1, 2, 3].map((sIdx) => `
                <option value="${sIdx}" ${sIdx === state.targetOtsSlot ? "selected" : ""}>OTS ${sIdx + 1}</option>
              `).join("")}
            </select>

            <label class="file-chip">
              + WAV CH${state.targetSoundChannel}
              <input type="file" id="soundUploadWavInput" accept="audio/*" />
            </label>
          </div>
          <div class="tft-pad-current">
            CH${state.targetSoundChannel}: <strong>${currentAssign?.label || getGmName(currentProg)}</strong> • OTS ${state.targetOtsSlot + 1}: <strong>${currentOtsSlot?.sub || ""}</strong>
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
            <input type="text" id="soundSearchInput" class="tft-search-input" value="${state.soundSearch}" placeholder="Buscar voz, preset SF2 o WAV para asignar a CANAL u OTS..." />
            <div class="tft-sound-list">
              ${rows.length ? rows.slice(0, 60).map((r, i) => `
                <div class="tft-sound-row">
                  <div class="tft-sound-meta">
                    <div class="tft-sound-name">${r.title}</div>
                    <div class="tft-sound-sub">${r.sub}</div>
                  </div>
                  <div class="tft-sound-actions">
                    <button type="button" class="hw-btn small" data-sound-preview="${i}">▶</button>
                    <button type="button" class="hw-btn small led-blue active" data-sound-assign-ch="${i}">CH ${state.targetSoundChannel}</button>
                    <button type="button" class="hw-btn small led-amber active" data-sound-assign-ots="${i}">OTS ${state.targetOtsSlot + 1}</button>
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

    container.querySelector("#soundTargetOtsSelect")?.addEventListener("change", (e) => {
      state.targetOtsSlot = Number(e.target.value);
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
      container.querySelector(`[data-sound-assign-ch="${i}"]`)?.addEventListener("click", r.onAssignCh);
      container.querySelector(`[data-sound-assign-ots="${i}"]`)?.addEventListener("click", r.onAssignOts);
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
            CARGAR SAMPLE WAV
            <input type="file" id="filesUploadSampleWav" accept="audio/*" />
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

    container.querySelector("#filesUploadSampleWav")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (file) {
        await samples?.loadChannelWavFile?.(state.targetSoundChannel, file, 60);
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
        if (state.activeTab === "main") renderActiveTab();
      }
    });

    const applyTempo = (newTempo) => {
      state.tempo = Math.round(clamp(newTempo, 40, 280, 100));
      if (sty) sty.tempo = state.tempo;
      syncTransportButtons();
      updateLcdHeader();
      persistUiPreferences();
      if (state.activeTab === "main") renderActiveTab();
    };

    document.getElementById("btnTempoDown")?.addEventListener("click", () => applyTempo(state.tempo - 1));
    document.getElementById("btnTempoUp")?.addEventListener("click", () => applyTempo(state.tempo + 1));
    document.getElementById("inputTempo")?.addEventListener("change", (e) => applyTempo(e.target.value));

    const applyTranspose = (delta) => {
      state.transpose = Math.round(clamp(state.transpose + delta, -12, 12, 0));
      syncTransportButtons();
      persistUiPreferences();
      if (state.activeTab === "main") renderActiveTab();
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
        if (state.activeTab === "main") renderActiveTab();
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

    document.querySelectorAll(".ots-big-btn[data-ots], .ots-btn[data-ots]").forEach((btn) => {
      btn.addEventListener("click", () => applySlotToEngine(Number(btn.getAttribute("data-ots"))));
    });

    document.getElementById("btnPadStop")?.addEventListener("click", stopAllAudio);

    document.querySelectorAll(".chord-btn[data-chord]").forEach((btn) => {
      btn.addEventListener("click", () => setActiveChord(btn.getAttribute("data-chord"), { preview: true }));
    });
  }

  async function initApp() {
    mountCreatorHostIfNeeded();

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
    syncOtsButtons();
    updateLcdHeader();
    renderActiveTab();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initApp, { once: true });
  } else {
    initApp();
  }
})();
