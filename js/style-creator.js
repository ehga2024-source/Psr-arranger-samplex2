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

  const MELODIC_SEMITONES_2_OCT = [24, 23, 21, 19, 17, 16, 14, 12, 11, 9, 7, 5, 4, 2, 1, 0];
  const FILE_ACCEPT = "audio/*,.wav,.wave,.mp3,.ogg,.m4a";
  const DB_NAME = "StyleCreatorWavStoreV2";
  const DB_SAMPLES_STORE = "samples";
  const DB_STYLES_STORE = "styles";
  const MEMORY_BACKUP_KEY = "_scStyleMemoryBackupV1";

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

  function cloneObj(obj) {
    if (!obj) return {};
    try { return JSON.parse(JSON.stringify(obj)); } catch (_) { return {}; }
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
      if (ctx) return ctx;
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
      const nNum = Number(rec.note);
      const rNote = Number(rec.rootNote ?? nNum);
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
      currentChord: rawApp.currentChord || "C",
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
    return next;
  }

  function findMelodicSampleForChannel(ch, targetNote) {
    const chNum = Number(ch);
    const nNum = Number(targetNote);
    const exactKey = chNum + ":" + nNum;
    if (customMelodicBuffers.has(exactKey)) {
      return { buffer: customMelodicBuffers.get(exactKey), meta: customMelodicMeta.get(exactKey), rootNote: customMelodicRootNote.get(exactKey) ?? nNum };
    }
    const chKey = chNum + ":channel";
    if (customMelodicBuffers.has(chKey)) {
      return { buffer: customMelodicBuffers.get(chKey), meta: customMelodicMeta.get(chKey), rootNote: customMelodicRootNote.get(chKey) ?? 60 };
    }
    for (const [k, buf] of customMelodicBuffers.entries()) {
      if (k.startsWith(chNum + ":")) {
        return { buffer: buf, meta: customMelodicMeta.get(k), rootNote: customMelodicRootNote.get(k) ?? 60 };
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

  function playCustomSample(ch, noteNum, velocity) {
    try {
      const chNum = Number(ch);
      const nNum = Number(noteNum);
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
        rootNote = found.rootNote;
        const fx = getPieceFx(chNum, rootNote);
        if (fx.mute) return true;
        semis = (nNum - rootNote) + Number(fx.tuneSemis || 0);
      }

      if (ctx.state === "suspended" && ctx.resume) ctx.resume().catch(() => {});
      const fx = getPieceFx(chNum, rootNote);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      if (semis !== 0) {
        src.playbackRate.value = Math.max(0.25, Math.min(4, Math.pow(2, semis / 12)));
      }
      const gainNode = ctx.createGain();
      const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 100));
      gainNode.gain.value = Math.max(0, Math.min(2, velScale * (Number(fx.gain) || 1)));

      const cutoff = Number(fx.cutoffHz || 18000);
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
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      const audio = host && host.getAudio ? host.getAudio() : null;
      const eCfg = audio && audio.getChannelEditConfig ? (audio.getChannelEditConfig(ch) || {}) : {};
      const sCfg = sty && sty.getChannelEditConfig ? (sty.getChannelEditConfig(ch) || {}) : {};
      const eq = sCfg.eq || {};
      return {
        octaveShift: sCfg.octaveShift ?? eCfg.octave ?? 0,
        volume: sCfg.volume ?? eCfg.volume ?? 0.9,
        cutoffHz: eCfg.cutoffHz ?? 18000,
        driveAmount: eCfg.driveAmount ?? 0,
        chorusMix: eCfg.chorusMix ?? 0,
        delayMix: eCfg.delayMix ?? 0,
        reverbMix: eCfg.reverbMix ?? 0,
        eq: { low: eq.low ?? eCfg.lowDb ?? 0, mid: eq.mid ?? eCfg.midDb ?? 0, high: eq.high ?? eCfg.highDb ?? 0 }
      };
    } catch (_) {
      return { octaveShift: 0, volume: 0.9, cutoffHz: 18000, driveAmount: 0, chorusMix: 0, delayMix: 0, reverbMix: 0, eq: { low: 0, mid: 0, high: 0 } };
    }
  }

  function setStyleEdit(ch, patch) {
    try {
      const sty = host && host.getSty ? host.getSty() : null;
      const audio = host && host.getAudio ? host.getAudio() : null;
      if (audio && audio.setChannelEditConfig) audio.setChannelEditConfig(ch, patch);
      if (sty && sty.updateChannelEditConfig) sty.updateChannelEditConfig(ch, patch, audio);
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
      const audio = host && host.getAudio ? host.getAudio() : null;
      const sty = host && host.getSty ? host.getSty() : null;
      if (playCustomSample(ch, noteNum, 100)) return;
      if (ch === 10 || ch === 9) {
        if (audio && audio.playDrum) audio.playDrum(noteNum, 100, ch);
        else if (audio && audio.play61KeyDrum) audio.play61KeyDrum(noteNum, 100, ch);
      } else if (audio) {
        const prog = audio.getChannelProgram ? audio.getChannelProgram(ch, (sty && sty.channelPrograms ? sty.channelPrograms[ch] : 0) ?? 0) : 0;
        if (audio.playSynthInstrument) audio.playSynthInstrument(prog, noteNum, 0.22, 90, "accompaniment", ch);
        else if (audio.playNote) audio.playNote(noteNum, 0.22, 0.85, prog, "accompaniment");
      }
    } catch (_) {}
  }

  async function loadWavForChannelNote(ch, noteNum, file) {
    if (!file) return;
    const chNum = Number(ch);
    const targetNote = Number(noteNum);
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

  function copyChannelPattern(secName, ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty) return false;
    sty.patterns = sty.patterns || {};
    sty.patterns[secName] = sty.patterns[secName] || {};
    const srcArr = Array.isArray(sty.patterns[secName][ch]) ? sty.patterns[secName][ch] : [];
    clipboardPattern = { sourceCh: Number(ch), sourceSection: secName, steps: cloneObj(srcArr) };
    state.lastWavStatus = "Copiado CH" + ch;
    return true;
  }

  function pasteChannelPattern(secName, ch) {
    const sty = host && host.getSty ? host.getSty() : null;
    if (!sty || !clipboardPattern || !Array.isArray(clipboardPattern.steps)) {
      state.lastWavStatus = "Primero pulsa COPIAR";
      return false;
    }
    sty.patterns = sty.patterns || {};
    sty.patterns[secName] = sty.patterns[secName] || {};
    sty.patterns[secName][ch] = cloneObj(clipboardPattern.steps);
    state.lastWavStatus = "Pegado en CH" + ch;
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
    if (cell) cell.classList.toggle("has-note", activeNow);
  }

  function updatePlayhead(stepIndex) {
    if (!state.active) return;
    const numericStep = Number(stepIndex);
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
      const totalSteps = host.getTotalSectionSteps ? host.getTotalSectionSteps(appState.currentSection) : 16;
      const qStep = audio && audio.quantizeStepIndex ? audio.quantizeStepIndex(appState.currentStep, totalSteps) : appState.currentStep;
      if (sty && sty.recordLiveNote) sty.recordLiveNote(appState.currentSection, state.channel, qStep, note);
      if (!playCustomSample(state.channel, note, velocity)) {
        if (state.channel === 10 || state.channel === 9) {
          if (audio && audio.play61KeyDrum) audio.play61KeyDrum(rawNote, velocity, state.channel);
        } else if (audio && audio.noteOn) {
          audio.noteOn(state.channel, note, velocity, null, "accompaniment", "rec:" + voiceKey);
        }
      }
      toggleStepCellVisual(qStep, note, true);
      return true;
    } catch (_) { return false; }
  }

  function toggleOrSetStepNote(secName, ch, stepIdx, noteNum) {
    const sty = host && host.getSty ? host.getSty() : null;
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
      if (idx >= 0) { stepList.splice(idx, 1); activeNow = false; }
      else { stepList.push(noteNum); activeNow = true; }
    }
    toggleStepCellVisual(stepIdx, noteNum, activeNow);
    if (activeNow) triggerPreviewSound(ch, noteNum);
    return activeNow;
  }

  function render() {
    const target = ensureOverlayElement();
    syncFullscreen(true);
    try {
      clearPlayheadHighlights();
      const audio = host && host.getAudio ? host.getAudio() : null;
      const sty = host && host.getSty ? host.getSty() : null;
      const rawApp = host && host.getAppState ? host.getAppState() : {};
      const appState = {
        currentSection: rawApp.currentSection || "MAIN A",
        currentChord: rawApp.currentChord || "C",
        isPlaying: Boolean(rawApp.isPlaying),
        tempo: Number(rawApp.tempo) || 100,
        currentStep: Number(rawApp.currentStep) || 0
      };

      const secName = appState.currentSection;
      const ch = state.channel;
      const isDrumCh = ch === 10 || ch === 9;
      const activeChMeta = CREATOR_CHANNELS.find((c) => c.ch === ch) || { ch, label: "CH " + ch };
      const isTriplet = Boolean(state.tripletBars[state.bar]);
      const barLen = isTriplet ? 12 : 16;
      const barStartStep = state.bar * 16;
      const qCfg = audio && audio.getQuantizeConfig ? audio.getQuantizeConfig() : { enabled: false, resolution: "1/8" };

      const activeTargetNote = isDrumCh ? state.selectedDrumPieceNote : state.selectedNote;
      const styleCh = isStyleChannel(ch) ? ch : (isStyleChannel(state.styleEditorChannel) ? state.styleEditorChannel : 11);
      const styleEditCfg = getStyleEdit(styleCh);
      const pieceFx = getPieceFx(ch, activeTargetNote);

      const baseMidi = Math.max(24, Math.min(96, (state.melodicOctave + 1) * 12));
      const rowNotes = isDrumCh
        ? DRUM_PIECES.map((p) => ({ note: p.note, label: p.name }))
        : MELODIC_SEMITONES_2_OCT.map((semi) => {
            const midi = Math.max(0, Math.min(127, baseMidi + semi));
            return { note: midi, label: formatNote(midi) };
          });

      const stepIndices = Array.from({ length: barLen }, (_, idx) => idx);

      target.innerHTML =
        '<div class="daw-creator-app" style="display:flex;flex-direction:column;gap:8px;padding:10px;min-height:100%;">' +
          '<div class="daw-topbar" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
            '<div class="daw-brand-group">' +
              '<span class="daw-badge">STYLE CREATOR</span> ' +
              '<span class="daw-project-meta">' + activeChMeta.label + ' • <strong>' + secName + '</strong> • <strong>' + appState.currentChord + '</strong></span>' +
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
            (!isDrumCh ? (
              '<button type="button" id="creatorMelOctDown" class="hw-btn small">OCT-</button>' +
              '<span class="daw-bar-pill">C' + state.melodicOctave + '</span>' +
              '<button type="button" id="creatorMelOctUp" class="hw-btn small">OCT+</button>'
            ) : "") +
            '<button type="button" id="creatorToggleTriplet" class="hw-btn small ' + (isTriplet ? "active led-amber" : "") + '">3-TPL</button>' +
            '<button type="button" id="creatorDeleteMode" class="hw-btn small ' + (state.deleteOneMode ? "active led-red" : "") + '">' + (state.deleteOneMode ? "BORRAR 1" : "LAPIZ") + '</button>' +
            '<button type="button" id="creatorLiveRecBtn" class="hw-btn small ' + (state.liveRec ? "active led-red" : "") + '">REC</button>' +
            '<button type="button" id="creatorQuantizeBtn" class="hw-btn small ' + (qCfg.enabled ? "active led-blue" : "") + '">Q:' + qCfg.resolution + '</button>' +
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

          (state.showPieceFaders ? (
            '<div class="v-fader-dock">' +
              '<div class="v-fader-dock-head">' +
                '<span>CH ' + ch + ' • MIDI ' + activeTargetNote + '</span>' +
                '<div class="tft-inline-group">' +
                  '<button type="button" id="sampleDrumMute" class="hw-btn small ' + (pieceFx.mute ? "active led-red" : "") + '">' + (pieceFx.mute ? "MUTE" : "ON") + '</button>' +
                  '<button type="button" id="closeVerticalPieceFaders" class="hw-btn small led-red">X</button>' +
                '</div>' +
              '</div>' +
              '<div class="v-fader-bank">' +
                '<div class="v-fader-col"><span class="v-fader-val">' + (pieceFx.tuneSemis ?? 0) + 'st</span><input type="range" class="v-fader-range" id="sampleDrumTune" min="-12" max="12" step="1" value="' + (pieceFx.tuneSemis ?? 0) + '" /><span class="v-fader-lbl">TUNE</span></div>' +
                '<div class="v-fader-col"><span class="v-fader-val">' + Math.round((pieceFx.gain ?? 1) * 100) + '%</span><input type="range" class="v-fader-range" id="sampleDrumGain" min="0" max="1.5" step="0.05" value="' + (pieceFx.gain ?? 1) + '" /><span class="v-fader-lbl">GAIN</span></div>' +
              '</div>' +
            '</div>'
          ) : "") +

          '<div class="daw-arranger-pane">' +
            '<div class="daw-matrix-inner">' +
              '<div class="daw-ruler">' +
                '<div class="daw-ruler-track-col">PISTA</div>' +
                '<div class="daw-ruler-steps">' +
                  stepIndices.map((sIdx) => {
                    const isBeatMarker = isTriplet ? sIdx % 3 === 0 : sIdx % 4 === 0;
                    const beatNum = isTriplet ? Math.floor(sIdx / 3) + 1 : Math.floor(sIdx / 4) + 1;
                    return '<div class="daw-ruler-tick ' + (isBeatMarker ? "is-beat-tick" : "") + '">' + (isBeatMarker ? "B" + beatNum : (sIdx + 1)) + '</div>';
                  }).join("") +
                '</div>' +
              '</div>' +
              '<div class="seq-grid-scroll daw-grid-scroll">' +
                rowNotes.map((rInfo) => {
                  const isSelectedRow = rInfo.note === activeTargetNote;
                  const hasWav = isDrumCh ? customDrumMeta.has(Number(rInfo.note)) : hasCustomSample(ch, rInfo.note);
                  const cellsHtml = stepIndices.map((idx) => {
                    const globalStep = barStartStep + idx;
                    const notesAtStep = ensureStepArray(sty, secName, ch, globalStep) || [];
                    const hasNote = notesAtStep.includes(rInfo.note);
                    const isBeat = isTriplet ? idx % 3 === 0 : idx % 4 === 0;
                    const isPlayhead = appState.isPlaying && appState.currentStep === globalStep;
                    return '<button type="button" class="seq-cell ' + (isBeat ? "is-beat" : "") + ' ' + (hasNote ? "has-note" : "") + ' ' + (isPlayhead ? "step-playhead" : "") + '" data-step="' + globalStep + '" data-note="' + rInfo.note + '"></button>';
                  }).join("");
                  return '<div class="seq-row daw-seq-row"><button type="button" class="seq-row-label daw-lane-btn ' + (isSelectedRow ? "active" : "") + '" data-select-row-note="' + rInfo.note + '">' + rInfo.label + (hasWav ? " *" : "") + '</button>' + cellsHtml + '</div>';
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
        btn.addEventListener("click", () => { if (host && host.setSection) host.setSection(btn.dataset.creatorSec); render(); });
      });

      target.querySelectorAll("[data-creator-chord]").forEach((btn) => {
        btn.addEventListener("click", () => { if (host && host.setChord) host.setChord(btn.dataset.creatorChord); render(); });
      });

      target.querySelector("#dawStartStop")?.addEventListener("click", () => { getAudioCtx(); if (host && host.toggleStartStop) host.toggleStartStop(); render(); });
      target.querySelector("#dawTempoDown")?.addEventListener("click", () => { if (host && host.setTempo) host.setTempo((host.getAppState().tempo || 100) - 1); render(); });
      target.querySelector("#dawTempoUp")?.addEventListener("click", () => { if (host && host.setTempo) host.setTempo((host.getAppState().tempo || 100) + 1); render(); });

      target.querySelector("#creatorChSelect")?.addEventListener("change", (e) => {
        state.channel = Number(e.target.value);
        if (isStyleChannel(state.channel)) state.styleEditorChannel = state.channel;
        render();
      });

      target.querySelector("#creatorBarPrev")?.addEventListener("click", () => { state.bar = (state.bar + state.barsCount - 1) % state.barsCount; render(); });
      target.querySelector("#creatorBarNext")?.addEventListener("click", () => { state.bar = (state.bar + 1) % state.barsCount; render(); });
      target.querySelector("#creatorAddBar")?.addEventListener("click", () => {
        state.barsCount = Math.min(8, state.barsCount + 1);
        if (sty && sty.setSectionBars) sty.setSectionBars(secName, state.barsCount);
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

      target.querySelector("#creatorToggleTriplet")?.addEventListener("click", () => { state.tripletBars[state.bar] = !state.tripletBars[state.bar]; render(); });
      target.querySelector("#creatorDeleteMode")?.addEventListener("click", () => { state.deleteOneMode = !state.deleteOneMode; render(); });
      target.querySelector("#creatorLiveRecBtn")?.addEventListener("click", () => { state.liveRec = !state.liveRec; render(); });

      target.querySelector("#toggleVerticalPieceFaders")?.addEventListener("click", () => { state.showPieceFaders = !state.showPieceFaders; render(); });
      target.querySelector("#closeVerticalPieceFaders")?.addEventListener("click", () => { state.showPieceFaders = false; render(); });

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

      target.querySelector("#sampleDrumMute")?.addEventListener("click", () => { updatePieceFx(ch, activeTargetNote, { mute: !pieceFx.mute }); render(); });

      target.querySelector("#creatorDupBar1")?.addEventListener("click", () => { if (sty && sty.duplicateBar1ToAll) sty.duplicateBar1ToAll(secName, ch); render(); });
      target.querySelector("#creatorCopyCh")?.addEventListener("click", () => { copyChannelPattern(secName, ch); render(); });
      target.querySelector("#creatorPasteCh")?.addEventListener("click", () => { pasteChannelPattern(secName, ch); render(); });
      target.querySelector("#creatorClearBar")?.addEventListener("click", () => { if (sty && sty.clearChannel) sty.clearChannel(secName, ch, state.bar); render(); });
      target.querySelector("#creatorClearAllCh")?.addEventListener("click", () => { if (sty && sty.clearChannel) sty.clearChannel(secName, ch); render(); });

      target.querySelector("#creatorSaveStyle")?.addEventListener("click", async () => { await saveStyleWithBackup(secName); render(); });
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
          const n = Number(lbl.dataset.selectRowNote);
          state.selectedNote = n;
          state.selectedDrumPieceNote = n;
          triggerPreviewSound(ch, n);
          render();
        });
      });

      target.querySelector(".daw-grid-scroll")?.addEventListener("click", (e) => {
        const cell = e.target.closest ? e.target.closest(".seq-cell") : null;
        if (!cell) return;
        toggleOrSetStepNote(secName, ch, Number(cell.dataset.step), Number(cell.dataset.note));
      });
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
    getBarStepsCount(barIndex) { return state.tripletBars && state.tripletBars[Number(barIndex)] ? 12 : 16; },
    getBarsCount() { return state.barsCount; },
    getChannel() { return state.channel; },
    enter() { syncFullscreen(true); render(); },
    exit() { syncFullscreen(false); },
    render,
    updatePlayhead,
    handleLiveKeyDown,
    hasCustomSample,
    playCustomSample,
    triggerSequencerNote: playCustomSample,
    playCustomDrumBuffer: (noteNum, velocity) => playCustomSample(10, noteNum, velocity),
    saveStyleWithBackup,
    hydrateFromStyleData,
    loadSavedStyleByName
  };
})();
