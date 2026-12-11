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
  const STYLE_CHORDS = ["C", "D", "E", "F", "G", "A", "B"];
  const STYLE_EDIT_CHANNELS = [11, 12, 13, 14, 15, 16];

  // Tabla de semitonos respecto a Source Root = C (estándar Yamaha Style File Format / PSR-SX)
  const CHORD_SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  // Rango real de Bajo en Yamaha PSR-SX: E1 (28) .. G3 (55) -> 28 teclas, con C2 (36) como tónica central
  const PSR_BASS_MIN_NOTE = 28; // E1 (cuerda Mi al aire de bajo eléctrico/contrabajo)
  const PSR_BASS_MAX_NOTE = 55; // G3
  const PSR_BASS_DEFAULT_NOTE = 36; // C2 (tónica de referencia PSR-SX)

  const DRUM_PIECES = [
    { note: 36, name: "Kick 1" }, { note: 35, name: "Kick 2" },
    { note: 38, name: "Snare" }, { note: 40, name: "Snare Tight" },
    { note: 37, name: "Side Stick" }, { note: 42, name: "HH Closed" },
    { note: 44, name: "HH Pedal" }, { note: 46, name: "HH Open" },
    { note: 49, name: "Crash 1" }, { note: 57, name: "Crash 2" },
    { note: 51, name: "Ride 1" }, { note: 53, name: "Ride Bell" },
    { note: 50, name: "Tom Hi 2" }, { note: 48, name: "Tom Hi" },
    { note: 47, name: "Tom Mid 2" }, { note: 45, name: "Tom Mid" },
    { note: 43, name: "Tom Low 2" }, { note: 41, name: "Tom Low" },
    { note: 56, name: "Cowbell" }, { note: 39, name: "Clap" },
    { note: 54, name: "Tambourine" }, { note: 60, name: "Bongo Hi" },
    { note: 61, name: "Bongo Low" }, { note: 62, name: "Conga Hi" },
    { note: 63, name: "Conga Mute" }, { note: 64, name: "Conga Low" }
  ];

  // 3 octavas (36 semitonos) de arriba hacia abajo para canales melódicos
  const MELODIC_SEMITONES_3_OCT = Array.from({ length: 36 }, (_, idx) => 35 - idx);

  const FILE_ACCEPT = "audio/*,.wav,.wave,.mp3,.ogg,.m4a";
  const DB_NAME = "StyleCreatorWavStoreV2";
  const DB_SAMPLES_STORE = "samples";
  const DB_STYLES_STORE = "styles";
  const MEMORY_BACKUP_KEY = "_scStyleMemoryBackupV1";

  const state = {
    active: false,
    channel: 11,
    bar: 0,
    barsCount: 2,
    tripletBars: {},
    deleteOneMode: false,
    liveRec: false,
    selectedNote: PSR_BASS_DEFAULT_NOTE, // C2 (36)
    selectedDrumPieceNote: 36,
    melodicOctave: 2,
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
  let samplesRestored = false;
  let clipboardPattern = null;

  const customDrumBuffers = new Map();
  const customDrumMeta = new Map();
  const customDrumRaw = new Map();
  const customMelodicBuffers = new Map();
  const customMelodicMeta = new Map();
  const customMelodicRaw = new Map();
  const customMelodicRootNote = new Map();
  const pieceFxConfig = new Map();
  const localChannelEdit = new Map();

  function cloneObj(obj) {
    if (!obj) return {};
    try { return JSON.parse(JSON.stringify(obj)); } catch (_) { return {}; }
  }

  function getCurrentChordName() {
    const rawApp = host && host.getAppState ? host.getAppState() : {};
    const sty = host && host.getSty ? host.getSty() : null;
    const chord = (rawApp && rawApp.currentChord) || (sty && sty.currentChord) || "C";
    return Object.prototype.hasOwnProperty.call(CHORD_SEMITONES, chord) ? chord : "C";
  }

  function getChordSemitoneOffset() {
    const chordName = getCurrentChordName();
    return Number(CHORD_SEMITONES[chordName] ?? 0);
  }

  // Envoltura de rango estilo Yamaha PSR-SX (NTR Bass Limit: E1=28 a G3=55)
  function fitPsrBassRange(midiNote) {
    let n = Math.round(Number(midiNote));
    if (!Number.isFinite(n)) return PSR_BASS_DEFAULT_NOTE;
    while (n < PSR_BASS_MIN_NOTE) n += 12;
    while (n > PSR_BASS_MAX_NOTE) n -= 12;
    return Math.max(PSR_BASS_MIN_NOTE, Math.min(PSR_BASS_MAX_NOTE, n));
  }

  function normalizeCreatorNote(ch, noteNum) {
    const n = Math.round(Number(noteNum));
    if (!Number.isFinite(n)) return Number(ch) === 11 ? PSR_BASS_DEFAULT_NOTE : 60;
    if (Number(ch) === 11) return fitPsrBassRange(n);
    return Math.max(0, Math.min(127, n));
  }

  // Transposición de bajo Yamaha PSR-SX: parte de la nota escrita en C, suma acorde y octava, y mantiene el peso entre E1 y G3
  function resolvePsrBassPlaybackNote(sourceNoteInC, octShift = 0) {
    const base = fitPsrBassRange(sourceNoteInC);
    const chordSemi = getChordSemitoneOffset();
    // Si el acorde sube más de una cuarta (ej. G=+7, A=+9, B=+11) y la nota está alta, PSR-SX suele resolver hacia abajo para mantener cuerpo de bajo
    let transposed = base + chordSemi;
    if (chordSemi >= 7 && transposed > 48) {
      transposed -= 12;
    }
    transposed = fitPsrBassRange(transposed);
    const withOct = transposed + (Number(octShift) || 0) * 12;
    return Math.max(24, Math.min(67, withOct));
  }

  // Afinación temperamento igual exacta (A4 = 440 Hz)
  function midiToExactFreq(midiNote, detuneSemis = 0) {
    const noteVal = Number(midiNote) + Number(detuneSemis || 0);
    return 440 * Math.pow(2, (noteVal - 69) / 12);
  }

  function getBarStepLength(barIdx) {
    return state.tripletBars && state.tripletBars[Number(barIdx)] ? 12 : 16;
  }

  function getBarStartStep(barIdx) {
    let start = 0;
    const targetBar = Math.max(0, Number(barIdx) || 0);
    for (let b = 0; b < targetBar; b++) {
      start += getBarStepLength(b);
    }
    return start;
  }

  function getTotalStepsForSection(secName) {
    let total = 0;
    for (let b = 0; b < state.barsCount; b++) {
      total += getBarStepLength(b);
    }
    const sty = host && host.getSty ? host.getSty() : null;
    const arrLen = sty && sty.patterns && sty.patterns[secName] && Array.isArray(sty.patterns[secName][state.channel])
      ? sty.patterns[secName][state.channel].length
      : 0;
    return Math.max(16, total, arrLen);
  }

  function getQuantizeState(audio) {
    const cfg = audio && audio.getQuantizeConfig ? audio.getQuantizeConfig() : null;
    return {
      enabled: Boolean(cfg && cfg.enabled),
      resolution: (cfg && cfg.resolution) || "1/8"
    };
  }

  function quantizeStep(rawStep, totalSteps, audio) {
    const stepNum = Math.max(0, Math.floor(Number(rawStep) || 0));
    const maxSteps = Math.max(1, Number(totalSteps) || 16);
    if (audio && typeof audio.quantizeStepIndex === "function") {
      const q = Number(audio.quantizeStepIndex(stepNum, maxSteps));
      if (Number.isFinite(q)) return Math.max(0, Math.min(maxSteps - 1, Math.round(q)));
    }
    const qCfg = getQuantizeState(audio);
    if (!qCfg.enabled) return Math.min(maxSteps - 1, stepNum);

    const stepGridMap = {
      "1/4": 4,
      "1/8": 2,
      "1/12": 3,
      "1/16": 1
    };
    const grid = stepGridMap[qCfg.resolution] || 2;
    const snapped = Math.round(stepNum / grid) * grid;
    return Math.max(0, Math.min(maxSteps - 1, snapped));
  }

  function syncBarsCountFromHost(secName) {
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      if (sty && typeof sty.getSectionBars === "function") {
        const b = Number(sty.getSectionBars(secName));
        if (b >= 1 && b <= 8) state.barsCount = b;
      } else if (sty && sty.sectionBars && Number(sty.sectionBars[secName]) >= 1) {
        state.barsCount = Math.min(8, Math.max(1, Number(sty.sectionBars[secName])));
      }
      if (state.bar >= state.barsCount) {
        state.bar = Math.max(0, state.barsCount - 1);
      }
    } catch (_) {}
  }

  function arrayBufferToBase64(buffer) {
    try {
      const bytes = new Uint8Array(buffer);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    } catch (_) { return ""; }
  }

  function base64ToArrayBuffer(b64) {
    try {
      if (!b64) return null;
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.buffer;
    } catch (_) { return null; }
  }

  function openSampleDb() {
    return new Promise((resolve) => {
      if (typeof indexedDB === "undefined") return resolve(null);
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(DB_SAMPLES_STORE)) {
            db.createObjectStore(DB_SAMPLES_STORE, { keyPath: "slotKey" });
          }
          if (!db.objectStoreNames.contains(DB_STYLES_STORE)) {
            db.createObjectStore(DB_STYLES_STORE, { keyPath: "styleKey" });
          }
        };
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }

  async function saveSampleToDb(slotKey, kind, ch, noteNum, name, arrayBuffer, rootNote) {
    try {
      const db = await openSampleDb();
      if (!db || !arrayBuffer) return false;
      return await new Promise((resolve) => {
        const tx = db.transaction(DB_SAMPLES_STORE, "readwrite");
        tx.objectStore(DB_SAMPLES_STORE).put({
          slotKey, kind, ch: Number(ch), note: Number(noteNum),
          rootNote: Number(rootNote ?? noteNum), name: name || ("Sample " + noteNum),
          data: arrayBuffer.slice(0), updatedAt: Date.now()
        });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (_) { return false; }
  }

  function getAudioCtx() {
    try {
      const audio = host && host.getAudio ? host.getAudio() : null;
      if (audio && audio.ensureContext) audio.ensureContext();
      const ctx = (audio && (audio.ctx || audio.audioCtx || audio.context)) || window._scFallbackAudioCtx || null;
      if (ctx) {
        if (ctx.state === "suspended" && ctx.resume) ctx.resume().catch(() => {});
        return ctx;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        window._scFallbackAudioCtx = new AudioCtx();
        if (window._scFallbackAudioCtx.state === "suspended" && window._scFallbackAudioCtx.resume) {
          window._scFallbackAudioCtx.resume().catch(() => {});
        }
        return window._scFallbackAudioCtx;
      }
    } catch (_) {}
    return null;
  }

  function decodeBufferFallback(ctx, arrayBuffer) {
    return new Promise((resolve, reject) => {
      try {
        const res = ctx.decodeAudioData(
          arrayBuffer.slice(0),
          (buf) => resolve(buf),
          (err) => reject(err || new Error("decode error"))
        );
        if (res && typeof res.then === "function") res.then(resolve, reject);
      } catch (err) { reject(err); }
    });
  }

  async function applyDecodedSampleRecord(rec, ctx) {
    if (!rec || !ctx) return false;
    const buf = rec.data || base64ToArrayBuffer(rec.base64);
    if (!buf) return false;
    const decoded = await decodeBufferFallback(ctx, buf);
    if (!decoded) return false;

    if (rec.kind === "drum") {
      const n = Number(rec.note);
      customDrumBuffers.set(n, decoded);
      customDrumMeta.set(n, rec.name || ("Sample " + n));
      customDrumRaw.set(n, { name: rec.name || ("Sample " + n), buffer: buf.slice(0) });
    } else {
      const chNum = Number(rec.ch);
      const nNum = normalizeCreatorNote(chNum, rec.note);
      const rNote = normalizeCreatorNote(chNum, rec.rootNote ?? nNum);
      const key = chNum + ":" + nNum;
      const chKey = chNum + ":channel";
      customMelodicBuffers.set(key, decoded);
      customMelodicMeta.set(key, rec.name || ("Sample " + nNum));
      customMelodicRootNote.set(key, rNote);
      customMelodicBuffers.set(chKey, decoded);
      customMelodicMeta.set(chKey, rec.name || ("Sample " + nNum));
      customMelodicRootNote.set(chKey, rNote);
      customMelodicRaw.set(key, { ch: chNum, note: nNum, rootNote: rNote, name: rec.name || ("Sample " + nNum), buffer: buf.slice(0) });
    }
    return true;
  }

  async function restoreSamplesFromDb(force) {
    if (samplesRestored && !force) return;
    samplesRestored = true;
    try {
      const db = await openSampleDb();
      const records = db ? await new Promise((resolve) => {
        try {
          const tx = db.transaction(DB_SAMPLES_STORE, "readonly");
          const req = tx.objectStore(DB_SAMPLES_STORE).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve([]);
        } catch (_) { resolve([]); }
      }) : [];

      const ctx = getAudioCtx();
      if (!ctx) return;
      let count = 0;
      for (const rec of records) {
        try { if (await applyDecodedSampleRecord(rec, ctx)) count++; } catch (_) {}
      }
      if (count > 0 && !state.lastWavStatus) state.lastWavStatus = count + " WAV listos";
      if (state.active) render();
    } catch (_) {}
  }

  function buildCurrentStyleSnapshot(secNameOverride) {
    const sty = host && host.getSty ? host.getSty() : null;
    const rawApp = host && host.getAppState ? host.getAppState() : {};
    const secName = secNameOverride || rawApp.currentSection || "MAIN A";
    const styleName = ((sty && (sty.styleName || sty.name)) || rawApp.styleName || "estilo_usuario").toString().trim() || "estilo_usuario";

    const samples = [];
    for (const [n, info] of customDrumRaw.entries()) {
      samples.push({ kind: "drum", ch: 10, note: Number(n), name: info.name, base64: arrayBufferToBase64(info.buffer) });
    }
    for (const [key, info] of customMelodicRaw.entries()) {
      samples.push({ kind: "melodic", key, ch: Number(info.ch), note: Number(info.note), rootNote: Number(info.rootNote ?? info.note), name: info.name, base64: arrayBufferToBase64(info.buffer) });
    }
    const fxList = [];
    for (const [k, v] of pieceFxConfig.entries()) fxList.push({ key: k, fx: cloneObj(v) });

    return {
      styleKey: styleName.toLowerCase(),
      name: styleName,
      tempo: Number(rawApp.tempo) || 100,
      currentSection: secName,
      currentChord: getCurrentChordName(),
      barsCount: state.barsCount,
      tripletBars: cloneObj(state.tripletBars),
      patterns: cloneObj(sty && sty.patterns ? sty.patterns : {}),
      channelPrograms: cloneObj(sty && sty.channelPrograms ? sty.channelPrograms : {}),
      channelBanks: cloneObj(sty && sty.channelBanks ? sty.channelBanks : {}),
      pieceFx: fxList,
      samples,
      savedAt: Date.now()
    };
  }

  async function saveStyleWithBackup(secNameOverride) {
    try {
      const audio = host && host.getAudio ? host.getAudio() : null;
      const sty = host && host.getSty ? host.getSty() : null;
      const snapshot = buildCurrentStyleSnapshot(secNameOverride);
      window[MEMORY_BACKUP_KEY] = snapshot;

      const db = await openSampleDb();
      if (db) {
        await new Promise((resolve) => {
          try {
            const tx = db.transaction(DB_STYLES_STORE, "readwrite");
            tx.objectStore(DB_STYLES_STORE).put(snapshot);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
          } catch (_) { resolve(false); }
        });
      }

      if (audio && typeof audio.saveStyleDocumentWithBackup === "function") {
        await audio.saveStyleDocumentWithBackup({
          name: snapshot.name,
          tempo: snapshot.tempo,
          currentSection: snapshot.currentSection,
          patterns: cloneObj(snapshot.patterns),
          channelPrograms: cloneObj(snapshot.channelPrograms),
          channelBanks: cloneObj(snapshot.channelBanks),
          wavSamples: snapshot.samples
        });
      } else if (sty && typeof sty.saveStyle === "function") {
        sty.saveStyle(snapshot.name, snapshot.tempo);
      }

      state.lastWavStatus = "Guardado: " + snapshot.name + " (" + snapshot.samples.length + " WAV)";
    } catch (_) {
      state.lastWavStatus = "Guardado en memoria";
    }
  }

  async function hydrateFromStyleData(styleData) {
    if (!styleData || typeof styleData !== "object") return false;
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      const ctx = getAudioCtx();
      if (styleData.name && sty) sty.styleName = styleData.name;
      if (styleData.patterns && sty) sty.patterns = cloneObj(styleData.patterns);
      if (styleData.channelPrograms && sty) sty.channelPrograms = cloneObj(styleData.channelPrograms);
      if (styleData.channelBanks && sty) sty.channelBanks = cloneObj(styleData.channelBanks);
      if (typeof styleData.tempo === "number" && host && host.setTempo) host.setTempo(styleData.tempo);
      if (typeof styleData.barsCount === "number" && styleData.barsCount > 0) state.barsCount = Math.min(8, Math.max(1, Number(styleData.barsCount)));
      if (styleData.tripletBars) state.tripletBars = cloneObj(styleData.tripletBars);
      if (Array.isArray(styleData.pieceFx)) {
        for (const item of styleData.pieceFx) {
          if (item && item.key && item.fx) pieceFxConfig.set(item.key, cloneObj(item.fx));
        }
      }
      const list = Array.isArray(styleData.samples) ? styleData.samples : (Array.isArray(styleData.wavSamples) ? styleData.wavSamples : []);
      let count = 0;
      for (const rec of list) {
        try { if (await applyDecodedSampleRecord(rec, ctx)) count++; } catch (_) {}
      }
      state.lastWavStatus = "Cargado (" + count + " WAV)";
      if (state.active) render();
      return true;
    } catch (_) { return false; }
  }

  async function loadSavedStyleByName(styleName) {
    try {
      const key = (styleName || "").toString().trim().toLowerCase();
      if (key && window[MEMORY_BACKUP_KEY] && window[MEMORY_BACKUP_KEY].styleKey === key) {
        return await hydrateFromStyleData(window[MEMORY_BACKUP_KEY]);
      }
      const db = await openSampleDb();
      if (db && key) {
        const rec = await new Promise((resolve) => {
          try {
            const tx = db.transaction(DB_STYLES_STORE, "readonly");
            const req = tx.objectStore(DB_STYLES_STORE).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
          } catch (_) { resolve(null); }
        });
        if (rec) return await hydrateFromStyleData(rec);
      }
    } catch (_) {}
    return false;
  }

  function getPieceFx(ch, noteNum) {
    const isDrum = ch === 10 || ch === 9;
    const key = isDrum ? ("drum:" + Number(noteNum)) : ("ch:" + Number(ch) + ":" + Number(noteNum));
    const local = pieceFxConfig.get(key) || {};
    return {
      gain: local.gain ?? 1.0,
      tuneSemis: local.tuneSemis ?? 0,
      cutoffHz: local.cutoffHz ?? 18000,
      reverbMix: local.reverbMix ?? 0,
      mute: local.mute ?? false
    };
  }

  function updatePieceFx(ch, noteNum, patch) {
    const isDrum = ch === 10 || ch === 9;
    const key = isDrum ? ("drum:" + Number(noteNum)) : ("ch:" + Number(ch) + ":" + Number(noteNum));
    const next = Object.assign({}, getPieceFx(ch, noteNum), patch || {});
    pieceFxConfig.set(key, next);
    try {
      const samples = host && host.getSamples ? host.getSamples() : null;
      if (isDrum && samples && samples.updateSpd20NoteConfig) {
        samples.updateSpd20NoteConfig(Number(noteNum), patch);
      }
    } catch (_) {}
    return next;
  }

  function findMelodicSampleForChannel(ch, targetNote) {
    const chNum = Number(ch);
    const nNum = normalizeCreatorNote(chNum, targetNote);
    const exactKey = chNum + ":" + nNum;
    if (customMelodicBuffers.has(exactKey)) {
      return {
        buffer: customMelodicBuffers.get(exactKey),
        meta: customMelodicMeta.get(exactKey),
        rootNote: customMelodicRootNote.get(exactKey) ?? nNum
      };
    }
    const chKey = chNum + ":channel";
    if (customMelodicBuffers.has(chKey)) {
      return {
        buffer: customMelodicBuffers.get(chKey),
        meta: customMelodicMeta.get(chKey),
        rootNote: customMelodicRootNote.get(chKey) ?? nNum
      };
    }
    for (const [k, buf] of customMelodicBuffers.entries()) {
      if (k.startsWith(chNum + ":") && buf) {
        return {
          buffer: buf,
          meta: customMelodicMeta.get(k),
          rootNote: customMelodicRootNote.get(k) ?? nNum
        };
      }
    }
    return null;
  }

  function hasCustomSample(ch, noteNum) {
    const chNum = Number(ch);
    if (chNum === 10 || chNum === 9) return customDrumBuffers.has(Number(noteNum));
    const found = findMelodicSampleForChannel(chNum, noteNum);
    return Boolean(found && found.buffer);
  }

  // Resolución de nota afinada: CH11 usa regla de bajo Yamaha PSR-SX (E1–G3); otros canales usan altura directa + octava
  function getResolvedPitchedNote(chNum, cleanNote) {
    const chEdit = getStyleEdit(chNum);
    const octShift = Number(chEdit.octaveShift) || 0;
    if (Number(chNum) === 11) {
      return resolvePsrBassPlaybackNote(cleanNote, octShift);
    }
    return Math.max(0, Math.min(127, Number(cleanNote) + octShift * 12));
  }

  // Síntesis estilo Yamaha PSR-SX: en CH11 combina cuerpo de bajo redondo + armónico de cuerda/dedo para máxima definición
  function playTunedSynthTone(ch, midiNote, velocity = 100, durationSec = 0.28) {
    const ctx = getAudioCtx();
    if (!ctx) return false;
    const chNum = Number(ch);
    const cleanNote = normalizeCreatorNote(chNum, midiNote);
    const chEdit = getStyleEdit(chNum);
    const pitchedNote = getResolvedPitchedNote(chNum, cleanNote);
    const freq = midiToExactFreq(pitchedNote, 0);

    const now = ctx.currentTime;
    const dur = Math.max(0.09, Number(durationSec) || 0.28);
    const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 127));
    const vol = Math.max(0.02, Math.min(1.2, velScale * (Number(chEdit.volume ?? 0.9)) * (chNum === 11 ? 0.42 : 0.32)));

    if (chNum === 11) {
      // Bajo PSR-SX (Finger/Acoustic Bass): oscilador fundamental + 2º armónico suave con envolvente de pulsación
      const oscMain = ctx.createOscillator();
      const oscHarm = ctx.createOscillator();
      const harmGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscMain.type = "triangle";
      oscMain.frequency.setValueAtTime(freq, now);

      oscHarm.type = "sine";
      oscHarm.frequency.setValueAtTime(freq * 2, now);
      harmGain.gain.setValueAtTime(0.28, now);
      harmGain.gain.exponentialRampToValueAtTime(0.04, now + Math.min(0.14, dur));

      filter.type = "lowpass";
      const userCutoff = Number(chEdit.cutoffHz || 18000);
      const baseCut = userCutoff >= 17500 ? 780 : Math.max(240, Math.min(2400, userCutoff));
      filter.frequency.setValueAtTime(Math.min(2400, baseCut * 1.45), now);
      filter.frequency.exponentialRampToValueAtTime(baseCut, now + 0.06);
      filter.Q.setValueAtTime(1.2, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.45), now + dur * 0.65);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      oscMain.connect(filter);
      oscHarm.connect(harmGain);
      harmGain.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      oscMain.start(now);
      oscHarm.start(now);
      oscMain.stop(now + dur + 0.02);
      oscHarm.stop(now + dur + 0.02);
      return true;
    }

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, now);

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.max(300, Number(chEdit.cutoffHz || 4500)), now);
    filter.Q.setValueAtTime(1.0, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + dur + 0.02);
    return true;
  }

  function playMelodicFallback(ch, noteNum, velocity) {
    const chNum = Number(ch);
    if (chNum === 10 || chNum === 9) return false;
    return playTunedSynthTone(chNum, noteNum, velocity, 0.28);
  }

  function playCustomSample(ch, noteNum, velocity) {
    try {
      const chNum = Number(ch);
      const nNum = normalizeCreatorNote(chNum, noteNum);
      const isDrum = chNum === 10 || chNum === 9;
      const ctx = getAudioCtx();
      if (!ctx) return false;

      let buf = null;
      let semis = 0;
      let rootNote = nNum;

      if (isDrum) {
        buf = customDrumBuffers.get(nNum) || null;
        if (!buf) return false;
        const fx = getPieceFx(chNum, nNum);
        if (fx.mute) return true;
        semis = Number(fx.tuneSemis || 0);
      } else {
        const found = findMelodicSampleForChannel(chNum, nNum);
        if (!found || !found.buffer) return false;
        buf = found.buffer;
        rootNote = normalizeCreatorNote(chNum, found.rootNote);
        const fx = getPieceFx(chNum, rootNote);
        if (fx.mute) return true;
        const targetPitchedNote = getResolvedPitchedNote(chNum, nNum);
        semis = (targetPitchedNote - rootNote) + Number(fx.tuneSemis || 0);
      }

      if (ctx.state === "suspended" && ctx.resume) ctx.resume().catch(() => {});
      const fx = getPieceFx(chNum, rootNote);
      const chEdit = isDrum ? { volume: 1, cutoffHz: 18000 } : getStyleEdit(chNum);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.max(0.25, Math.min(4, Math.pow(2, semis / 12)));

      const gainNode = ctx.createGain();
      const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 100));
      gainNode.gain.value = Math.max(0, Math.min(2, velScale * (Number(fx.gain) || 1) * (Number(chEdit.volume) || 1)));

      const cutoff = Math.min(Number(fx.cutoffHz || 18000), Number(chEdit.cutoffHz || 18000));
      if (cutoff < 17900) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = Math.max(120, Math.min(20000, cutoff));
        src.connect(filter);
        filter.connect(gainNode);
      } else {
        src.connect(gainNode);
      }
      gainNode.connect(ctx.destination);
      src.start(0);
      return true;
    } catch (_) { return false; }
  }

  function triggerSequencerNote(ch, noteNum, velocity) {
    const cleanNote = normalizeCreatorNote(ch, noteNum);
    if (playCustomSample(ch, cleanNote, velocity)) return true;
    const chNum = Number(ch);
    if (chNum >= 11 && chNum <= 16) {
      return playMelodicFallback(chNum, cleanNote, velocity);
    }
    return false;
  }

  function ensureOverlayElement() {
    if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
    overlayEl = document.getElementById("styleCreatorOverlay");
    if (!overlayEl) {
      overlayEl = document.createElement("div");
      overlayEl.id = "styleCreatorOverlay";
      overlayEl.className = "sc-fullscreen-overlay";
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

  function isStyleChannel(ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    return sty && sty.isStyleChannel ? sty.isStyleChannel(ch) : STYLE_EDIT_CHANNELS.includes(Number(ch));
  }

  function getStyleEdit(ch) {
    const chNum = Number(ch);
    const savedLocal = localChannelEdit.get(chNum) || {};
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      const audio = host && host.getAudio ? host.getAudio() : null;
      const eCfg = audio && audio.getChannelEditConfig ? (audio.getChannelEditConfig(chNum) || {}) : {};
      const sCfg = sty && sty.getChannelEditConfig ? (sty.getChannelEditConfig(chNum) || {}) : {};
      const eq = sCfg.eq || {};
      const localEq = savedLocal.eq || {};
      return {
        octaveShift: savedLocal.octaveShift ?? sCfg.octaveShift ?? eCfg.octave ?? 0,
        volume: savedLocal.volume ?? sCfg.volume ?? eCfg.volume ?? 0.9,
        cutoffHz: savedLocal.cutoffHz ?? eCfg.cutoffHz ?? 18000,
        driveAmount: savedLocal.driveAmount ?? eCfg.driveAmount ?? 0,
        chorusMix: savedLocal.chorusMix ?? eCfg.chorusMix ?? 0,
        delayMix: savedLocal.delayMix ?? eCfg.delayMix ?? 0,
        reverbMix: savedLocal.reverbMix ?? eCfg.reverbMix ?? 0,
        eq: {
          low: localEq.low ?? eq.low ?? eCfg.lowDb ?? 0,
          mid: localEq.mid ?? eq.mid ?? eCfg.midDb ?? 0,
          high: localEq.high ?? eq.high ?? eCfg.highDb ?? 0
        }
      };
    } catch (_) {
      return {
        octaveShift: savedLocal.octaveShift ?? 0,
        volume: savedLocal.volume ?? 0.9,
        cutoffHz: savedLocal.cutoffHz ?? 18000,
        driveAmount: savedLocal.driveAmount ?? 0,
        chorusMix: savedLocal.chorusMix ?? 0,
        delayMix: savedLocal.delayMix ?? 0,
        reverbMix: savedLocal.reverbMix ?? 0,
        eq: Object.assign({ low: 0, mid: 0, high: 0 }, savedLocal.eq || {})
      };
    }
  }

  function setStyleEdit(ch, patch) {
    const chNum = Number(ch);
    const prev = getStyleEdit(chNum);
    const next = Object.assign({}, prev, patch || {});
    localChannelEdit.set(chNum, next);
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      const audio = host && host.getAudio ? host.getAudio() : null;
      if (audio && audio.setChannelEditConfig) {
        const enginePatch = {};
        if ("volume" in patch) enginePatch.volume = patch.volume;
        if ("octaveShift" in patch) enginePatch.octave = patch.octaveShift;
        if ("cutoffHz" in patch) enginePatch.cutoffHz = patch.cutoffHz;
        if ("driveAmount" in patch) enginePatch.driveAmount = patch.driveAmount;
        if ("chorusMix" in patch) enginePatch.chorusMix = patch.chorusMix;
        if ("delayMix" in patch) enginePatch.delayMix = patch.delayMix;
        if ("reverbMix" in patch) enginePatch.reverbMix = patch.reverbMix;
        if (Object.keys(enginePatch).length) audio.setChannelEditConfig(chNum, enginePatch);
      }
      if (sty && sty.updateChannelEditConfig) sty.updateChannelEditConfig(chNum, patch, audio);
    } catch (_) {}
  }

  function setStyleEq(ch, band, dbValue) {
    const chNum = Number(ch);
    const prev = getStyleEdit(chNum);
    const nextEq = Object.assign({}, prev.eq, { [band]: dbValue });
    localChannelEdit.set(chNum, Object.assign({}, prev, { eq: nextEq }));
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      const audio = host && host.getAudio ? host.getAudio() : null;
      if (sty && sty.setChannelEq) sty.setChannelEq(chNum, band, dbValue, audio);
      if (audio && audio.setChannelEditConfig) {
        const eqMap = { low: "lowDb", mid: "midDb", high: "highDb" };
        if (eqMap[band]) audio.setChannelEditConfig(chNum, { [eqMap[band]]: dbValue });
      }
    } catch (_) {}
  }

  function resetStyleEdit(ch) {
    const chNum = Number(ch);
    localChannelEdit.delete(chNum);
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      const audio = host && host.getAudio ? host.getAudio() : null;
      if (sty && sty.resetChannelEditConfig) sty.resetChannelEditConfig(chNum, audio);
      if (audio && audio.resetChannelEditConfig) audio.resetChannelEditConfig(chNum);
    } catch (_) {}
  }

  function formatNote(midiNote) {
    if (host && host.formatNoteName) return host.formatNoteName(midiNote);
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const n = Math.max(0, Math.min(127, Number(midiNote) || 60));
    return names[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
  }

  function triggerPreviewSound(ch, noteNum) {
    try {
      getAudioCtx();
      const audio = host && host.getAudio ? host.getAudio() : null;
      const cleanNote = normalizeCreatorNote(ch, noteNum);
      if (playCustomSample(ch, cleanNote, 100)) return;
      if (ch === 10 || ch === 9) {
        if (audio && audio.playDrum) audio.playDrum(cleanNote, 100, ch);
        else if (audio && audio.play61KeyDrum) audio.play61KeyDrum(cleanNote, 100, ch);
      } else {
        playMelodicFallback(ch, cleanNote, 100);
      }
    } catch (_) {}
  }

  async function loadWavForChannelNote(ch, noteNum, file) {
    if (!file) return;
    const chNum = Number(ch);
    const targetNote = normalizeCreatorNote(chNum, noteNum);
    const isDrum = chNum === 10 || chNum === 9;
    const samples = host && host.getSamples ? host.getSamples() : null;
    let loaded = false;

    try {
      const ctx = getAudioCtx();
      if (ctx && ctx.state === "suspended" && ctx.resume) await ctx.resume().catch(() => {});
      if (isDrum && samples && samples.loadDrumWavFile) {
        await samples.loadDrumWavFile(targetNote, file);
        loaded = true;
      }
      const arrayBuf = await file.arrayBuffer();
      if (ctx) {
        const decoded = await decodeBufferFallback(ctx, arrayBuf);
        if (decoded) {
          const cleanName = file.name || ("Sample " + targetNote);
          if (isDrum) {
            customDrumBuffers.set(targetNote, decoded);
            customDrumMeta.set(targetNote, cleanName);
            customDrumRaw.set(targetNote, { name: cleanName, buffer: arrayBuf.slice(0) });
            await saveSampleToDb("drum:" + targetNote, "drum", chNum, targetNote, cleanName, arrayBuf, targetNote);
          } else {
            const key = chNum + ":" + targetNote;
            const chKey = chNum + ":channel";
            customMelodicBuffers.set(key, decoded);
            customMelodicMeta.set(key, cleanName);
            customMelodicRootNote.set(key, targetNote);
            customMelodicBuffers.set(chKey, decoded);
            customMelodicMeta.set(chKey, cleanName);
            customMelodicRootNote.set(chKey, targetNote);
            customMelodicRaw.set(key, { ch: chNum, note: targetNote, rootNote: targetNote, name: cleanName, buffer: arrayBuf.slice(0) });
            await saveSampleToDb("mel:" + key, "melodic", chNum, targetNote, cleanName, arrayBuf, targetNote);
          }
          loaded = true;
        }
      }
      if (isDrum) state.selectedDrumPieceNote = targetNote;
      else state.selectedNote = targetNote;
      state.lastWavStatus = loaded ? ("Guardado CH" + chNum + ": " + (file.name || "WAV")) : "Error WAV";
      if (loaded) {
        playCustomSample(chNum, targetNote, 110);
        await saveStyleWithBackup();
      }
      render();
    } catch (_) {
      state.lastWavStatus = "Error cargando WAV";
      render();
    }
  }

  function ensureStepArray(sty, secName, ch, stepIdx) {
    if (!sty) return null;
    try {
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
      if (!Array.isArray(sty.patterns[secName][ch][stepIdx])) sty.patterns[secName][ch][stepIdx] = [];
      return sty.patterns[secName][ch][stepIdx];
    } catch (_) { return null; }
  }

  function getChannelPattern(secName, ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    const section = secName || ((host && host.getAppState && host.getAppState().currentSection) || "MAIN A");
    const arr = sty && sty.patterns && sty.patterns[section] ? sty.patterns[section][Number(ch)] : null;
    if (!Array.isArray(arr)) return null;
    if (Number(ch) === 11) {
      return arr.map((stepNotes) => (Array.isArray(stepNotes) ? stepNotes.map((n) => fitPsrBassRange(n)) : []));
    }
    return arr;
  }

  function copyChannelPattern(secName, ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty) {
      state.lastWavStatus = "Sin estilo activo";
      return false;
    }
    const maxSteps = getTotalStepsForSection(secName);
    const copiedSteps = [];
    let noteCount = 0;

    for (let s = 0; s < maxSteps; s++) {
      const notes = ensureStepArray(sty, secName, ch, s);
      const list = Array.isArray(notes) ? notes.map((n) => normalizeCreatorNote(ch, n)) : [];
      copiedSteps[s] = list;
      noteCount += list.length;
    }

    clipboardPattern = {
      sourceCh: Number(ch),
      sourceSection: secName,
      steps: copiedSteps
    };
    state.lastWavStatus = "Copiado CH" + ch + " (" + noteCount + " notas)";
    return true;
  }

  function pasteChannelPattern(secName, ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty || !clipboardPattern || !Array.isArray(clipboardPattern.steps)) {
      state.lastWavStatus = "Primero pulsa COPIAR";
      return false;
    }
    const total = clipboardPattern.steps.length;
    let pastedCount = 0;

    for (let s = 0; s < total; s++) {
      const targetStepArr = ensureStepArray(sty, secName, ch, s);
      if (Array.isArray(targetStepArr)) {
        const srcNotes = Array.isArray(clipboardPattern.steps[s])
          ? clipboardPattern.steps[s].map((n) => normalizeCreatorNote(ch, n))
          : [];
        targetStepArr.splice(0, targetStepArr.length, ...srcNotes);
        pastedCount += srcNotes.length;
      }
    }

    state.lastWavStatus = "Pegado en CH" + ch + " (" + pastedCount + " notas)";
    return true;
  }

  function duplicateBar1ToCurrentAndAll(secName, ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty) return false;
    const b1Len = getBarStepLength(0);
    for (let barIdx = 1; barIdx < state.barsCount; barIdx++) {
      const dstStart = getBarStartStep(barIdx);
      const dstLen = getBarStepLength(barIdx);
      for (let stepInBar = 0; stepInBar < dstLen; stepInBar++) {
        const rawSrc = ensureStepArray(sty, secName, ch, stepInBar % b1Len) || [];
        const srcNotes = rawSrc.map((n) => normalizeCreatorNote(ch, n));
        const dstNotes = ensureStepArray(sty, secName, ch, dstStart + stepInBar);
        if (Array.isArray(dstNotes)) {
          dstNotes.splice(0, dstNotes.length, ...srcNotes);
        }
      }
    }
    state.lastWavStatus = "Duplicado B1 en CH" + ch;
    return true;
  }

  function clearBarPattern(secName, ch, barIdx) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty) return false;
    const start = getBarStartStep(barIdx);
    const len = getBarStepLength(barIdx);
    for (let i = 0; i < len; i++) {
      const stepArr = ensureStepArray(sty, secName, ch, start + i);
      if (Array.isArray(stepArr)) stepArr.splice(0, stepArr.length);
    }
    state.lastWavStatus = "Limpio B" + (Number(barIdx) + 1) + " CH" + ch;
    return true;
  }

  function clearEntireChannelPattern(secName, ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty) return false;
    const maxSteps = getTotalStepsForSection(secName);
    for (let s = 0; s < maxSteps; s++) {
      const stepArr = ensureStepArray(sty, secName, ch, s);
      if (Array.isArray(stepArr)) stepArr.splice(0, stepArr.length);
    }
    state.lastWavStatus = "Limpio todo CH" + ch;
    return true;
  }

  function syncFullscreen(active) {
    state.active = Boolean(active);
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      if (sty) sty.creatorFullScreen = state.active;
    } catch (_) {}
    const root = ensureOverlayElement();
    root.hidden = !state.active;
    if (state.active) {
      root.style.display = "flex";
      root.style.flexDirection = "column";
      root.style.position = "fixed";
      root.style.inset = "0";
      root.style.zIndex = "99999";
      root.style.background = "#0c121d";
      root.style.color = "#eef3fb";
      root.style.overflow = "auto";
    } else {
      root.style.display = "none";
      clearPlayheadHighlights();
    }
    try { document.body.style.overflow = state.active ? "hidden" : ""; } catch (_) {}
  }

  function toggleStepCellVisual(stepIdx, noteNum, activeNow) {
    const root = ensureOverlayElement();
    const cell = root.querySelector('.seq-cell[data-step="' + stepIdx + '"][data-note="' + noteNum + '"]');
    if (cell) {
      const shortName = formatNote(noteNum);
      cell.classList.toggle("has-note", activeNow);
      cell.style.background = activeNow ? "#22c55e" : "";
      cell.style.borderColor = activeNow ? "#4ade80" : "";
      cell.style.color = activeNow ? "#062010" : "";
      cell.style.fontWeight = activeNow ? "700" : "";
      cell.style.fontSize = activeNow ? "9px" : "";
      cell.textContent = activeNow ? shortName : "";
    }
  }

  function updatePlayhead(stepIndex) {
    if (!state.active) return;
    const secName = (host && host.getAppState && host.getAppState().currentSection) || "MAIN A";
    const totalSteps = getTotalStepsForSection(secName);
    const rawStep = Number(stepIndex);
    const numericStep = totalSteps > 0 ? (((rawStep % totalSteps) + totalSteps) % totalSteps) : rawStep;
    if (numericStep === lastPlayheadStep) return;
    clearPlayheadHighlights();
    const nextCells = playheadCellsByStep.get(numericStep);
    if (nextCells && nextCells.length) {
      for (let i = 0; i < nextCells.length; i++) nextCells[i].classList.add("step-playhead");
      activePlayheadList = nextCells;
      lastPlayheadStep = numericStep;
    }
  }

  function handleLiveKeyDown(rawNote, note, velocity, voiceKey) {
    if (!state.active || !state.liveRec || !(host && host.getAppState && host.getAppState().isPlaying)) return false;
    try {
      const audio = host.getAudio();
      const sty = host.getSty();
      const appState = host.getAppState();
      const totalSteps = getTotalStepsForSection(appState.currentSection);
      const qStep = quantizeStep(appState.currentStep, totalSteps, audio);
      const cleanNote = normalizeCreatorNote(state.channel, note);
      const stepArr = ensureStepArray(sty, appState.currentSection, state.channel, qStep);
      if (Array.isArray(stepArr) && !stepArr.includes(cleanNote)) stepArr.push(cleanNote);
      if (!playCustomSample(state.channel, cleanNote, velocity)) {
        if (state.channel === 10 || state.channel === 9) {
          if (audio && audio.play61KeyDrum) audio.play61KeyDrum(rawNote, velocity, state.channel);
        } else {
          playMelodicFallback(state.channel, cleanNote, velocity);
        }
      }
      toggleStepCellVisual(qStep, cleanNote, true);
      return true;
    } catch (_) { return false; }
  }

  function toggleOrSetStepNote(secName, ch, stepIdx, noteNum) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty) {
      state.lastWavStatus = "Error: motor de estilo no conectado";
      render();
      return false;
    }

    const audio = host && host.getAudio ? host.getAudio() : null;
    const totalSteps = getTotalStepsForSection(secName);
    const targetStep = quantizeStep(stepIdx, totalSteps, audio);

    const cleanNote = normalizeCreatorNote(ch, noteNum);
    state.selectedNote = cleanNote;
    const stepList = ensureStepArray(sty, secName, ch, targetStep);
    if (!Array.isArray(stepList)) {
      state.lastWavStatus = "Error: no se pudo crear paso " + targetStep;
      render();
      return false;
    }

    const idx = stepList.indexOf(cleanNote);
    let activeNow = false;

    if (state.deleteOneMode) {
      if (idx >= 0) stepList.splice(idx, 1);
      activeNow = false;
    } else if (idx >= 0) {
      stepList.splice(idx, 1);
      activeNow = false;
    } else {
      stepList.push(cleanNote);
      activeNow = true;
    }

    state.lastWavStatus = (activeNow ? "Nota " : "Quitada ") + formatNote(cleanNote) + " (P" + (targetStep + 1) + ")";
    toggleStepCellVisual(targetStep, cleanNote, activeNow);
    if (activeNow) {
      triggerPreviewSound(ch, cleanNote);
    }
    return activeNow;
  }

  // En CH11 muestra rango Yamaha PSR-SX: G3 (55) arriba hasta E1 (28) abajo (28 teclas, con C2=36 como tónica central)
  function buildRowsForChannel(ch, isDrumCh, effectiveOctave) {
    if (isDrumCh) {
      return DRUM_PIECES.map((p) => ({ note: p.note, label: p.name, shortLabel: p.name }));
    }
    if (Number(ch) === 11) {
      const rows = [];
      for (let n = PSR_BASS_MAX_NOTE; n >= PSR_BASS_MIN_NOTE; n--) {
        const name = formatNote(n);
        const tag = n === PSR_BASS_DEFAULT_NOTE ? " [ROOT]" : "";
        rows.push({ note: n, label: name + tag, shortLabel: name });
      }
      return rows;
    }
    const baseMidi = Math.max(0, Math.min(91, Number(effectiveOctave) * 12));
    return MELODIC_SEMITONES_3_OCT.map((semi) => {
      const midi = Math.max(0, Math.min(127, baseMidi + semi));
      const baseName = formatNote(midi);
      return { note: midi, label: baseName, shortLabel: baseName };
    });
  }

  function render() {
    const target = ensureOverlayElement();
    syncFullscreen(true);
    try {
      clearPlayheadHighlights();
      const audio = host && host.getAudio ? host.getAudio() : null;
      const sty = host && host.getSty ? host.getSty() : null;
      const rawApp = host && host.getAppState ? host.getAppState() : {};
      const currentChord = getCurrentChordName();
      const appState = {
        currentSection: rawApp.currentSection || "MAIN A",
        currentChord,
        isPlaying: Boolean(rawApp.isPlaying),
        tempo: Number(rawApp.tempo) || 100,
        currentStep: Number(rawApp.currentStep) || 0
      };

      const secName = appState.currentSection;
      syncBarsCountFromHost(secName);

      const ch = state.channel;
      const isDrumCh = ch === 10 || ch === 9;
      const activeChMeta = CREATOR_CHANNELS.find((c) => c.ch === ch) || { ch, label: "CH " + ch };
      const isTriplet = Boolean(state.tripletBars[state.bar]);
      const barLen = getBarStepLength(state.bar);
      const barStartStep = getBarStartStep(state.bar);
      const qCfg = getQuantizeState(audio);

      const activeTargetNote = isDrumCh
        ? state.selectedDrumPieceNote
        : normalizeCreatorNote(ch, state.selectedNote);
      const styleCh = isStyleChannel(ch) ? ch : (isStyleChannel(state.styleEditorChannel) ? state.styleEditorChannel : 11);
      const styleEditCfg = getStyleEdit(styleCh);
      const pieceFx = getPieceFx(ch, activeTargetNote);

      const effectiveOctave = ch === 11 ? 0 : Math.max(0, Math.min(8, Number(state.melodicOctave) || 0));
      const rowNotes = buildRowsForChannel(ch, isDrumCh, effectiveOctave);

      const stepIndices = Array.from({ length: barLen }, (_, idx) => idx);

      target.innerHTML =
        '<div class="daw-creator-app" style="display:flex;flex-direction:column;gap:8px;padding:10px;min-height:100%;">' +
          '<div class="daw-topbar" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
            '<div class="daw-brand-group">' +
              '<span class="daw-badge">STYLE CREATOR</span> ' +
              '<span class="daw-project-meta">' + activeChMeta.label + ' • <strong>' + secName + '</strong> • <strong>' + appState.currentChord + '</strong>' + (ch === 11 ? ' • PSR-SX BASS E1–G3 (Root C2)' : ' • OCT ' + effectiveOctave + ' (' + rowNotes.length + ' teclas)') + '</span>' +
            '</div>' +
            '<div class="daw-transport-inline">' +
              '<button type="button" id="dawStartStop" class="hw-btn small led-blue ' + (appState.isPlaying ? "active" : "") + '">' + (appState.isPlaying ? "STOP" : "PLAY") + '</button> ' +
              '<button type="button" id="dawTempoDown" class="hw-btn small">-</button> ' +
              '<span class="daw-bpm-readout">' + appState.tempo + '</span> ' +
              '<button type="button" id="dawTempoUp" class="hw-btn small">+</button>' +
            '</div>' +
            '<button type="button" id="creatorExitToMainBtn" class="hw-btn small led-amber active daw-switch-main-btn">PANEL PRINCIPAL</button>' +
          '</div>' +

          '<div class="daw-subbar">' +
            '<div class="daw-mini-pills">' +
              STYLE_SECTIONS.map((s) => '<button type="button" class="daw-pill-btn ' + (s === secName ? "active" : "") + '" data-creator-sec="' + s + '">' + s + '</button>').join("") +
            '</div>' +
            '<div class="daw-mini-pills">' +
              STYLE_CHORDS.map((c) => '<button type="button" class="daw-pill-btn ' + (c === appState.currentChord ? "active" : "") + '" data-creator-chord="' + c + '">' + c + '</button>').join("") +
            '</div>' +
          '</div>' +

          '<div class="daw-toolbar" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">' +
            '<select id="creatorChSelect" class="tft-select-sm">' +
              CREATOR_CHANNELS.map((c) => '<option value="' + c.ch + '" ' + (c.ch === ch ? "selected" : "") + '>' + c.label + '</option>').join("") +
            '</select>' +
            '<button type="button" id="creatorBarPrev" class="hw-btn small">&lt;</button>' +
            '<span class="daw-bar-pill">B' + (state.bar + 1) + '/' + state.barsCount + '</span>' +
            '<button type="button" id="creatorBarNext" class="hw-btn small">&gt;</button>' +
            '<button type="button" id="creatorAddBar" class="hw-btn small">+BAR</button>' +
            (!isDrumCh && ch !== 11 ? (
              '<button type="button" id="creatorMelOctDown" class="hw-btn small">OCT-</button>' +
              '<span class="daw-bar-pill">OCT ' + effectiveOctave + '</span>' +
              '<button type="button" id="creatorMelOctUp" class="hw-btn small">OCT+</button>'
            ) : (ch === 11 ? '<span class="daw-bar-pill">PSR-SX E1–G3 (' + formatNote(activeTargetNote) + ')</span>' : "")) +
            '<button type="button" id="creatorToggleTriplet" class="hw-btn small ' + (isTriplet ? "active led-amber" : "") + '">3-TPL</button>' +
            '<button type="button" id="creatorDeleteMode" class="hw-btn small ' + (state.deleteOneMode ? "active led-red" : "") + '">' + (state.deleteOneMode ? "BORRAR 1" : "LAPIZ") + '</button>' +
            '<button type="button" id="creatorLiveRecBtn" class="hw-btn small ' + (state.liveRec ? "active led-red" : "") + '">REC</button>' +
            '<button type="button" id="creatorQuantizeBtn" class="hw-btn small ' + (qCfg.enabled ? "active led-blue" : "") + '">Q:' + qCfg.resolution + (qCfg.enabled ? " ON" : " OFF") + '</button>' +
            '<button type="button" id="toggleVerticalMixFaders" class="hw-btn small ' + (state.showMixFaders ? "active led-blue" : "") + '">FADERS CH</button>' +
            '<button type="button" id="toggleVerticalPieceFaders" class="hw-btn small ' + (state.showPieceFaders ? "active led-amber" : "") + '">FADERS PIEZA</button>' +
            '<button type="button" id="creatorDupBar1" class="hw-btn small">DUP B1</button>' +
            '<button type="button" id="creatorCopyCh" class="hw-btn small ' + (clipboardPattern ? "active" : "") + '">COPIAR</button>' +
            '<button type="button" id="creatorPasteCh" class="hw-btn small ' + (clipboardPattern ? "led-blue" : "") + '">PEGAR</button>' +
            '<button type="button" id="creatorClearBar" class="hw-btn small">LIMPIAR B</button>' +
            '<button type="button" id="creatorClearAllCh" class="hw-btn small led-red">LIMPIAR CH</button>' +
            '<button type="button" id="creatorSaveStyle" class="hw-btn small led-blue active">GUARDAR</button>' +
            '<button type="button" id="creatorExportSty" class="hw-btn small">.STY</button>' +
            '<label class="file-chip">+ WAV (' + activeTargetNote + ')<input type="file" id="creatorDrumWavInput" accept="' + FILE_ACCEPT + '" /></label>' +
            (state.lastWavStatus ? '<span class="daw-bar-pill">' + state.lastWavStatus + '</span>' : "") +
          '</div>' +

          (state.showMixFaders ? (
            '<div class="v-fader-dock" style="display:flex;flex-direction:column;gap:6px;">' +
              '<div class="v-fader-dock-head">' +
                '<span>EDIT CH ' + styleCh + ' • OCT ' + (styleEditCfg.octaveShift > 0 ? ("+" + styleEditCfg.octaveShift) : styleEditCfg.octaveShift) + ' • FX</span>' +
                '<div class="tft-inline-group">' +
                  '<button type="button" id="styleChOctDown" class="hw-btn small">OCT-</button>' +
                  '<button type="button" id="styleChOctUp" class="hw-btn small">OCT+</button>' +
                  '<button type="button" id="styleChReset" class="hw-btn small">RESET</button>' +
                  '<button type="button" id="closeVerticalMixFaders" class="hw-btn small led-red">X</button>' +
                '</div>' +
              '</div>' +
              '<div class="v-fader-bank">' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((styleEditCfg.volume ?? 0.9) * 100) + '%</span><input type="range" class="v-fader-range" id="styleChVol" min="0" max="1.5" step="0.05" value="' + (styleEditCfg.volume ?? 0.9) + '" /><span class="v-fader-lbl">VOL</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + (styleEditCfg.eq.low ?? 0) + '</span><input type="range" class="v-fader-range" min="-12" max="12" step="0.5" value="' + (styleEditCfg.eq.low ?? 0) + '" data-style-ch-eq="low" /><span class="v-fader-lbl">LOW</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + (styleEditCfg.eq.mid ?? 0) + '</span><input type="range" class="v-fader-range" min="-12" max="12" step="0.5" value="' + (styleEditCfg.eq.mid ?? 0) + '" data-style-ch-eq="mid" /><span class="v-fader-lbl">MID</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + (styleEditCfg.eq.high ?? 0) + '</span><input type="range" class="v-fader-range" min="-12" max="12" step="0.5" value="' + (styleEditCfg.eq.high ?? 0) + '" data-style-ch-eq="high" /><span class="v-fader-lbl">HIGH</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + (Math.round((styleEditCfg.cutoffHz ?? 18000) / 100) / 10) + 'k</span><input type="range" class="v-fader-range" id="styleChCutoff" min="200" max="18000" step="100" value="' + (styleEditCfg.cutoffHz ?? 18000) + '" /><span class="v-fader-lbl">TONO</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((styleEditCfg.driveAmount ?? 0) * 100) + '%</span><input type="range" class="v-fader-range" id="styleChDrive" min="0" max="1" step="0.02" value="' + (styleEditCfg.driveAmount ?? 0) + '" /><span class="v-fader-lbl">DRIVE</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((styleEditCfg.chorusMix ?? 0) * 100) + '%</span><input type="range" class="v-fader-range" id="styleChChorus" min="0" max="1" step="0.02" value="' + (styleEditCfg.chorusMix ?? 0) + '" /><span class="v-fader-lbl">CHORUS</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((styleEditCfg.delayMix ?? 0) * 100) + '%</span><input type="range" class="v-fader-range" id="styleChDelay" min="0" max="1" step="0.02" value="' + (styleEditCfg.delayMix ?? 0) + '" /><span class="v-fader-lbl">DELAY</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((styleEditCfg.reverbMix ?? 0) * 100) + '%</span><input type="range" class="v-fader-range" id="styleChReverb" min="0" max="1" step="0.02" value="' + (styleEditCfg.reverbMix ?? 0) + '" /><span class="v-fader-lbl">REVERB</span></div>' +
              '</div>' +
            '</div>'
          ) : "") +

          (state.showPieceFaders ? (
            '<div class="v-fader-dock" style="display:flex;flex-direction:column;gap:6px;">' +
              '<div class="v-fader-dock-head">' +
                '<span>EDIT PIEZA CH ' + ch + ' • MIDI ' + activeTargetNote + '</span>' +
                '<div class="tft-inline-group">' +
                  '<label class="file-chip" style="padding:2px 6px;font-size:9px;">WAV PIEZA<input type="file" id="dockPieceWavInput" accept="' + FILE_ACCEPT + '" /></label>' +
                  '<button type="button" id="sampleDrumMute" class="hw-btn small ' + (pieceFx.mute ? "active led-red" : "") + '">' + (pieceFx.mute ? "MUTE" : "ON") + '</button>' +
                  '<button type="button" id="closeVerticalPieceFaders" class="hw-btn small led-red">X</button>' +
                '</div>' +
              '</div>' +
              '<div class="v-fader-bank">' +
                '<div class="v-fader-col"><span class="v-fader-val">' + (pieceFx.tuneSemis ?? 0) + 'st</span><input type="range" class="v-fader-range" id="sampleDrumTune" min="-12" max="12" step="1" value="' + (pieceFx.tuneSemis ?? 0) + '" /><span class="v-fader-lbl">TUNE</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((pieceFx.gain ?? 1) * 100) + '%</span><input type="range" class="v-fader-range" id="sampleDrumGain" min="0" max="1.5" step="0.05" value="' + (pieceFx.gain ?? 1) + '" /><span class="v-fader-lbl">GAIN</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + (Math.round((pieceFx.cutoffHz ?? 18000) / 100) / 10) + 'k</span><input type="range" class="v-fader-range" id="sampleDrumCutoff" min="200" max="18000" step="100" value="' + (pieceFx.cutoffHz ?? 18000) + '" /><span class="v-fader-lbl">TONO</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((pieceFx.reverbMix ?? 0) * 100) + '%</span><input type="range" class="v-fader-range" id="sampleDrumReverb" min="0" max="1" step="0.02" value="' + (pieceFx.reverbMix ?? 0) + '" /><span class="v-fader-lbl">REVERB</span></div>' +
              '</div>' +
            '</div>'
          ) : "") +

          '<div class="daw-arranger-pane" style="pointer-events:auto;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;">' +
            '<div class="daw-matrix-inner" style="pointer-events:auto;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;">' +
              '<div class="daw-ruler">' +
                '<div class="daw-ruler-track-col" style="min-width:86px;flex-shrink:0;">TECLA</div>' +
                '<div class="daw-ruler-steps">' +
                  stepIndices.map((sIdx) => {
                    const isBeatMarker = isTriplet ? sIdx % 3 === 0 : sIdx % 4 === 0;
                    const beatNum = isTriplet ? Math.floor(sIdx / 3) + 1 : Math.floor(sIdx / 4) + 1;
                    return '<div class="daw-ruler-tick ' + (isBeatMarker ? "is-beat-tick" : "") + '">' + (isBeatMarker ? "B" + beatNum : (sIdx + 1)) + '</div>';
                  }).join("") +
                '</div>' +
              '</div>' +
              '<div class="seq-grid-scroll daw-grid-scroll" style="pointer-events:auto;position:relative;z-index:2;overflow:auto;max-height:72vh;padding:4px 0 32px 0;">' +
                rowNotes.map((rInfo) => {
                  const isSelectedRow = rInfo.note === activeTargetNote;
                  const hasWav = isDrumCh ? customDrumMeta.has(Number(rInfo.note)) : hasCustomSample(ch, rInfo.note);
                  const cellsHtml = stepIndices.map((idx) => {
                    const globalStep = barStartStep + idx;
                    const rawNotesAtStep = ensureStepArray(sty, secName, ch, globalStep) || [];
                    const notesAtStep = ch === 11 ? rawNotesAtStep.map((n) => fitPsrBassRange(n)) : rawNotesAtStep;
                    const hasNote = notesAtStep.includes(rInfo.note);
                    const isBeat = isTriplet ? idx % 3 === 0 : idx % 4 === 0;
                    const isPlayhead = appState.isPlaying && appState.currentStep === globalStep;
                    const activeStyle = hasNote
                      ? "background:#22c55e;border-color:#4ade80;color:#062010;font-weight:700;font-size:9px;"
                      : "";
                    return '<button type="button" title="' + rInfo.label + ' • Paso ' + (idx + 1) + '" class="seq-cell ' + (isBeat ? "is-beat" : "") + ' ' + (hasNote ? "has-note" : "") + ' ' + (isPlayhead ? "step-playhead" : "") + '" style="pointer-events:auto;min-height:26px;' + activeStyle + '" data-step="' + globalStep + '" data-note="' + rInfo.note + '">' + (hasNote ? rInfo.shortLabel : "") + '</button>';
                  }).join("");
                  return '<div class="seq-row daw-seq-row" style="display:flex;align-items:center;gap:2px;margin-bottom:2px;"><button type="button" class="seq-row-label daw-lane-btn ' + (isSelectedRow ? "active" : "") + '" style="min-width:86px;min-height:26px;flex-shrink:0;text-align:left;white-space:nowrap;" data-select-row-note="' + rInfo.note + '">' + rInfo.label + (hasWav ? " *" : "") + '</button>' + cellsHtml + '</div>';
                }).join("") +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';

      rebuildPlayheadIndex();

      target.querySelector("#creatorExitToMainBtn")?.addEventListener("click", () => {
        syncFullscreen(false);
        if (host && host.exitToMain) host.exitToMain();
      });

      target.querySelectorAll("[data-creator-sec]").forEach((btn) => {
        btn.addEventListener("click", () => {
          getAudioCtx();
          const nextSec = btn.dataset.creatorSec;
          if (sty) sty.currentSection = nextSec;
          if (host && host.setSection) host.setSection(nextSec);
          syncBarsCountFromHost(nextSec);
          render();
        });
      });

      target.querySelectorAll("[data-creator-chord]").forEach((btn) => {
        btn.addEventListener("click", () => {
          getAudioCtx();
          const nextChord = btn.dataset.creatorChord;
          if (sty && typeof sty.setChord === "function") sty.setChord(nextChord);
          else if (sty) sty.currentChord = nextChord;
          if (host && host.setChord) host.setChord(nextChord);
          render();
        });
      });

      target.querySelector("#dawStartStop")?.addEventListener("click", () => {
        getAudioCtx();
        if (host && host.toggleStartStop) host.toggleStartStop();
        render();
      });

      target.querySelector("#dawTempoDown")?.addEventListener("click", () => { if (host && host.setTempo) host.setTempo((host.getAppState().tempo || 100) - 1); render(); });
      target.querySelector("#dawTempoUp")?.addEventListener("click", () => { if (host && host.setTempo) host.setTempo((host.getAppState().tempo || 100) + 1); render(); });

      target.querySelector("#creatorChSelect")?.addEventListener("change", (e) => {
        getAudioCtx();
        state.channel = Number(e.target.value);
        if (state.channel === 11) {
          state.melodicOctave = 0;
          state.selectedNote = fitPsrBassRange(state.selectedNote);
        } else if (state.channel !== 10 && state.channel !== 9 && state.melodicOctave === 0) {
          state.melodicOctave = 2;
        }
        if (isStyleChannel(state.channel)) state.styleEditorChannel = state.channel;
        render();
      });

      target.querySelector("#creatorBarPrev")?.addEventListener("click", () => { state.bar = (state.bar + state.barsCount - 1) % state.barsCount; render(); });
      target.querySelector("#creatorBarNext")?.addEventListener("click", () => { state.bar = (state.bar + 1) % state.barsCount; render(); });
      target.querySelector("#creatorAddBar")?.addEventListener("click", () => {
        state.barsCount = Math.min(8, state.barsCount + 1);
        if (sty && typeof sty.setSectionBars === "function") sty.setSectionBars(secName, state.barsCount);
        else if (sty) {
          sty.sectionBars = sty.sectionBars || {};
          sty.sectionBars[secName] = state.barsCount;
        }
        state.bar = state.barsCount - 1;
        state.lastWavStatus = "Compases: " + state.barsCount + " (" + getTotalStepsForSection(secName) + " pasos)";
        render();
      });

      target.querySelector("#creatorMelOctDown")?.addEventListener("click", () => {
        state.melodicOctave = Math.max(0, state.melodicOctave - 1);
        state.selectedNote = normalizeCreatorNote(ch, Math.max(0, state.selectedNote - 12));
        render();
      });

      target.querySelector("#creatorMelOctUp")?.addEventListener("click", () => {
        state.melodicOctave = Math.min(8, state.melodicOctave + 1);
        state.selectedNote = normalizeCreatorNote(ch, Math.min(127, state.selectedNote + 12));
        render();
      });

      target.querySelector("#creatorToggleTriplet")?.addEventListener("click", () => { state.tripletBars[state.bar] = !state.tripletBars[state.bar]; render(); });
      target.querySelector("#creatorDeleteMode")?.addEventListener("click", () => { state.deleteOneMode = !state.deleteOneMode; render(); });
      target.querySelector("#creatorLiveRecBtn")?.addEventListener("click", () => { getAudioCtx(); state.liveRec = !state.liveRec; render(); });

      target.querySelector("#creatorQuantizeBtn")?.addEventListener("click", () => {
        const order = ["1/8", "1/16", "1/12", "1/4"];
        const currentIdx = order.indexOf(qCfg.resolution);
        let nextEnabled = qCfg.enabled;
        let nextRes = qCfg.resolution;

        if (!qCfg.enabled) {
          nextEnabled = true;
          nextRes = "1/8";
        } else if (currentIdx >= 0 && currentIdx < order.length - 1) {
          nextEnabled = true;
          nextRes = order[currentIdx + 1];
        } else {
          nextEnabled = false;
          nextRes = "1/8";
        }

        if (audio && typeof audio.setQuantizeConfig === "function") {
          audio.setQuantizeConfig({ enabled: nextEnabled, resolution: nextRes });
        }
        state.lastWavStatus = nextEnabled ? ("Quantize ON (" + nextRes + ")") : "Quantize OFF";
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
        setStyleEdit(styleCh, { octaveShift: Math.max(-4, (styleEditCfg.octaveShift || 0) - 1) });
        render();
      });

      target.querySelector("#styleChOctUp")?.addEventListener("click", () => {
        setStyleEdit(styleCh, { octaveShift: Math.min(4, (styleEditCfg.octaveShift || 0) + 1) });
        render();
      });

      const bindPercentFader = (selector, key) => {
        target.querySelector(selector)?.addEventListener("input", (e) => {
          const val = Number(e.target.value);
          setStyleEdit(styleCh, { [key]: val });
          const lbl = e.target.parentElement?.querySelector(".v-fader-val");
          if (lbl) lbl.textContent = Math.round(val * 100) + "%";
        });
      };

      bindPercentFader("#styleChVol", "volume");
      bindPercentFader("#styleChDrive", "driveAmount");
      bindPercentFader("#styleChChorus", "chorusMix");
      bindPercentFader("#styleChDelay", "delayMix");
      bindPercentFader("#styleChReverb", "reverbMix");

      target.querySelector("#styleChCutoff")?.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        setStyleEdit(styleCh, { cutoffHz: val });
        const lbl = e.target.parentElement?.querySelector(".v-fader-val");
        if (lbl) lbl.textContent = (Math.round(val / 100) / 10) + "k";
      });

      target.querySelectorAll("[data-style-ch-eq]").forEach((slider) => {
        slider.addEventListener("input", (e) => {
          const val = Number(e.target.value);
          setStyleEq(styleCh, e.target.dataset.styleChEq, val);
          const lbl = e.target.parentElement?.querySelector(".v-fader-val");
          if (lbl) lbl.textContent = String(val);
        });
      });

      target.querySelector("#styleChReset")?.addEventListener("click", () => {
        resetStyleEdit(styleCh);
        render();
      });

      target.querySelector("#dockPieceWavInput")?.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) await loadWavForChannelNote(ch, activeTargetNote, file);
      });

      target.querySelector("#sampleDrumTune")?.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        updatePieceFx(ch, activeTargetNote, { tuneSemis: val });
        const lbl = e.target.parentElement?.querySelector(".v-fader-val");
        if (lbl) lbl.textContent = val + "st";
      });

      target.querySelector("#sampleDrumGain")?.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        updatePieceFx(ch, activeTargetNote, { gain: val });
        const lbl = e.target.parentElement?.querySelector(".v-fader-val");
        if (lbl) lbl.textContent = Math.round(val * 100) + "%";
      });

      target.querySelector("#sampleDrumCutoff")?.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        updatePieceFx(ch, activeTargetNote, { cutoffHz: val });
        const lbl = e.target.parentElement?.querySelector(".v-fader-val");
        if (lbl) lbl.textContent = (Math.round(val / 100) / 10) + "k";
      });

      target.querySelector("#sampleDrumReverb")?.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        updatePieceFx(ch, activeTargetNote, { reverbMix: val });
        const lbl = e.target.parentElement?.querySelector(".v-fader-val");
        if (lbl) lbl.textContent = Math.round(val * 100) + "%";
      });

      target.querySelector("#sampleDrumMute")?.addEventListener("click", () => {
        updatePieceFx(ch, activeTargetNote, { mute: !pieceFx.mute });
        render();
      });

      target.querySelector("#creatorDupBar1")?.addEventListener("click", () => {
        duplicateBar1ToCurrentAndAll(secName, ch);
        render();
      });

      target.querySelector("#creatorCopyCh")?.addEventListener("click", () => {
        copyChannelPattern(secName, ch);
        render();
      });

      target.querySelector("#creatorPasteCh")?.addEventListener("click", () => {
        pasteChannelPattern(secName, ch);
        render();
      });

      target.querySelector("#creatorClearBar")?.addEventListener("click", () => {
        clearBarPattern(secName, ch, state.bar);
        render();
      });

      target.querySelector("#creatorClearAllCh")?.addEventListener("click", () => {
        clearEntireChannelPattern(secName, ch);
        render();
      });

      target.querySelector("#creatorSaveStyle")?.addEventListener("click", async () => {
        await saveStyleWithBackup(secName);
        render();
      });

      target.querySelector("#creatorExportSty")?.addEventListener("click", () => {
        if (!sty || !sty.exportStyBlob) return;
        const blob = sty.exportStyBlob(host && host.getAppState ? (host.getAppState().tempo || 100) : 100);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = ((sty.styleName || "estilo").toLowerCase().replace(/[^a-z0-9]+/gi, "_")) + ".sty";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });

      target.querySelector("#creatorDrumWavInput")?.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) await loadWavForChannelNote(ch, activeTargetNote, file);
      });

      target.querySelectorAll("[data-select-row-note]").forEach((lbl) => {
        lbl.addEventListener("click", () => {
          getAudioCtx();
          const n = normalizeCreatorNote(ch, Number(lbl.dataset.selectRowNote));
          state.selectedNote = n;
          state.selectedDrumPieceNote = n;
          state.lastWavStatus = "Nota seleccionada: " + formatNote(n);
          triggerPreviewSound(ch, n);
          render();
        });
      });

      const gridScrollEl = target.querySelector(".daw-grid-scroll");
      if (gridScrollEl) {
        gridScrollEl.addEventListener("click", (e) => {
          const cell = e.target && e.target.closest ? e.target.closest(".seq-cell") : null;
          if (!cell || !gridScrollEl.contains(cell)) return;
          e.preventDefault();
          e.stopPropagation();
          getAudioCtx();
          const stepVal = Number(cell.dataset.step);
          const noteVal = Number(cell.dataset.note);
          if (!Number.isFinite(stepVal) || !Number.isFinite(noteVal)) return;
          toggleOrSetStepNote(secName, ch, stepVal, noteVal);
        });
      }
    } catch (err) {
      target.innerHTML = '<div style="padding:12px;color:#fff;">Error StyleCreator: ' + (err && err.message ? err.message : "fallo") + '</div>';
    }
  }

  window.StyleCreatorApp = {
    mount(hostApi) {
      host = hostApi;
      ensureOverlayElement();
      restoreSamplesFromDb();
    },
    isActive() { return state.active; },
    getBarStepsCount(barIndex) { return getBarStepLength(barIndex); },
    getBarsCount() { return state.barsCount; },
    getTotalSectionSteps(secName) {
      const sec = secName || ((host && host.getAppState && host.getAppState().currentSection) || "MAIN A");
      return getTotalStepsForSection(sec);
    },
    getChannel() { return state.channel; },
    getChannelPattern,
    get patterns() {
      const sty = host && host.getSty ? host.getSty() : null;
      return sty && sty.patterns ? sty.patterns : {};
    },
    enter() { getAudioCtx(); syncFullscreen(true); render(); },
    exit() { syncFullscreen(false); },
    render,
    updatePlayhead,
    handleLiveKeyDown,
    hasCustomSample,
    playCustomSample,
    playMelodicFallback,
    triggerSequencerNote,
    midiToExactFreq,
    normalizeCreatorNote,
    playCustomDrumBuffer: (noteNum, velocity) => playCustomSample(10, noteNum, velocity),
    saveStyleWithBackup,
    hydrateFromStyleData,
    loadSavedStyleByName
  };
})();
