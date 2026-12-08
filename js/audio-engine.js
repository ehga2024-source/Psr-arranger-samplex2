// ============================================================================
// audio-engine.js - Motor de audio Web Audio / GM-XG / SF2 / WAV / Pads / STY
// ============================================================================

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.drumGain = null;
    this.accompanimentGain = null;
    this.leadGain = null;
    this.reverbSendGain = null;
    this.reverbReturnGain = null;
    this.delaySendGain = null;
    this.delayReturnGain = null;
    this.analyser = null;
    this.isMuted = false;

    this.initKorgAndPadExtensions();

    // Cache de buffers de ruido y promesa compartida de IndexedDB
    this._noiseBufferCache = new Map();
    this._dbPromise = null;

    // EQ de estilo (bajas / medias / agudas) sobre acompañamiento
    this.styleEqLow = null;
    this.styleEqMid = null;
    this.styleEqHigh = null;
    this.styleEqConfig = { low: 2, mid: 0, high: 2 };

    // Voces activas para soporte real de noteOn / noteOff y control de polifonía
    this.activeVoices = new Map();
    this.maxPolyphony = 48;
    this.maxDrumVoices = 16;
    this.activeDrumSources = new Set();

    // Cadenas dedicadas de Bajo (CH 11 / GM 32..39) y Guitarra (CH 12 / GM 24..31)
    this.bassBusIn = null;
    this.bassComp = null;
    this.bassEqLow = null;
    this.bassEqMid = null;
    this.bassEqHigh = null;
    this.bassOutGain = null;

    this.guitarBusIn = null;
    this.guitarDriveShaper = null;
    this.guitarDriveGain = null;
    this.guitarEqLow = null;
    this.guitarEqMid = null;
    this.guitarEqHigh = null;
    this.guitarDryGain = null;
    this.guitarChorusDelay = null;
    this.guitarChorusLfo = null;
    this.guitarChorusLfoGain = null;
    this.guitarChorusWetGain = null;
    this.guitarRevSend = null;
    this.guitarDelSend = null;
    this.guitarOutGain = null;

    // Cadenas dedicadas por canal (13..16)
    this.channelEditNodes = {};
    this.channelEditConfigs = {};

    // Mapa GM/XG por canal (1..16) para garantizar que 13..16 y partes tengan programa GM/XG
    this.channelPrograms = {
      1: 0,
      2: 0,
      3: 33,
      4: 48,
      5: 25,
      6: 0,
      7: 0,
      8: 0,
      9: 0,
      10: 0,
      11: 33,
      12: 25,
      13: 0,
      14: 48,
      15: 25,
      16: 80
    };
    this.channelBanks = {};
    for (let ch = 1; ch <= 16; ch++) {
      this.channelBanks[ch] = { msb: 0, lsb: 0, xgMode: "GM" };
    }

    this.bassEditConfig = this._getDefaultBassEditConfig();
    this.guitarEditConfig = this._getDefaultGuitarEditConfig();

    this.masterVolume = 0.85;
    this.drumVolume = 0.92;
    this.accompanimentVolume = 0.78;
    this.leadVolume = 0.88;
    this.reverbAmount = 0.22;
    this.delayAmount = 0.14;

    // Kit activo Yamaha (61 teclas C1..C6 / MSB-LSB-PC)
    this.activeDrumKitBank = { msb: 127, lsb: 0, program: 1 };
    this.activeDrumKitMode = "standard";

    // Mapeo de muestras WAV/MP3/audio reales por nota MIDI
    this.drumWavMap = {};
    this.drumWavNames = {};
    this.drumWavParams = {};

    // Estado SF2 / Bancos / Librería / Pads / Canción / OTS / Style Creator por canal
    this.sf2Enabled = false;
    this.sf2Presets = [];
    this.sf2Banks = [];
    this.activeSf2BankId = "";
    this.sf2Assignments = { r1: -1, r2: -1, left: -1 };
    this.selectedPrograms = { r1: 21, r2: 61, left: 33 };
    this.channelSampleMap = {};
    this.channelWavSamples = [];
    this.sampleLibrary = [];
    this.padBuffers = [null, null, null, null];
    this.padNames = ["", "", "", ""];
    this.padFileMeta = [null, null, null, null];
    this.songBuffer = null;
    this.songSource = null;
    this.songMeta = null;
    this.songPlaying = false;

    // Documentos y respaldo de Style Creator (.STY)
    this.styleDocuments = {};
    this.activeStyleId = "";
    this.styleCreatorDraft = null;

    // Archivos genéricos usados en la app / Style Creator
    this.attachedMediaFiles = {};

    this.otsSilentOnAssign = true;
    this.bufferSize = 256;

    // Mapeo MIDI extendido con octavas +- y más teclas en todos los canales (1..16)
    this.midiOctaveShift = 0;
    this.midiChannelOctaves = {};
    this.midiCustomKeyMap = {};
    this.initDefaultMidiMappings();
  }

  clamp(val, min, max, fallback = min) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  _clampInt(val, min, max, fallback = min) {
    return Math.round(this.clamp(val, min, max, fallback));
  }

  _normalizeChannel(channel) {
    return this._clampInt(channel, 1, 16, 1);
  }

  _partToChannel(part) {
    if (typeof part === "number" || /^\d+$/.test(String(part))) {
      return this._normalizeChannel(part);
    }
    if (part === "left") return 3;
    if (part === "r2") return 2;
    return 1;
  }

  _getDefaultBassEditConfig() {
    return {
      octave: 0,
      volume: 1.0,
      compAmount: 0.45,
      lowDb: 2.5,
      midDb: 0.5,
      highDb: 1.5,
      sustainAmount: 0.65
    };
  }

  _getDefaultGuitarEditConfig() {
    return {
      octave: 0,
      volume: 1.0,
      lowDb: 1.0,
      midDb: 2.0,
      highDb: 2.5,
      chorusMix: 0.25,
      reverbMix: 0.24,
      delayMix: 0.14,
      driveAmount: 0.12,
      sustainAmount: 0.65
    };
  }

  _resolvePlayedNote(channel, program, midiNote) {
    const extraOct = this.getChannelOctaveSemitones(channel, program);
    return this.clamp(this.resolveMidiNote(channel, midiNote) + extraOct, 0, 127, 60);
  }

  // =========================================================================
  // SOPORTE GM / XG POR CANAL (INCLUYENDO CANALES 13..16)
  // =========================================================================

  setChannelGmXgProgram(channel, program = 0, options = {}) {
    const ch = this._normalizeChannel(channel);
    const prog = this._clampInt(program, 0, 127, 0);
    this.channelPrograms[ch] = prog;

    const prevBank = this.channelBanks[ch] || { msb: 0, lsb: 0, xgMode: "GM" };
    const msb = options.msb !== undefined ? this._clampInt(options.msb, 0, 127, 0) : prevBank.msb;
    const lsb = options.lsb !== undefined ? this._clampInt(options.lsb, 0, 127, 0) : prevBank.lsb;
    const xgMode = options.xgMode || (msb > 0 || lsb > 0 || prog >= 120 ? "XG" : "GM");
    this.channelBanks[ch] = { msb, lsb, xgMode };

    if (options.clearSample !== false && this.channelSampleMap?.[ch]) {
      delete this.channelSampleMap[ch];
    }

    if (ch === 1) {
      this.selectedPrograms.r1 = prog;
      if (this.sf2Assignments) this.sf2Assignments.r1 = -1;
    } else if (ch === 2) {
      this.selectedPrograms.r2 = prog;
      if (this.sf2Assignments) this.sf2Assignments.r2 = -1;
    } else if (ch === 3) {
      this.selectedPrograms.left = prog;
      if (this.sf2Assignments) this.sf2Assignments.left = -1;
    }

    if (options.persist !== false) {
      this.persistEngineState();
    }
    return { channel: ch, program: prog, msb, lsb, xgMode };
  }

  getChannelGmXgProgram(channel) {
    const ch = this._normalizeChannel(channel);
    const prog = this.channelPrograms[ch] ?? 0;
    const bank = this.channelBanks[ch] || { msb: 0, lsb: 0, xgMode: "GM" };
    return {
      channel: ch,
      program: prog,
      msb: bank.msb,
      lsb: bank.lsb,
      xgMode: bank.xgMode
    };
  }

  getChannelProgram(channel, fallbackProgram = null) {
    const ch = this._normalizeChannel(channel);
    if (fallbackProgram !== null && fallbackProgram !== undefined && Number.isFinite(Number(fallbackProgram))) {
      return this._clampInt(fallbackProgram, 0, 127, 0);
    }
    if (typeof this.channelPrograms?.[ch] === "number") {
      return this.channelPrograms[ch];
    }
    if (ch === 1) return this.selectedPrograms?.r1 ?? 0;
    if (ch === 2) return this.selectedPrograms?.r2 ?? 61;
    if (ch === 3 || ch === 11) return this.selectedPrograms?.left ?? 33;
    if (ch === 12) return 25;
    if (ch === 13) return 0;
    if (ch === 14) return 48;
    if (ch === 15) return 25;
    if (ch === 16) return 80;
    return 0;
  }

  selectGmXgProgram(program, part = "r1", options = {}) {
    const p = this._clampInt(program, 0, 127, 0);
    this.selectedPrograms[part] = p;
    if (this.sf2Assignments && part in this.sf2Assignments) {
      this.sf2Assignments[part] = -1;
    }
    const chMap = { r1: 1, r2: 2, left: 3 };
    if (typeof part === "number" || /^\d+$/.test(String(part)) || part in chMap) {
      const chNum = part in chMap ? chMap[part] : Number(part);
      this.channelPrograms[chNum] = p;
      this.setChannelGmXgProgram(chNum, p, { ...options, persist: false });
    }
    this.persistEngineState();
  }

  // =========================================================================
  // INDEXEDDB & PERSISTENCIA
  // =========================================================================

  openMediaDb() {
    if (this._dbPromise) return this._dbPromise;
    this._dbPromise = new Promise((resolve, reject) => {
      if (typeof window === "undefined" || !window.indexedDB) {
        this._dbPromise = null;
        return reject(new Error("IndexedDB no disponible"));
      }
      const req = window.indexedDB.open("PsrSxPersonalMediaDb_v3", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        const stores = [
          ["sf2_files", "name"],
          ["drum_wavs", "note"],
          ["channel_wavs", "id"],
          ["pad_audio", "slot"],
          ["song_audio", "key"],
          ["style_docs", "id"],
          ["media_files", "id"],
          ["engine_state", "key"]
        ];
        for (const [storeName, keyPath] of stores) {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath });
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        this._dbPromise = null;
        reject(req.error);
      };
    });
    return this._dbPromise;
  }

  async _withStore(storeName, mode, runner) {
    try {
      const db = await this.openMediaDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = runner(store);
        if (req) {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        } else {
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
        }
      });
    } catch (_) {
      return mode === "readonly" ? null : false;
    }
  }

  async putStoreRecord(storeName, record) {
    try {
      const db = await this.openMediaDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(record);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  async getAllStoreRecords(storeName) {
    const rows = await this._withStore(storeName, "readonly", (store) => store.getAll());
    return Array.isArray(rows) ? rows : [];
  }

  async deleteStoreRecord(storeName, key) {
    return Boolean(await this._withStore(storeName, "readwrite", (store) => store.delete(key)));
  }

  async persistSf2ArrayBuffer(name, arrayBuffer) {
    await this.putStoreRecord("sf2_files", { name, buffer: arrayBuffer, updatedAt: Date.now() });
  }

  async persistDrumWavBuffer(note, name, arrayBuffer, mimeType = "audio/wav") {
    await this.putStoreRecord("drum_wavs", {
      note: Number(note),
      name,
      mimeType,
      buffer: arrayBuffer,
      params: this.getDrumWavParams(note),
      updatedAt: Date.now()
    });
  }

  async persistChannelWavEntry(entry, arrayBuffer = null, mimeType = "audio/wav") {
    if (!entry?.id || !entry?.buffer) return;
    const bufToStore = arrayBuffer || this.audioBufferToWavArrayBuffer(entry.buffer);
    await this.putStoreRecord("channel_wavs", {
      id: entry.id,
      name: entry.name || "Sample Audio",
      fileName: entry.fileName || `${entry.name || "sample"}.wav`,
      mimeType: entry.mimeType || mimeType,
      rootKey: Number(entry.rootKey ?? 60),
      buffer: bufToStore,
      updatedAt: Date.now()
    });
  }

  async persistPadAudioSlot(slotIndex, name, arrayBuffer, mimeType = "audio/wav") {
    if (!arrayBuffer) return;
    await this.putStoreRecord("pad_audio", {
      slot: Number(slotIndex),
      name: name || `PAD WAV ${Number(slotIndex) + 1}`,
      mimeType,
      buffer: arrayBuffer,
      updatedAt: Date.now()
    });
  }

  async persistSongAudio(name, arrayBuffer, mimeType = "audio/mpeg") {
    if (!arrayBuffer) return;
    await this.putStoreRecord("song_audio", {
      key: "active_song",
      name: name || "Canción",
      mimeType,
      buffer: arrayBuffer,
      updatedAt: Date.now()
    });
  }

  async persistMediaFile(file, category = "generic") {
    if (!file) return null;
    const arrayBuffer = await file.arrayBuffer();
    const id = `${category}:${file.name}`;
    const record = {
      id,
      name: file.name,
      category,
      mimeType: file.type || "application/octet-stream",
      size: file.size || arrayBuffer.byteLength,
      buffer: arrayBuffer,
      updatedAt: Date.now()
    };
    this.attachedMediaFiles[id] = record;
    await this.putStoreRecord("media_files", record);
    return record;
  }

  async persistEngineState() {
    await this.putStoreRecord("engine_state", {
      key: "main",
      channelPrograms: { ...(this.channelPrograms || {}) },
      channelBanks: JSON.parse(JSON.stringify(this.channelBanks || {})),
      channelSampleMap: this.channelSampleMap || {},
      sf2Assignments: this.sf2Assignments || { r1: -1, r2: -1, left: -1 },
      selectedPrograms: this.selectedPrograms || { r1: 21, r2: 61, left: 33 },
      activeSf2BankId: this.activeSf2BankId || "",
      sf2Enabled: Boolean(this.sf2Enabled),
      activeStyleId: this.activeStyleId || "",
      styleCreatorDraft: this.styleCreatorDraft || null,
      bassEditConfig: this.bassEditConfig,
      guitarEditConfig: this.guitarEditConfig,
      channelEditConfigs: this.channelEditConfigs,
      styleEqConfig: this.styleEqConfig,
      activeDrumKitBank: this.activeDrumKitBank,
      midiOctaveShift: this.midiOctaveShift,
      midiChannelOctaves: this.midiChannelOctaves,
      padNames: this.padNames,
      updatedAt: Date.now()
    });
  }

  async restoreEngineState() {
    const rec = await this._withStore("engine_state", "readonly", (store) => store.get("main"));
    if (!rec) return null;

    if (rec.channelPrograms && typeof rec.channelPrograms === "object") {
      this.channelPrograms = { ...this.channelPrograms, ...rec.channelPrograms };
    }
    if (rec.channelBanks && typeof rec.channelBanks === "object") {
      this.channelBanks = { ...this.channelBanks, ...rec.channelBanks };
    }
    if (rec.channelSampleMap && typeof rec.channelSampleMap === "object") {
      this.channelSampleMap = { ...this.channelSampleMap, ...rec.channelSampleMap };
    }
    if (rec.sf2Assignments) {
      this.sf2Assignments = { ...this.sf2Assignments, ...rec.sf2Assignments };
    }
    if (rec.selectedPrograms) {
      this.selectedPrograms = { ...this.selectedPrograms, ...rec.selectedPrograms };
    }
    if (typeof rec.activeSf2BankId === "string") {
      this.activeSf2BankId = rec.activeSf2BankId;
    }
    if (typeof rec.sf2Enabled === "boolean") {
      this.sf2Enabled = rec.sf2Enabled;
    }
    if (typeof rec.activeStyleId === "string") {
      this.activeStyleId = rec.activeStyleId;
    }
    if (rec.styleCreatorDraft) {
      this.styleCreatorDraft = rec.styleCreatorDraft;
    }
    if (Array.isArray(rec.padNames)) {
      this.padNames = [...rec.padNames];
    }
    if (rec.bassEditConfig) {
      this.setBassEditConfig(rec.bassEditConfig);
    }
    if (rec.guitarEditConfig) {
      this.setGuitarEditConfig(rec.guitarEditConfig);
    }
    if (rec.channelEditConfigs && typeof rec.channelEditConfigs === "object") {
      this.channelEditConfigs = JSON.parse(JSON.stringify(rec.channelEditConfigs));
    }
    if (rec.styleEqConfig && typeof rec.styleEqConfig === "object") {
      this.styleEqConfig = { ...this.styleEqConfig, ...rec.styleEqConfig };
    }
    if (rec.activeDrumKitBank) {
      this.setActiveDrumKitBank(rec.activeDrumKitBank);
    }
    if (typeof rec.midiOctaveShift === "number") {
      this.setMidiOctaveShift(rec.midiOctaveShift);
    }
    if (rec.midiChannelOctaves && typeof rec.midiChannelOctaves === "object") {
      this.midiChannelOctaves = { ...this.midiChannelOctaves, ...rec.midiChannelOctaves };
    }
    return rec;
  }

  getSf2BankId(name) {
    return `sf2_${String(name || "soundfont")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "_")
      .replace(/^_|_$/g, "")}`;
  }

  async restoreSavedSf2Banks() {
    const records = await this.getAllStoreRecords("sf2_files");
    records.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    for (const rec of records) {
      if (!rec?.buffer) continue;
      try {
        const presets = this.parseSf2ArrayBuffer(rec.buffer.slice(0));
        const bankId = this.getSf2BankId(rec.name);
        const sizeMB = (rec.buffer.byteLength / (1024 * 1024)).toFixed(2);
        const bankObj = { id: bankId, name: rec.name, sizeMB, presets };
        this.sf2Banks = [bankObj, ...this.sf2Banks.filter((b) => b.id !== bankId && b.name !== rec.name)];
      } catch (err) {
        console.warn("No se pudo restaurar SF2:", rec.name, err);
      }
    }

    if (this.activeSf2BankId) {
      const target =
        this.sf2Banks.find((b) => b.id === this.activeSf2BankId) ||
        this.sf2Banks.find((b) => this.getSf2BankId(b.name) === this.activeSf2BankId);
      if (target) {
        this.activeSf2BankId = target.id;
        this.sf2Presets = target.presets || [];
        this.sf2Enabled = this.sf2Presets.length > 0;
      }
    }

    if ((!this.sf2Presets || this.sf2Presets.length === 0) && this.sf2Banks.length > 0) {
      const first = this.sf2Banks[0];
      if (first?.presets?.length > 0) {
        this.activeSf2BankId = first.id;
        this.sf2Presets = first.presets;
        this.sf2Enabled = true;
        if (this.sf2Assignments.r1 < 0) this.sf2Assignments.r1 = 0;
      }
    }

    this.rebuildSampleLibrary();
    return this.sf2Banks || [];
  }

  async restoreSavedDrumWavs() {
    const restoredNotes = [];
    try {
      this.ensureContext();
      const records = await this.getAllStoreRecords("drum_wavs");
      for (const rec of records) {
        if (!rec?.buffer) continue;
        try {
          const note = Number(rec.note);
          this.drumWavMap[note] = await this.ctx.decodeAudioData(rec.buffer.slice(0));
          this.drumWavNames[note] = rec.name || `WAV ${note}`;
          if (rec.params) this.setDrumWavParams(note, rec.params);
          restoredNotes.push(note);
        } catch (_) {}
      }
    } catch (_) {}
    return restoredNotes;
  }

  async restoreSavedChannelWavs() {
    const restored = [];
    try {
      this.ensureContext();
      const records = await this.getAllStoreRecords("channel_wavs");
      records.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

      for (const rec of records) {
        if (!rec?.buffer) continue;
        try {
          const audioBuffer = await this.ctx.decodeAudioData(rec.buffer.slice(0));
          const entry = {
            id: rec.id,
            name: rec.name || "Sample Audio",
            fileName: rec.fileName || `${rec.name || "sample"}.wav`,
            mimeType: rec.mimeType || "audio/wav",
            buffer: audioBuffer,
            rootKey: Number(rec.rootKey ?? 60)
          };
          this.channelWavSamples = [
            entry,
            ...this.channelWavSamples.filter((w) => w.id !== entry.id)
          ];
          restored.push(entry);
        } catch (_) {}
      }
      this.rebuildSampleLibrary();
    } catch (_) {}
    return restored;
  }

  async restoreSavedPadsAndSong() {
    try {
      this.ensureContext();
      const padRecords = await this.getAllStoreRecords("pad_audio");
      for (const rec of padRecords) {
        const slot = Number(rec.slot);
        if (!rec?.buffer || slot < 0 || slot >= this.padBuffers.length) continue;
        try {
          this.padBuffers[slot] = await this.ctx.decodeAudioData(rec.buffer.slice(0));
          this.padNames[slot] = rec.name || this.padNames[slot] || `PAD WAV ${slot + 1}`;
          this.padFileMeta[slot] = {
            name: this.padNames[slot],
            mimeType: rec.mimeType || "audio/wav"
          };
        } catch (_) {}
      }

      const songRecords = await this.getAllStoreRecords("song_audio");
      const songRec = songRecords.find((s) => s.key === "active_song");
      if (songRec?.buffer) {
        try {
          const audioBuffer = await this.ctx.decodeAudioData(songRec.buffer.slice(0));
          this.songBuffer = { name: songRec.name || "Canción", buffer: audioBuffer };
          this.songMeta = {
            name: songRec.name || "Canción",
            mimeType: songRec.mimeType || "audio/mpeg",
            duration: audioBuffer.duration
          };
        } catch (_) {}
      }

      const mediaRecords = await this.getAllStoreRecords("media_files");
      for (const m of mediaRecords) {
        if (m?.id) this.attachedMediaFiles[m.id] = m;
      }

      this.rebuildSampleLibrary();
    } catch (_) {}
  }

  async restoreSavedStyleDocuments() {
    const records = await this.getAllStoreRecords("style_docs");
    records.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const map = {};
    for (const rec of records) {
      if (rec?.id) map[rec.id] = rec;
    }
    this.styleDocuments = map;
    if (!this.activeStyleId && records.length > 0) {
      this.activeStyleId = records[0].id;
    }
    return Object.values(this.styleDocuments);
  }

  async initPersistence() {
    await this.restoreEngineState();
    await Promise.all([
      this.restoreSavedSf2Banks(),
      this.restoreSavedDrumWavs(),
      this.restoreSavedChannelWavs(),
      this.restoreSavedPadsAndSong(),
      this.restoreSavedStyleDocuments()
    ]);
    this.rebuildSampleLibrary();
    return {
      sf2Banks: this.sf2Banks,
      channelWavSamples: this.channelWavSamples,
      drumWavMap: this.drumWavMap,
      styles: Object.values(this.styleDocuments)
    };
  }

  // =========================================================================
  // STYLE CREATOR & RESPALDO COMPLETO DE DOCUMENTO .STY
  // =========================================================================

  setStyleCreatorDraft(draft = {}) {
    this.styleCreatorDraft = {
      ...(this.styleCreatorDraft || {}),
      ...draft,
      updatedAt: Date.now()
    };
    this.persistEngineState();
    return this.styleCreatorDraft;
  }

  getStyleCreatorDraft() {
    return this.styleCreatorDraft ? { ...this.styleCreatorDraft } : null;
  }

  async buildStyleBackupBundle(styleData = {}) {
    const referencedSf2Banks = [];
    const referencedChannelWavs = [];
    const referencedDrumWavs = [];

    const sf2Records = await this.getAllStoreRecords("sf2_files");
    for (const bank of this.sf2Banks || []) {
      const dbRec = sf2Records.find((r) => r.name === bank.name);
      if (dbRec?.buffer) {
        referencedSf2Banks.push({
          name: bank.name,
          bankId: bank.id,
          sizeMB: bank.sizeMB,
          bufferBase64: this.arrayBufferToBase64(dbRec.buffer)
        });
      }
    }

    for (const wav of this.channelWavSamples || []) {
      if (!wav?.buffer) continue;
      referencedChannelWavs.push({
        id: wav.id,
        name: wav.name,
        fileName: wav.fileName || `${wav.name}.wav`,
        mimeType: wav.mimeType || "audio/wav",
        rootKey: wav.rootKey ?? 60,
        bufferBase64: this.arrayBufferToBase64(this.audioBufferToWavArrayBuffer(wav.buffer))
      });
    }

    for (const [noteStr, buf] of Object.entries(this.drumWavMap || {})) {
      if (!buf) continue;
      const note = Number(noteStr);
      referencedDrumWavs.push({
        note,
        name: this.drumWavNames[note] || `WAV ${note}`,
        mimeType: "audio/wav",
        params: this.getDrumWavParams(note),
        bufferBase64: this.arrayBufferToBase64(this.audioBufferToWavArrayBuffer(buf))
      });
    }

    const padsBackup = [];
    for (let i = 0; i < this.padBuffers.length; i++) {
      if (this.padBuffers[i]) {
        padsBackup.push({
          slot: i,
          name: this.padNames[i] || `PAD WAV ${i + 1}`,
          mimeType: this.padFileMeta[i]?.mimeType || "audio/wav",
          bufferBase64: this.arrayBufferToBase64(this.audioBufferToWavArrayBuffer(this.padBuffers[i]))
        });
      }
    }

    const songBackup = this.songBuffer?.buffer
      ? {
          name: this.songBuffer.name || "Canción",
          mimeType: this.songMeta?.mimeType || "audio/wav",
          bufferBase64: this.arrayBufferToBase64(this.audioBufferToWavArrayBuffer(this.songBuffer.buffer))
        }
      : null;

    return {
      format: "PSR_SX_STY_BACKUP_V1",
      exportedAt: new Date().toISOString(),
      styleMeta: {
        id: styleData.id || this.activeStyleId || `sty_${Date.now()}`,
        name: styleData.name || styleData.title || "Estilo Personalizado",
        tempo: Number(styleData.tempo || 120),
        timeSignature: styleData.timeSignature || "4/4",
        category: styleData.category || "User Style"
      },
      styleDocument: {
        ...styleData,
        sections: styleData.sections || {},
        tracks: styleData.tracks || {},
        ots: styleData.ots || [],
        mixer: styleData.mixer || {},
        chordRules: styleData.chordRules || null
      },
      engineSnapshot: {
        channelPrograms: { ...(this.channelPrograms || {}) },
        channelBanks: JSON.parse(JSON.stringify(this.channelBanks || {})),
        channelSampleMap: { ...(this.channelSampleMap || {}) },
        sf2Assignments: { ...(this.sf2Assignments || {}) },
        selectedPrograms: { ...(this.selectedPrograms || {}) },
        activeDrumKitBank: { ...(this.activeDrumKitBank || {}) },
        bassEditConfig: { ...(this.bassEditConfig || {}) },
        guitarEditConfig: { ...(this.guitarEditConfig || {}) },
        channelEditConfigs: JSON.parse(JSON.stringify(this.channelEditConfigs || {})),
        styleEqConfig: { ...(this.styleEqConfig || {}) },
        midiOctaveShift: this.midiOctaveShift,
        midiChannelOctaves: { ...(this.midiChannelOctaves || {}) },
        reverbAmount: this.reverbAmount,
        delayAmount: this.delayAmount
      },
      mediaBackup: {
        sf2Banks: referencedSf2Banks,
        channelWavs: referencedChannelWavs,
        drumWavs: referencedDrumWavs,
        pads: padsBackup,
        song: songBackup
      }
    };
  }

  async saveStyleDocumentWithBackup(styleData = {}, options = {}) {
    const id = String(
      styleData.id ||
        this.activeStyleId ||
        `sty_${(styleData.name || "estilo").toLowerCase().replace(/[^a-z0-9]+/gi, "_")}_${Date.now()}`
    );
    const name = styleData.name || styleData.title || "Estilo Personalizado";
    const includeFullMediaBackup = options.includeFullMediaBackup !== false;

    const backupBundle = includeFullMediaBackup
      ? await this.buildStyleBackupBundle({ ...styleData, id, name })
      : {
          format: "PSR_SX_STY_DOC_V1",
          exportedAt: new Date().toISOString(),
          styleMeta: { id, name, tempo: Number(styleData.tempo || 120) },
          styleDocument: { ...styleData, id, name },
          engineSnapshot: {
            channelPrograms: { ...(this.channelPrograms || {}) },
            channelBanks: JSON.parse(JSON.stringify(this.channelBanks || {})),
            channelSampleMap: { ...(this.channelSampleMap || {}) },
            sf2Assignments: { ...(this.sf2Assignments || {}) },
            selectedPrograms: { ...(this.selectedPrograms || {}) },
            activeDrumKitBank: { ...(this.activeDrumKitBank || {}) },
            bassEditConfig: { ...(this.bassEditConfig || {}) },
            guitarEditConfig: { ...(this.guitarEditConfig || {}) },
            channelEditConfigs: JSON.parse(JSON.stringify(this.channelEditConfigs || {}))
          }
        };

    const docRecord = {
      id,
      name,
      tempo: Number(styleData.tempo || 120),
      timeSignature: styleData.timeSignature || "4/4",
      category: styleData.category || "User Style",
      document: { ...styleData, id, name },
      backup: backupBundle,
      updatedAt: Date.now()
    };

    this.styleDocuments[id] = docRecord;
    this.activeStyleId = id;
    await this.putStoreRecord("style_docs", docRecord);
    await this.persistEngineState();
    return docRecord;
  }

  async restoreStyleBackupBundle(bundleOrRecord) {
    if (!bundleOrRecord) return null;
    this.ensureContext();

    const bundle = bundleOrRecord.backup || bundleOrRecord.document?.backup || bundleOrRecord;
    const styleDoc = bundle.styleDocument || bundleOrRecord.document || bundleOrRecord;
    const snap = bundle.engineSnapshot || {};
    const media = bundle.mediaBackup || {};

    if (Array.isArray(media.sf2Banks)) {
      for (const b of media.sf2Banks) {
        if (!b?.bufferBase64 || !b?.name) continue;
        try {
          const arrBuf = this.base64ToArrayBuffer(b.bufferBase64);
          await this.persistSf2ArrayBuffer(b.name, arrBuf.slice(0));
          const presets = this.parseSf2ArrayBuffer(arrBuf);
          const bankId = this.getSf2BankId(b.name);
          const sizeMB = (arrBuf.byteLength / (1024 * 1024)).toFixed(2);
          const bankObj = { id: bankId, name: b.name, sizeMB, presets };
          this.sf2Banks = [bankObj, ...this.sf2Banks.filter((item) => item.name !== b.name)];
        } catch (_) {}
      }
    }

    if (Array.isArray(media.channelWavs)) {
      for (const w of media.channelWavs) {
        if (!w?.bufferBase64) continue;
        try {
          const arrBuf = this.base64ToArrayBuffer(w.bufferBase64);
          const audioBuffer = await this.ctx.decodeAudioData(arrBuf.slice(0));
          const entry = {
            id: w.id || `wav_${Date.now()}`,
            name: w.name || "Sample Audio",
            fileName: w.fileName || `${w.name || "sample"}.wav`,
            mimeType: w.mimeType || "audio/wav",
            buffer: audioBuffer,
            rootKey: Number(w.rootKey ?? 60)
          };
          this.channelWavSamples = [
            entry,
            ...this.channelWavSamples.filter((item) => item.id !== entry.id)
          ];
          await this.persistChannelWavEntry(entry, arrBuf, entry.mimeType);
        } catch (_) {}
      }
    }

    if (Array.isArray(media.drumWavs)) {
      for (const dw of media.drumWavs) {
        if (!dw?.bufferBase64) continue;
        try {
          const note = Number(dw.note);
          const arrBuf = this.base64ToArrayBuffer(dw.bufferBase64);
          this.drumWavMap[note] = await this.ctx.decodeAudioData(arrBuf.slice(0));
          this.drumWavNames[note] = dw.name || `WAV ${note}`;
          if (dw.params) this.setDrumWavParams(note, dw.params);
          await this.persistDrumWavBuffer(note, this.drumWavNames[note], arrBuf, dw.mimeType || "audio/wav");
        } catch (_) {}
      }
    }

    if (Array.isArray(media.pads)) {
      for (const p of media.pads) {
        const slot = Number(p.slot);
        if (!p?.bufferBase64 || slot < 0 || slot >= this.padBuffers.length) continue;
        try {
          const arrBuf = this.base64ToArrayBuffer(p.bufferBase64);
          this.padBuffers[slot] = await this.ctx.decodeAudioData(arrBuf.slice(0));
          this.padNames[slot] = p.name || `PAD WAV ${slot + 1}`;
          this.padFileMeta[slot] = { name: this.padNames[slot], mimeType: p.mimeType || "audio/wav" };
          await this.persistPadAudioSlot(slot, this.padNames[slot], arrBuf, p.mimeType || "audio/wav");
        } catch (_) {}
      }
    }

    if (media.song?.bufferBase64) {
      try {
        const arrBuf = this.base64ToArrayBuffer(media.song.bufferBase64);
        const audioBuffer = await this.ctx.decodeAudioData(arrBuf.slice(0));
        this.songBuffer = { name: media.song.name || "Canción", buffer: audioBuffer };
        this.songMeta = {
          name: media.song.name || "Canción",
          mimeType: media.song.mimeType || "audio/wav",
          duration: audioBuffer.duration
        };
        await this.persistSongAudio(this.songBuffer.name, arrBuf, this.songMeta.mimeType);
      } catch (_) {}
    }

    if (snap.channelPrograms) this.channelPrograms = { ...this.channelPrograms, ...snap.channelPrograms };
    if (snap.channelBanks) this.channelBanks = { ...this.channelBanks, ...snap.channelBanks };
    if (snap.channelSampleMap) this.channelSampleMap = { ...this.channelSampleMap, ...snap.channelSampleMap };
    if (snap.sf2Assignments) this.sf2Assignments = { ...this.sf2Assignments, ...snap.sf2Assignments };
    if (snap.selectedPrograms) this.selectedPrograms = { ...this.selectedPrograms, ...snap.selectedPrograms };
    if (snap.activeDrumKitBank) this.setActiveDrumKitBank(snap.activeDrumKitBank);
    if (snap.bassEditConfig) this.setBassEditConfig(snap.bassEditConfig);
    if (snap.guitarEditConfig) this.setGuitarEditConfig(snap.guitarEditConfig);
    if (snap.channelEditConfigs && typeof snap.channelEditConfigs === "object") {
      Object.entries(snap.channelEditConfigs).forEach(([ch, cfg]) => {
        this.setChannelEditConfig(Number(ch), cfg);
      });
    }
    if (snap.styleEqConfig) {
      Object.entries(snap.styleEqConfig).forEach(([band, val]) => {
        this.setStyleEq(band, val);
      });
    }
    if (typeof snap.midiOctaveShift === "number") this.setMidiOctaveShift(snap.midiOctaveShift);
    if (snap.midiChannelOctaves) this.midiChannelOctaves = { ...this.midiChannelOctaves, ...snap.midiChannelOctaves };
    if (typeof snap.reverbAmount === "number") this.reverbAmount = snap.reverbAmount;
    if (typeof snap.delayAmount === "number") this.delayAmount = snap.delayAmount;
    this.applyVolumes();

    if (styleDoc?.id) {
      this.activeStyleId = styleDoc.id;
      this.styleDocuments[styleDoc.id] = {
        id: styleDoc.id,
        name: styleDoc.name || "Estilo Restaurado",
        tempo: Number(styleDoc.tempo || 120),
        timeSignature: styleDoc.timeSignature || "4/4",
        category: styleDoc.category || "User Style",
        document: styleDoc,
        backup: bundle,
        updatedAt: Date.now()
      };
      await this.putStoreRecord("style_docs", this.styleDocuments[styleDoc.id]);
    }

    this.rebuildSampleLibrary();
    await this.persistEngineState();
    return styleDoc;
  }

  async exportStyleFile(styleData = {}, extension = "sty") {
    const record = await this.saveStyleDocumentWithBackup(styleData, { includeFullMediaBackup: true });
    const safeName =
      String(record.name || "estilo")
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, "_")
        .replace(/^_|_$/g, "") || "estilo";
    const ext = extension === "json" ? "json" : "sty";
    const blob = new Blob([JSON.stringify(record.backup)], {
      type: ext === "json" ? "application/json" : "application/octet-stream"
    });
    return { fileName: `${safeName}.${ext}`, blob, record };
  }

  async importStyleFile(file) {
    if (!file) throw new Error("No se seleccionó ningún archivo de estilo.");
    await this.persistMediaFile(file, "style");
    const text = await file.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (_) {
      throw new Error("El archivo .STY/.JSON no contiene una estructura válida de respaldo.");
    }
    return this.restoreStyleBackupBundle(parsed);
  }

  async deleteStyleDocument(styleId) {
    const id = String(styleId);
    delete this.styleDocuments[id];
    if (this.activeStyleId === id) {
      this.activeStyleId = Object.keys(this.styleDocuments)[0] || "";
    }
    await this.deleteStoreRecord("style_docs", id);
    await this.persistEngineState();
  }

  listSavedStyles() {
    return Object.values(this.styleDocuments || {}).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  arrayBufferToBase64(buffer) {
    if (!buffer) return "";
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + chunkSize)));
    }
    return typeof btoa === "function" ? btoa(binary) : "";
  }

  base64ToArrayBuffer(base64) {
    if (!base64 || typeof atob !== "function") return new ArrayBuffer(0);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  audioBufferToWavArrayBuffer(buffer) {
    const numChannels = buffer.numberOfChannels || 1;
    const sampleRate = buffer.sampleRate || 44100;
    const numSamples = buffer.length;
    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataSize = numSamples * blockAlign;
    const outBuf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(outBuf);

    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);

    const channels = [];
    for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      for (let c = 0; c < numChannels; c++) {
        const s = Math.max(-1, Math.min(1, channels[c][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return outBuf;
  }

  audioBufferToWavBlob(buffer) {
    return new Blob([this.audioBufferToWavArrayBuffer(buffer)], { type: "audio/wav" });
  }

  async exportChannelWavSamplesSerializable() {
    const out = [];
    for (const wav of this.channelWavSamples || []) {
      if (!wav?.buffer) continue;
      try {
        const wavBlob = this.audioBufferToWavBlob(wav.buffer);
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(wavBlob);
        });
        out.push({ id: wav.id, name: wav.name, rootKey: wav.rootKey ?? 60, dataUrl });
      } catch (_) {}
    }
    return out;
  }

  async importChannelWavSamplesSerializable(list = []) {
    if (!Array.isArray(list) || list.length === 0) return [];
    this.ensureContext();
    const restored = [];
    for (const item of list) {
      if (!item?.dataUrl) continue;
      try {
        const res = await fetch(item.dataUrl);
        const arrBuf = await res.arrayBuffer();
        const audioBuffer = await this.ctx.decodeAudioData(arrBuf.slice(0));
        const entry = {
          id: item.id || `wav_${Date.now()}`,
          name: item.name || "Sample Audio",
          buffer: audioBuffer,
          rootKey: this.clamp(item.rootKey ?? 60, 0, 127, 60)
        };
        this.channelWavSamples = [
          entry,
          ...this.channelWavSamples.filter((w) => w.id !== entry.id && w.name !== entry.name)
        ];
        await this.persistChannelWavEntry(entry, arrBuf);
        restored.push(entry);
      } catch (_) {}
    }
    this.rebuildSampleLibrary();
    return restored;
  }

  // =========================================================================
  // EDICIÓN DE BAJO, GUITARRA Y CANALES 13..16
  // =========================================================================

  getBassEditConfig() {
    return { ...this.bassEditConfig };
  }

  getGuitarEditConfig() {
    return { ...this.guitarEditConfig };
  }

  _getDefaultChannelEditConfig(ch = 13) {
    const c = Number(ch);
    return {
      octave: 0,
      pitchSemis: 0,
      volume: 1.0,
      attack: 0.01,
      release: 0.25,
      chorusMix: c === 14 ? 0.35 : 0.15,
      reverbMix: c === 14 ? 0.4 : 0.2,
      delayMix: 0.0,
      driveAmount: 0.0,
      lowDb: 0,
      midDb: 0,
      highDb: 1
    };
  }

  getChannelEditConfig(ch) {
    const c = Number(ch);
    if (!this.channelEditConfigs[c]) {
      this.channelEditConfigs[c] = this._getDefaultChannelEditConfig(c);
    }
    return { ...this.channelEditConfigs[c] };
  }

  _buildChannelChain(ch) {
    const c = Number(ch);
    if (!this.ctx || !this.accompanimentGain) return null;
    const cfg = this.getChannelEditConfig(c);

    const input = this.ctx.createGain();
    input.gain.value = 1.0;

    const drive = this.ctx.createWaveShaper();
    drive.curve = this.makeDriveCurve(cfg.driveAmount ?? 0);
    drive.oversample = "2x";

    const lowEq = this.ctx.createBiquadFilter();
    lowEq.type = "lowshelf";
    lowEq.frequency.value = 180;
    lowEq.gain.value = this.clamp(cfg.lowDb ?? 0, -12, 12, 0);

    const midEq = this.ctx.createBiquadFilter();
    midEq.type = "peaking";
    midEq.frequency.value = 1100;
    midEq.Q.value = 1.1;
    midEq.gain.value = this.clamp(cfg.midDb ?? 0, -12, 12, 0);

    const highEq = this.ctx.createBiquadFilter();
    highEq.type = "highshelf";
    highEq.frequency.value = 3800;
    highEq.gain.value = this.clamp(cfg.highDb ?? 1, -12, 12, 1);

    const chorusDelay = this.ctx.createDelay(0.05);
    chorusDelay.delayTime.value = 0.019;
    const chorusGain = this.ctx.createGain();
    chorusGain.gain.value = this.clamp(cfg.chorusMix ?? 0.15, 0, 1, 0.15);

    const revSend = this.ctx.createGain();
    revSend.gain.value = this.clamp(cfg.reverbMix ?? 0.2, 0, 1, 0.2);

    const delSend = this.ctx.createGain();
    delSend.gain.value = this.clamp(cfg.delayMix ?? 0, 0, 1, 0);

    const output = this.ctx.createGain();
    output.gain.value = this.clamp(cfg.volume ?? 1.0, 0, 1.5, 1.0);

    input.connect(drive);
    drive.connect(lowEq);
    lowEq.connect(midEq);
    midEq.connect(highEq);
    highEq.connect(output);

    highEq.connect(chorusDelay);
    chorusDelay.connect(chorusGain);
    chorusGain.connect(output);

    if (this.reverbSendGain) {
      highEq.connect(revSend);
      revSend.connect(this.reverbSendGain);
    }
    if (this.delaySendGain) {
      highEq.connect(delSend);
      delSend.connect(this.delaySendGain);
    }

    output.connect(this.accompanimentGain);

    this.channelEditNodes[c] = {
      input,
      drive,
      lowEq,
      midEq,
      highEq,
      chorusDelay,
      chorusGain,
      revSend,
      delSend,
      output
    };
    return this.channelEditNodes[c];
  }

  setChannelEditConfig(ch, patch = {}) {
    const c = Number(ch);
    const cur = this.getChannelEditConfig(c);
    const next = {
      ...cur,
      ...patch,
      octave: this._clampInt(patch.octave ?? cur.octave, -3, 3, cur.octave),
      pitchSemis: this._clampInt(patch.pitchSemis ?? cur.pitchSemis, -24, 24, cur.pitchSemis),
      volume: this.clamp(patch.volume ?? cur.volume, 0, 1.5, cur.volume),
      attack: this.clamp(patch.attack ?? cur.attack, 0.001, 1.5, cur.attack),
      release: this.clamp(patch.release ?? cur.release, 0.02, 3.0, cur.release),
      chorusMix: this.clamp(patch.chorusMix ?? cur.chorusMix, 0, 1, cur.chorusMix),
      reverbMix: this.clamp(patch.reverbMix ?? cur.reverbMix, 0, 1, cur.reverbMix),
      delayMix: this.clamp(patch.delayMix ?? cur.delayMix, 0, 1, cur.delayMix),
      driveAmount: this.clamp(patch.driveAmount ?? cur.driveAmount, 0, 1, cur.driveAmount),
      lowDb: this.clamp(patch.lowDb ?? cur.lowDb, -12, 12, cur.lowDb),
      midDb: this.clamp(patch.midDb ?? cur.midDb, -12, 12, cur.midDb),
      highDb: this.clamp(patch.highDb ?? cur.highDb, -12, 12, cur.highDb)
    };
    this.channelEditConfigs[c] = next;

    if (this.ctx) {
      const nodes = this.channelEditNodes[c] || this._buildChannelChain(c);
      if (nodes) {
        const now = this.ctx.currentTime;
        nodes.drive.curve = this.makeDriveCurve(next.driveAmount);
        nodes.lowEq.gain.setTargetAtTime(next.lowDb, now, 0.02);
        nodes.midEq.gain.setTargetAtTime(next.midDb, now, 0.02);
        nodes.highEq.gain.setTargetAtTime(next.highDb, now, 0.02);
        nodes.chorusGain.gain.setTargetAtTime(next.chorusMix, now, 0.02);
        nodes.revSend.gain.setTargetAtTime(next.reverbMix, now, 0.02);
        nodes.delSend.gain.setTargetAtTime(next.delayMix, now, 0.02);
        nodes.output.gain.setTargetAtTime(next.volume, now, 0.02);
      }
    }
    return { ...next };
  }

  resetChannelEditConfig(ch) {
    const c = Number(ch);
    this.channelEditConfigs[c] = this._getDefaultChannelEditConfig(c);
    return this.setChannelEditConfig(c, this.channelEditConfigs[c]);
  }

  setStyleEq(band, dbValue) {
    const val = this.clamp(dbValue, -12, 12, 0);
    if (band === "low" || band === "mid" || band === "high") {
      this.styleEqConfig[band] = val;
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const nodeMap = {
      low: this.styleEqLow,
      mid: this.styleEqMid,
      high: this.styleEqHigh
    };
    if (nodeMap[band]) {
      nodeMap[band].gain.setTargetAtTime(val, now, 0.02);
    }
  }

  makeDriveCurve(amount = 0.15) {
    const k = this.clamp(amount, 0, 1, 0.15) * 90;
    const nSamples = 256;
    const curve = new Float32Array(nSamples);
    if (k <= 0.01) {
      for (let i = 0; i < nSamples; i++) {
        curve[i] = (i * 2) / nSamples - 1;
      }
      return curve;
    }
    const deg = Math.PI / 180;
    for (let i = 0; i < nSamples; i++) {
      const x = (i * 2) / nSamples - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  applyBassEditToNodes() {
    if (!this.ctx || !this.bassComp) return;
    const now = this.ctx.currentTime;
    const cfg = this.bassEditConfig;
    const amt = this.clamp(cfg.compAmount ?? 0.45, 0, 1, 0.45);

    this.bassComp.threshold.setTargetAtTime(-10 - amt * 28, now, 0.02);
    this.bassComp.knee.setTargetAtTime(12 + amt * 18, now, 0.02);
    this.bassComp.ratio.setTargetAtTime(1.5 + amt * 8.5, now, 0.02);
    this.bassComp.attack.setTargetAtTime(0.008, now, 0.02);
    this.bassComp.release.setTargetAtTime(0.18 + amt * 0.16, now, 0.02);

    if (this.bassEqLow) this.bassEqLow.gain.setTargetAtTime(this.clamp(cfg.lowDb ?? 0, -12, 12, 0), now, 0.02);
    if (this.bassEqMid) this.bassEqMid.gain.setTargetAtTime(this.clamp(cfg.midDb ?? 0, -12, 12, 0), now, 0.02);
    if (this.bassEqHigh) this.bassEqHigh.gain.setTargetAtTime(this.clamp(cfg.highDb ?? 0, -12, 12, 0), now, 0.02);
    if (this.bassOutGain) {
      this.bassOutGain.gain.setTargetAtTime(this.clamp(cfg.volume ?? 1.0, 0, 1.6, 1.0), now, 0.02);
    }
  }

  applyGuitarEditToNodes() {
    if (!this.ctx || !this.guitarOutGain) return;
    const now = this.ctx.currentTime;
    const cfg = this.guitarEditConfig;

    if (this.guitarDriveShaper) {
      this.guitarDriveShaper.curve = this.makeDriveCurve(cfg.driveAmount ?? 0);
    }
    if (this.guitarDriveGain) {
      const driveBoost = 1 + this.clamp(cfg.driveAmount ?? 0, 0, 1, 0) * 1.1;
      this.guitarDriveGain.gain.setTargetAtTime(driveBoost, now, 0.02);
    }
    if (this.guitarEqLow) this.guitarEqLow.gain.setTargetAtTime(this.clamp(cfg.lowDb ?? 0, -12, 12, 0), now, 0.02);
    if (this.guitarEqMid) this.guitarEqMid.gain.setTargetAtTime(this.clamp(cfg.midDb ?? 0, -12, 12, 0), now, 0.02);
    if (this.guitarEqHigh) this.guitarEqHigh.gain.setTargetAtTime(this.clamp(cfg.highDb ?? 0, -12, 12, 0), now, 0.02);

    const chorusMix = this.clamp(cfg.chorusMix ?? 0, 0, 1, 0);
    if (this.guitarChorusWetGain) {
      this.guitarChorusWetGain.gain.setTargetAtTime(chorusMix * 0.85, now, 0.02);
    }
    if (this.guitarChorusLfoGain) {
      this.guitarChorusLfoGain.gain.setTargetAtTime(0.0012 + chorusMix * 0.0035, now, 0.02);
    }
    if (this.guitarRevSend) {
      this.guitarRevSend.gain.setTargetAtTime(this.clamp(cfg.reverbMix ?? 0, 0, 1, 0) * 0.75, now, 0.02);
    }
    if (this.guitarDelSend) {
      this.guitarDelSend.gain.setTargetAtTime(this.clamp(cfg.delayMix ?? 0, 0, 1, 0) * 0.75, now, 0.02);
    }
    this.guitarOutGain.gain.setTargetAtTime(this.clamp(cfg.volume ?? 1.0, 0, 1.6, 1.0), now, 0.02);
  }

  setBassEditConfig(patch = {}) {
    const cur = this.bassEditConfig;
    this.bassEditConfig = {
      ...cur,
      octave: patch.octave !== undefined ? this._clampInt(patch.octave, -2, 2, cur.octave) : cur.octave,
      volume: patch.volume !== undefined ? this.clamp(patch.volume, 0, 1.5, cur.volume) : cur.volume,
      compAmount: patch.compAmount !== undefined ? this.clamp(patch.compAmount, 0, 1, cur.compAmount) : cur.compAmount,
      lowDb: patch.lowDb !== undefined ? this.clamp(patch.lowDb, -12, 12, cur.lowDb) : cur.lowDb,
      midDb: patch.midDb !== undefined ? this.clamp(patch.midDb, -12, 12, cur.midDb) : cur.midDb,
      highDb: patch.highDb !== undefined ? this.clamp(patch.highDb, -12, 12, cur.highDb) : cur.highDb,
      sustainAmount:
        patch.sustainAmount !== undefined
          ? this.clamp(patch.sustainAmount, 0, 1, cur.sustainAmount)
          : cur.sustainAmount
    };
    this.applyBassEditToNodes();
    return this.getBassEditConfig();
  }

  resetBassEditConfig() {
    this.bassEditConfig = this._getDefaultBassEditConfig();
    this.applyBassEditToNodes();
    return this.getBassEditConfig();
  }

  setGuitarEditConfig(patch = {}) {
    const cur = this.guitarEditConfig;
    this.guitarEditConfig = {
      ...cur,
      octave: patch.octave !== undefined ? this._clampInt(patch.octave, -2, 2, cur.octave) : cur.octave,
      volume: patch.volume !== undefined ? this.clamp(patch.volume, 0, 1.5, cur.volume) : cur.volume,
      lowDb: patch.lowDb !== undefined ? this.clamp(patch.lowDb, -12, 12, cur.lowDb) : cur.lowDb,
      midDb: patch.midDb !== undefined ? this.clamp(patch.midDb, -12, 12, cur.midDb) : cur.midDb,
      highDb: patch.highDb !== undefined ? this.clamp(patch.highDb, -12, 12, cur.highDb) : cur.highDb,
      chorusMix: patch.chorusMix !== undefined ? this.clamp(patch.chorusMix, 0, 1, cur.chorusMix) : cur.chorusMix,
      reverbMix: patch.reverbMix !== undefined ? this.clamp(patch.reverbMix, 0, 1, cur.reverbMix) : cur.reverbMix,
      delayMix: patch.delayMix !== undefined ? this.clamp(patch.delayMix, 0, 1, cur.delayMix) : cur.delayMix,
      driveAmount:
        patch.driveAmount !== undefined
          ? this.clamp(patch.driveAmount, 0, 1, cur.driveAmount)
          : cur.driveAmount,
      sustainAmount:
        patch.sustainAmount !== undefined
          ? this.clamp(patch.sustainAmount, 0, 1, cur.sustainAmount)
          : cur.sustainAmount
    };
    this.applyGuitarEditToNodes();
    return this.getGuitarEditConfig();
  }

  resetGuitarEditConfig() {
    this.guitarEditConfig = this._getDefaultGuitarEditConfig();
    this.applyGuitarEditToNodes();
    return this.getGuitarEditConfig();
  }

  setOtsSilentOnAssign(silent = true) {
    this.otsSilentOnAssign = Boolean(silent);
  }

  setActiveDrumKitBank(bank = { msb: 127, lsb: 0, program: 1 }) {
    const msb = Number(bank?.msb ?? 127);
    const lsb = Number(bank?.lsb ?? 0);
    const program = Number(bank?.program ?? 1);
    this.activeDrumKitBank = { msb, lsb, program };
    if (typeof window !== "undefined" && typeof window.resolveYamahaDrumKit === "function") {
      this.activeDrumKitMode = window.resolveYamahaDrumKit(this.activeDrumKitBank)?.mode || "standard";
    } else {
      this.activeDrumKitMode = "standard";
    }
    return this.activeDrumKitBank;
  }

  initDefaultMidiMappings() {
    const baseDrums = [
      36, 38, 37, 42, 46, 49, 51, 50, 47, 43, 41, 56, 73, 74, 62, 63, 64, 65, 66, 75, 82,
      35, 39, 40, 44, 45, 48, 52, 53, 54, 55, 57, 58, 59, 60, 61, 67, 68, 69, 70, 71, 72, 76, 77
    ];
    const baseMelodic = [
      24, 26, 28, 29, 31, 33, 35, 36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53, 55, 57, 59, 60,
      62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84
    ];
    for (let ch = 1; ch <= 16; ch++) {
      this.midiChannelOctaves[ch] = 0;
      const source = ch === 9 || ch === 10 ? baseDrums : baseMelodic;
      this.midiCustomKeyMap[ch] = source.map((note, idx) => ({
        index: idx,
        note,
        label: `CH${ch} • PAD ${idx + 1} (${note})`
      }));
    }
  }

  setMidiOctaveShift(semitones) {
    this.midiOctaveShift = this.clamp(semitones, -48, 48, 0);
  }

  setMidiChannelOctave(channel, octaves) {
    this.midiChannelOctaves[Number(channel)] = this.clamp(octaves, -4, 4, 0);
  }

  assignMidiKeyNote(channel, slotIndex, midiNote, label = "") {
    const ch = Number(channel);
    const idx = Number(slotIndex);
    if (!this.midiCustomKeyMap[ch]) this.midiCustomKeyMap[ch] = [];
    const clampedNote = this.clamp(midiNote, 0, 127, 60);
    this.midiCustomKeyMap[ch][idx] = {
      index: idx,
      note: clampedNote,
      label: label || `CH${ch} • PAD ${idx + 1} (${clampedNote})`
    };
  }

  resolveMidiNote(channel, rawNote) {
    const ch = Number(channel);
    const chOct = (this.midiChannelOctaves[ch] || 0) * 12;
    return this.clamp(Number(rawNote) + this.midiOctaveShift + chOct, 0, 127, 60);
  }

  getChannelBus(channel, program = 0, targetBusType = "accompaniment") {
    const ch = Number(channel);
    const p = Number(program) || 0;
    if (ch === 11 || (p >= 32 && p <= 39)) return this.bassBusIn || this.accompanimentGain;
    if (ch === 12 || (p >= 24 && p <= 31)) return this.guitarBusIn || this.accompanimentGain;
    if (ch >= 13 && ch <= 16) {
      const chNodes = this.channelEditNodes[ch] || this._buildChannelChain(ch);
      if (chNodes?.input) return chNodes.input;
    }
    if (targetBusType === "lead") return this.leadGain;
    if (targetBusType === "drums") return this.drumGain;
    return this.accompanimentGain;
  }

  getChannelSustain(channel, program = 0) {
    const ch = Number(channel);
    const p = Number(program) || 0;
    if (ch === 11 || (p >= 32 && p <= 39)) {
      return this.clamp(this.bassEditConfig?.sustainAmount ?? 0.65, 0, 1, 0.65);
    }
    if (ch === 12 || (p >= 24 && p <= 31)) {
      return this.clamp(this.guitarEditConfig?.sustainAmount ?? 0.65, 0, 1, 0.65);
    }
    return 0.65;
  }

  getChannelOctaveSemitones(channel, program = 0) {
    const ch = Number(channel);
    const p = Number(program) || 0;
    if (ch === 11 || (p >= 32 && p <= 39)) {
      return (Number(this.bassEditConfig?.octave) || 0) * 12;
    }
    if (ch === 12 || (p >= 24 && p <= 31)) {
      return (Number(this.guitarEditConfig?.octave) || 0) * 12;
    }
    if (ch >= 13 && ch <= 16) {
      const cfg = this.getChannelEditConfig(ch);
      return (Number(cfg.octave) || 0) * 12 + (Number(cfg.pitchSemis) || 0);
    }
    return 0;
  }

  registerVoice(voiceKey, sources = [], gainNode = null, releaseSec = 0.2, expiresAtSec = null) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    for (const [k, v] of this.activeVoices.entries()) {
      if (v.expiresAtSec && v.expiresAtSec <= now) {
        this.activeVoices.delete(k);
      }
    }

    while (this.activeVoices.size >= this.maxPolyphony) {
      const oldestKey = this.activeVoices.keys().next().value;
      if (oldestKey === undefined) break;
      this.releaseVoice(oldestKey, 0.04);
    }

    if (this.activeVoices.has(voiceKey)) {
      this.releaseVoice(voiceKey, 0.03);
    }

    this.activeVoices.set(voiceKey, {
      sources,
      gainNode,
      releaseSec: Math.max(0.05, releaseSec),
      expiresAtSec
    });
  }

  releaseVoice(voiceKey, customReleaseSec = null) {
    if (!this.ctx) return;
    const entry = this.activeVoices.get(voiceKey);
    if (!entry) return;
    this.activeVoices.delete(voiceKey);

    const now = this.ctx.currentTime;
    const rel = customReleaseSec !== null ? Math.max(0.03, customReleaseSec) : entry.releaseSec;

    if (entry.gainNode) {
      try {
        entry.gainNode.gain.cancelScheduledValues(now);
        const curVal = Math.max(0.0004, entry.gainNode.gain.value || 0.05);
        entry.gainNode.gain.setValueAtTime(curVal, now);
        entry.gainNode.gain.setTargetAtTime(0.0001, now, rel * 0.35);
      } catch (_) {}
    }

    const stopAt = now + rel * 4.5 + 0.05;
    for (const src of entry.sources || []) {
      try {
        src.stop(stopAt);
      } catch (_) {}
    }
  }

  noteOn(channel, midiNote, velocity = 95, program = null, targetBusType = "accompaniment", voiceId = null) {
    const ch = Number(channel);
    if (ch === 9 || ch === 10) {
      this.playDrum(midiNote, velocity, ch);
      return;
    }
    const prog = this.getChannelProgram(ch, program);
    const sust = this.getChannelSustain(ch, prog);
    const longHold = 1.2 + sust * 2.5;
    const key = voiceId || `${ch}:${Number(midiNote)}`;

    if (this.channelSampleMap?.[ch] && this.playChannelSample(ch, midiNote, longHold, velocity, prog, targetBusType, key)) {
      return;
    }

    this.playSynthInstrument(prog, midiNote, longHold, velocity, targetBusType, ch, key);
  }

  noteOff(channel, midiNote, voiceId = null, releaseSec = null) {
    this.releaseVoice(voiceId || `${Number(channel)}:${Number(midiNote)}`, releaseSec);
  }

  allNotesOff() {
    if (!this.ctx) return;
    for (const k of Array.from(this.activeVoices.keys())) {
      this.releaseVoice(k, 0.05);
    }
  }

  assignChannelSample(channel, assignment = null) {
    const ch = Number(channel);
    if (!assignment) {
      delete this.channelSampleMap[ch];
      this.persistEngineState();
      return null;
    }
    this.channelSampleMap[ch] = { ...assignment };
    this.persistEngineState();
    return this.channelSampleMap[ch];
  }

  clearChannelSample(channel) {
    delete this.channelSampleMap[Number(channel)];
    this.persistEngineState();
  }

  getChannelSample(channel) {
    return this.channelSampleMap[Number(channel)] || null;
  }

  async loadChannelWavFile(channel, file, rootKey = 60) {
    this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    const cleanName = file.name.replace(/\.[^/.]+$/, "") || "Sample Audio";
    const wavId = `wav_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const parsedRoot = this.clamp(rootKey, 0, 127, 60);

    const entry = {
      id: wavId,
      name: cleanName,
      fileName: file.name,
      mimeType: file.type || "audio/wav",
      buffer: audioBuffer,
      rootKey: parsedRoot
    };

    this.channelWavSamples = [
      entry,
      ...this.channelWavSamples.filter((s) => s.name !== cleanName)
    ];

    await this.persistChannelWavEntry(entry, arrayBuffer, entry.mimeType);

    const assignment = {
      type: "wav",
      wavId,
      name: cleanName,
      rootKey: parsedRoot,
      label: `[WAV] ${cleanName}`
    };

    if (channel !== undefined && channel !== null) {
      this.assignChannelSample(channel, assignment);
    }
    this.rebuildSampleLibrary();
    return { ...entry, assignment };
  }

  getChannelSoundOptions(channel, gmList = []) {
    const options = [];
    for (const item of gmList) {
      options.push({
        value: `gm:${item.program}`,
        label: item.label || item.name || `GM ${item.program}`,
        kind: "gm",
        program: item.program
      });
    }
    for (const bank of this.sf2Banks || []) {
      (bank.presets || []).forEach((preset, pIdx) => {
        options.push({
          value: `sf2:${bank.id}:${pIdx}`,
          label: `[SF2] ${bank.name} - ${preset.name}`,
          kind: "sf2",
          bankId: bank.id,
          presetIndex: pIdx
        });
      });
    }
    for (const wav of this.channelWavSamples || []) {
      options.push({
        value: `wav:${wav.id}`,
        label: `[WAV] ${wav.name}`,
        kind: "wav",
        wavId: wav.id,
        rootKey: wav.rootKey ?? 60
      });
    }
    return options;
  }

  playChannelSample(
    channel,
    midiNote,
    durationSec = 0.35,
    velocity = 95,
    program = 0,
    targetBusType = "accompaniment",
    voiceKey = null
  ) {
    const ch = Number(channel);
    const assigned = this.channelSampleMap[ch];
    if (!assigned) return false;

    this.ensureContext();
    if (!this.ctx) return false;

    const now = this.ctx.currentTime;
    const resolvedNote = this._resolvePlayedNote(ch, program, midiNote);
    const sust = this.getChannelSustain(ch, program);
    const baseDur = Math.max(0.18, Number(durationSec) || 0.35);
    const holdTime = Math.max(0.14, baseDur * (0.75 + sust * 0.85));
    const tauRelease = Math.max(0.16, 0.14 + sust * 0.42);
    const midiVel = this.clamp(velocity, 1, 127, 95);
    const vel = this.clamp(midiVel / 120, 0.05, 1.0, 0.75);
    const bus = this.getChannelBus(ch, program, targetBusType);

    if (assigned.type === "sf2") {
      const bank = (this.sf2Banks || []).find((b) => b.id === assigned.bankId);
      const preset = bank?.presets?.[Number(assigned.presetIndex)];
      if (!preset || !Array.isArray(preset.zones) || preset.zones.length === 0) return false;

      const matching = preset.zones.filter(
        (z) =>
          resolvedNote >= z.loKey &&
          resolvedNote <= z.hiKey &&
          midiVel >= (z.loVel ?? 0) &&
          midiVel <= (z.hiVel ?? 127)
      );
      const fallbackByKey = preset.zones.filter((z) => resolvedNote >= z.loKey && resolvedNote <= z.hiKey);
      const chosenZones = matching.length > 0 ? matching : fallbackByKey.length > 0 ? fallbackByKey : [preset.zones[0]];
      const layerScale = chosenZones.length > 1 ? 1 / Math.sqrt(chosenZones.length) : 1;

      const spawnedSources = [];
      let masterGain = null;
      const stopAt = now + holdTime + tauRelease * 5.5 + 0.15;

      for (const zone of chosenZones) {
        if (!zone?.buffer) continue;
        const semitoneDiff = resolvedNote - Number(zone.rootKey ?? 60) + Number(zone.tuneSemis ?? 0);
        const rate = this.clamp(Math.pow(2, semitoneDiff / 12), 0.2, 4.5, 1.0);

        const src = this.ctx.createBufferSource();
        src.buffer = zone.buffer;
        src.playbackRate.setValueAtTime(rate, now);

        if (zone.hasLoop && zone.loopEndSec > zone.loopStartSec + 0.01) {
          src.loop = true;
          src.loopStart = zone.loopStartSec;
          src.loopEnd = zone.loopEndSec;
        }

        const gain = this.ctx.createGain();
        const zoneGainScale = Math.pow(10, -Number(zone.attenuationDb ?? 0) / 20);
        const peak = vel * 0.75 * layerScale * zoneGainScale;

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.008);
        gain.gain.setTargetAtTime(peak * (0.55 + sust * 0.25), now + 0.012, Math.max(0.1, holdTime * 0.5));
        gain.gain.setTargetAtTime(0.0004, now + holdTime, tauRelease);

        src.connect(gain);
        gain.connect(bus);
        src.start(now);
        src.stop(stopAt);
        spawnedSources.push(src);
        if (!masterGain) masterGain = gain;
      }

      if (spawnedSources.length > 0) {
        this.registerVoice(voiceKey || `ch:${ch}:${resolvedNote}:${now}`, spawnedSources, masterGain, tauRelease, stopAt);
        return true;
      }
      return false;
    }

    if (assigned.type === "wav") {
      const wavEntry = (this.channelWavSamples || []).find((w) => w.id === assigned.wavId);
      if (!wavEntry?.buffer) return false;

      const rootKey = Number(assigned.rootKey ?? wavEntry.rootKey ?? 60);
      const rate = this.clamp(Math.pow(2, (resolvedNote - rootKey) / 12), 0.2, 4.5, 1.0);

      const src = this.ctx.createBufferSource();
      src.buffer = wavEntry.buffer;
      src.playbackRate.setValueAtTime(rate, now);

      const gain = this.ctx.createGain();
      const peak = vel * 0.85;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.008);
      gain.gain.setTargetAtTime(peak * (0.6 + sust * 0.25), now + 0.012, Math.max(0.1, holdTime * 0.5));
      gain.gain.setTargetAtTime(0.0004, now + holdTime, tauRelease);

      src.connect(gain);
      gain.connect(bus);

      const stopAt = now + holdTime + tauRelease * 5.5 + 0.15;
      src.start(now);
      src.stop(stopAt);
      this.registerVoice(voiceKey || `ch:${ch}:${resolvedNote}:${now}`, [src], gain, tauRelease, stopAt);
      return true;
    }

    return false;
  }

  ensureContext() {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.drumGain = this.ctx.createGain();
      this.accompanimentGain = this.ctx.createGain();
      this.leadGain = this.ctx.createGain();

      this.styleEqLow = this.ctx.createBiquadFilter();
      this.styleEqLow.type = "lowshelf";
      this.styleEqLow.frequency.value = 180;
      this.styleEqLow.gain.value = this.styleEqConfig.low ?? 2;

      this.styleEqMid = this.ctx.createBiquadFilter();
      this.styleEqMid.type = "peaking";
      this.styleEqMid.frequency.value = 1100;
      this.styleEqMid.Q.value = 1.0;
      this.styleEqMid.gain.value = this.styleEqConfig.mid ?? 0;

      this.styleEqHigh = this.ctx.createBiquadFilter();
      this.styleEqHigh.type = "highshelf";
      this.styleEqHigh.frequency.value = 4500;
      this.styleEqHigh.gain.value = this.styleEqConfig.high ?? 2;

      this.reverbSendGain = this.ctx.createGain();
      this.reverbReturnGain = this.ctx.createGain();
      this.delaySendGain = this.ctx.createGain();
      this.delayReturnGain = this.ctx.createGain();

      const delayNode = this.ctx.createDelay(1.0);
      delayNode.delayTime.value = 0.24;
      const delayFeedback = this.ctx.createGain();
      delayFeedback.gain.value = 0.28;
      this.delaySendGain.connect(delayNode);
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayNode.connect(this.delayReturnGain);
      this.delayReturnGain.connect(this.masterGain);

      const convolver = this.ctx.createConvolver();
      convolver.buffer = this.createImpulseResponse(1.6, 2.4);
      this.reverbSendGain.connect(convolver);
      convolver.connect(this.reverbReturnGain);
      this.reverbReturnGain.connect(this.masterGain);

      this.bassBusIn = this.ctx.createGain();
      this.bassComp = this.ctx.createDynamicsCompressor();
      this.bassEqLow = this.ctx.createBiquadFilter();
      this.bassEqLow.type = "lowshelf";
      this.bassEqLow.frequency.value = 110;
      this.bassEqMid = this.ctx.createBiquadFilter();
      this.bassEqMid.type = "peaking";
      this.bassEqMid.frequency.value = 650;
      this.bassEqMid.Q.value = 1.2;
      this.bassEqHigh = this.ctx.createBiquadFilter();
      this.bassEqHigh.type = "highshelf";
      this.bassEqHigh.frequency.value = 2800;
      this.bassOutGain = this.ctx.createGain();

      this.bassBusIn.connect(this.bassComp);
      this.bassComp.connect(this.bassEqLow);
      this.bassEqLow.connect(this.bassEqMid);
      this.bassEqMid.connect(this.bassEqHigh);
      this.bassEqHigh.connect(this.bassOutGain);
      this.bassOutGain.connect(this.accompanimentGain);

      this.guitarBusIn = this.ctx.createGain();
      this.guitarDriveShaper = this.ctx.createWaveShaper();
      this.guitarDriveGain = this.ctx.createGain();
      this.guitarEqLow = this.ctx.createBiquadFilter();
      this.guitarEqLow.type = "lowshelf";
      this.guitarEqLow.frequency.value = 160;
      this.guitarEqMid = this.ctx.createBiquadFilter();
      this.guitarEqMid.type = "peaking";
      this.guitarEqMid.frequency.value = 1100;
      this.guitarEqMid.Q.value = 1.1;
      this.guitarEqHigh = this.ctx.createBiquadFilter();
      this.guitarEqHigh.type = "highshelf";
      this.guitarEqHigh.frequency.value = 3400;

      this.guitarDryGain = this.ctx.createGain();
      this.guitarDryGain.gain.value = 1.0;

      this.guitarChorusDelay = this.ctx.createDelay(0.05);
      this.guitarChorusDelay.delayTime.value = 0.016;
      this.guitarChorusLfo = this.ctx.createOscillator();
      this.guitarChorusLfo.type = "sine";
      this.guitarChorusLfo.frequency.value = 1.35;
      this.guitarChorusLfoGain = this.ctx.createGain();
      this.guitarChorusLfoGain.gain.value = 0.002;
      this.guitarChorusLfo.connect(this.guitarChorusLfoGain);
      this.guitarChorusLfoGain.connect(this.guitarChorusDelay.delayTime);
      this.guitarChorusLfo.start();

      this.guitarChorusWetGain = this.ctx.createGain();
      this.guitarRevSend = this.ctx.createGain();
      this.guitarDelSend = this.ctx.createGain();
      this.guitarOutGain = this.ctx.createGain();

      this.guitarBusIn.connect(this.guitarDriveShaper);
      this.guitarDriveShaper.connect(this.guitarDriveGain);
      this.guitarDriveGain.connect(this.guitarEqLow);
      this.guitarEqLow.connect(this.guitarEqMid);
      this.guitarEqMid.connect(this.guitarEqHigh);

      this.guitarEqHigh.connect(this.guitarDryGain);
      this.guitarDryGain.connect(this.guitarOutGain);

      this.guitarEqHigh.connect(this.guitarChorusDelay);
      this.guitarChorusDelay.connect(this.guitarChorusWetGain);
      this.guitarChorusWetGain.connect(this.guitarOutGain);

      this.guitarEqHigh.connect(this.guitarRevSend);
      this.guitarRevSend.connect(this.reverbSendGain);

      this.guitarEqHigh.connect(this.guitarDelSend);
      this.guitarDelSend.connect(this.delaySendGain);

      this.guitarOutGain.connect(this.accompanimentGain);

      for (const ch of [13, 14, 15, 16]) {
        this._buildChannelChain(ch);
      }

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;

      this.drumGain.connect(this.masterGain);
      this.accompanimentGain.connect(this.styleEqLow);
      this.styleEqLow.connect(this.styleEqMid);
      this.styleEqMid.connect(this.styleEqHigh);
      this.styleEqHigh.connect(this.masterGain);
      this.leadGain.connect(this.masterGain);

      this.drumGain.connect(this.reverbSendGain);
      this.styleEqHigh.connect(this.reverbSendGain);
      this.leadGain.connect(this.reverbSendGain);

      this.leadGain.connect(this.delaySendGain);
      this.styleEqHigh.connect(this.delaySendGain);

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.applyVolumes();
      this.applyBassEditToNodes();
      this.applyGuitarEditToNodes();
    }

    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  createImpulseResponse(duration = 1.5, decay = 2.0) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  getWhiteNoiseBuffer(durationSec = 0.5) {
    if (!this.ctx) return null;
    const key = `${this.ctx.sampleRate}:${durationSec.toFixed(2)}`;
    if (this._noiseBufferCache.has(key)) {
      return this._noiseBufferCache.get(key);
    }
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * durationSec));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBufferCache.set(key, buf);
    return buf;
  }

  applyVolumes() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const m = this.isMuted ? 0 : this.clamp(this.masterVolume, 0, 1.5, 0.85);
    this.masterGain.gain.setTargetAtTime(m, now, 0.015);
    this.drumGain.gain.setTargetAtTime(this.clamp(this.drumVolume, 0, 1.5, 0.92), now, 0.015);
    this.accompanimentGain.gain.setTargetAtTime(this.clamp(this.accompanimentVolume, 0, 1.5, 0.78), now, 0.015);
    this.leadGain.gain.setTargetAtTime(this.clamp(this.leadVolume, 0, 1.5, 0.88), now, 0.015);
    this.reverbSendGain.gain.setTargetAtTime(this.clamp(this.reverbAmount, 0, 1, 0.22) * 0.65, now, 0.015);
    this.reverbReturnGain.gain.setTargetAtTime(this.clamp(this.reverbAmount, 0, 1, 0.22) * 0.55, now, 0.015);
    this.delaySendGain.gain.setTargetAtTime(this.clamp(this.delayAmount, 0, 1, 0.14) * 0.55, now, 0.015);
    this.delayReturnGain.gain.setTargetAtTime(this.clamp(this.delayAmount, 0, 1, 0.14) * 0.45, now, 0.015);
  }

  setChannelVolumes({ master, drums, accompaniment, lead, reverb, delay } = {}) {
    if (master !== undefined) this.masterVolume = this.clamp(master, 0, 1.5, this.masterVolume);
    if (drums !== undefined) this.drumVolume = this.clamp(drums, 0, 1.5, this.drumVolume);
    if (accompaniment !== undefined) this.accompanimentVolume = this.clamp(accompaniment, 0, 1.5, this.accompanimentVolume);
    if (lead !== undefined) this.leadVolume = this.clamp(lead, 0, 1.5, this.leadVolume);
    if (reverb !== undefined) this.reverbAmount = this.clamp(reverb, 0, 1, this.reverbAmount);
    if (delay !== undefined) this.delayAmount = this.clamp(delay, 0, 1, this.delayAmount);
    this.applyVolumes();
    this.persistEngineState();
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    this.applyVolumes();
    return this.isMuted;
  }

  midiToFreq(note) {
    return 440 * Math.pow(2, (note - 69) / 12);
  }

  readFourCC(view, offset) {
    return (
      String.fromCharCode(view.getUint8(offset)) +
      String.fromCharCode(view.getUint8(offset + 1)) +
      String.fromCharCode(view.getUint8(offset + 2)) +
      String.fromCharCode(view.getUint8(offset + 3))
    );
  }

  readAsciiString(view, offset, maxLen) {
    let out = "";
    for (let i = 0; i < maxLen; i++) {
      const code = view.getUint8(offset + i);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out.trim();
  }

  parseRiffChunks(view, startOffset, endOffset) {
    const chunks = [];
    let pos = startOffset;
    while (pos + 8 <= endOffset) {
      const id = this.readFourCC(view, pos);
      const size = view.getUint32(pos + 4, true);
      const dataStart = pos + 8;
      const dataEnd = Math.min(endOffset, dataStart + size);
      chunks.push({ id, size, start: pos, dataStart, dataEnd });
      pos = dataStart + size + (size % 2);
    }
    return chunks;
  }

  parseSf2ArrayBuffer(arrayBuffer) {
    this.ensureContext();
    const view = new DataView(arrayBuffer);
    if (arrayBuffer.byteLength < 12) {
      throw new Error("Archivo .SF2 demasiado pequeño o corrupto.");
    }

    if (this.readFourCC(view, 0) !== "RIFF" || this.readFourCC(view, 8) !== "sfbk") {
      throw new Error("El archivo no es un SoundFont 2 válido (RIFF sfbk).");
    }

    const topChunks = this.parseRiffChunks(view, 12, arrayBuffer.byteLength);
    let smplChunk = null;
    const pdtaChunks = [];

    for (const ch of topChunks) {
      if (ch.id === "LIST" && ch.dataEnd - ch.dataStart >= 4) {
        const listType = this.readFourCC(view, ch.dataStart);
        const subChunks = this.parseRiffChunks(view, ch.dataStart + 4, ch.dataEnd);
        if (listType === "sdta") {
          smplChunk = subChunks.find((s) => s.id === "smpl") || null;
        } else if (listType === "pdta") {
          pdtaChunks.push(...subChunks);
        }
      }
    }

    const findSubChunk = (id) => pdtaChunks.find((c) => c.id === id) || null;
    const phdr = findSubChunk("phdr");
    const pbag = findSubChunk("pbag");
    const pgen = findSubChunk("pgen");
    const inst = findSubChunk("inst");
    const ibag = findSubChunk("ibag");
    const igen = findSubChunk("igen");
    const shdr = findSubChunk("shdr");

    if (!phdr || !pbag || !pgen || !inst || !ibag || !igen || !shdr || !smplChunk) {
      throw new Error("El archivo .SF2 no contiene las tablas obligatorias (phdr/inst/shdr/smpl).");
    }

    const sampleCount = Math.floor((smplChunk.dataEnd - smplChunk.dataStart) / 2);
    const rawSamples = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      rawSamples[i] = view.getInt16(smplChunk.dataStart + i * 2, true) / 32768;
    }

    const sampleHeaders = [];
    for (let off = shdr.dataStart; off + 46 <= shdr.dataEnd; off += 46) {
      sampleHeaders.push({
        name: this.readAsciiString(view, off, 20),
        start: view.getUint32(off + 20, true),
        end: view.getUint32(off + 24, true),
        startLoop: view.getUint32(off + 28, true),
        endLoop: view.getUint32(off + 32, true),
        sampleRate: view.getUint32(off + 36, true) || this.ctx.sampleRate,
        originalPitch: view.getUint8(off + 40),
        pitchCorrection: view.getInt8(off + 41),
        sampleLink: view.getUint16(off + 42, true),
        sampleType: view.getUint16(off + 44, true)
      });
    }

    const readGens = (chunk) => {
      const list = [];
      for (let off = chunk.dataStart; off + 4 <= chunk.dataEnd; off += 4) {
        list.push({
          oper: view.getUint16(off, true),
          amountInt: view.getInt16(off + 2, true),
          amountUint: view.getUint16(off + 2, true)
        });
      }
      return list;
    };

    const readBags = (chunk) => {
      const list = [];
      for (let off = chunk.dataStart; off + 4 <= chunk.dataEnd; off += 4) {
        list.push({
          genNdx: view.getUint16(off, true),
          modNdx: view.getUint16(off + 2, true)
        });
      }
      return list;
    };

    const instGens = readGens(igen);
    const instBags = readBags(ibag);
    const presetGens = readGens(pgen);
    const presetBags = readBags(pbag);

    const instruments = [];
    for (let off = inst.dataStart; off + 22 <= inst.dataEnd; off += 22) {
      instruments.push({
        name: this.readAsciiString(view, off, 20),
        bagNdx: view.getUint16(off + 20, true)
      });
    }

    const phdrEntries = [];
    for (let off = phdr.dataStart; off + 38 <= phdr.dataEnd; off += 38) {
      phdrEntries.push({
        name: this.readAsciiString(view, off, 20),
        preset: view.getUint16(off + 20, true),
        bank: view.getUint16(off + 22, true),
        bagNdx: view.getUint16(off + 24, true)
      });
    }

    const presets = [];
    const bufferCache = new Map();

    for (let p = 0; p < Math.max(0, phdrEntries.length - 1); p++) {
      const cur = phdrEntries[p];
      const next = phdrEntries[p + 1];
      const zones = [];

      for (let b = cur.bagNdx; b < next.bagNdx && b < presetBags.length; b++) {
        const bStart = presetBags[b].genNdx;
        const bEnd = presetBags[b + 1] ? presetBags[b + 1].genNdx : presetGens.length;
        let instId = null;
        let pLoKey = 0;
        let pHiKey = 127;
        let pLoVel = 0;
        let pHiVel = 127;
        let pTuneSemis = 0;
        let pAttenDb = 0;

        for (let g = bStart; g < bEnd && g < presetGens.length; g++) {
          const gen = presetGens[g];
          if (gen.oper === 41) instId = gen.amountUint;
          else if (gen.oper === 43) {
            pLoKey = gen.amountUint & 0xff;
            pHiKey = (gen.amountUint >> 8) & 0xff;
          } else if (gen.oper === 44) {
            pLoVel = gen.amountUint & 0xff;
            pHiVel = (gen.amountUint >> 8) & 0xff;
          } else if (gen.oper === 51) pTuneSemis += gen.amountInt;
          else if (gen.oper === 52) pTuneSemis += gen.amountInt / 100;
          else if (gen.oper === 48) pAttenDb += gen.amountInt / 10;
        }

        if (instId !== null && instruments[instId]) {
          const iCur = instruments[instId];
          const iNext = instruments[instId + 1] || { bagNdx: instBags.length };
          for (let ib = iCur.bagNdx; ib < iNext.bagNdx && ib < instBags.length; ib++) {
            const igStart = instBags[ib].genNdx;
            const igEnd = instBags[ib + 1] ? instBags[ib + 1].genNdx : instGens.length;
            let loKey = pLoKey;
            let hiKey = pHiKey;
            let loVel = pLoVel;
            let hiVel = pHiVel;
            let sampleId = null;
            let rootKeyOverride = null;
            let tuneSemis = pTuneSemis;
            let sampleModes = null;
            let attenDb = pAttenDb;

            for (let ig = igStart; ig < igEnd && ig < instGens.length; ig++) {
              const gen = instGens[ig];
              if (gen.oper === 43) {
                loKey = Math.max(pLoKey, gen.amountUint & 0xff);
                hiKey = Math.min(pHiKey, (gen.amountUint >> 8) & 0xff);
              } else if (gen.oper === 44) {
                loVel = Math.max(pLoVel, gen.amountUint & 0xff);
                hiVel = Math.min(pHiVel, (gen.amountUint >> 8) & 0xff);
              } else if (gen.oper === 53) sampleId = gen.amountUint;
              else if (gen.oper === 58 && gen.amountInt >= 0 && gen.amountInt <= 127) {
                rootKeyOverride = gen.amountInt;
              } else if (gen.oper === 51) tuneSemis += gen.amountInt;
              else if (gen.oper === 52) tuneSemis += gen.amountInt / 100;
              else if (gen.oper === 54) sampleModes = gen.amountUint;
              else if (gen.oper === 48) attenDb += gen.amountInt / 10;
            }

            if (sampleId !== null && sampleHeaders[sampleId]) {
              const sh = sampleHeaders[sampleId];
              const sr = sh.sampleRate || this.ctx.sampleRate;
              const sStart = Math.min(rawSamples.length, Math.max(0, sh.start));
              const sEnd = Math.min(rawSamples.length, Math.max(sStart + 1, sh.end));
              const len = Math.max(1, sEnd - sStart);

              let audioBuf = bufferCache.get(sampleId);
              if (!audioBuf) {
                audioBuf = this.ctx.createBuffer(1, len, sr);
                audioBuf.getChannelData(0).set(rawSamples.subarray(sStart, sEnd));
                bufferCache.set(sampleId, audioBuf);
              }

              const loopStart = Math.max(0, Math.min(len - 1, sh.startLoop - sStart));
              const loopEnd = Math.max(loopStart + 1, Math.min(len, sh.endLoop - sStart));
              const hasLoop =
                (sampleModes === 1 || sampleModes === 3) &&
                sh.endLoop > sh.startLoop + 8 &&
                loopEnd > loopStart + 8;

              const baseRoot =
                rootKeyOverride !== null
                  ? rootKeyOverride
                  : sh.originalPitch >= 0 && sh.originalPitch <= 127
                    ? sh.originalPitch
                    : 60;

              zones.push({
                loKey: Math.min(loKey, hiKey),
                hiKey: Math.max(loKey, hiKey),
                loVel: Math.min(loVel, hiVel),
                hiVel: Math.max(loVel, hiVel),
                buffer: audioBuf,
                rootKey: baseRoot,
                tuneSemis: tuneSemis + (sh.pitchCorrection || 0) / 100,
                attenuationDb: this.clamp(attenDb, 0, 48, 0),
                hasLoop,
                loopStartSec: loopStart / sr,
                loopEndSec: loopEnd / sr
              });
            }
          }
        }
      }

      presets.push({
        index: p,
        name: cur.name || `Preset ${p + 1}`,
        bank: cur.bank,
        program: cur.preset,
        zones
      });
    }

    if (presets.length === 0) {
      throw new Error("El archivo .SF2 no contiene presets reproducibles.");
    }

    return presets;
  }

  async loadSf2File(file, targetChannel = null) {
    this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const cleanName = file.name.replace(/\.sf2$/i, "") || "SoundFont";
    const bankId = this.getSf2BankId(cleanName);
    const presets = this.parseSf2ArrayBuffer(arrayBuffer);
    const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
    const newBank = { id: bankId, name: cleanName, sizeMB, presets };

    await this.persistSf2ArrayBuffer(cleanName, arrayBuffer.slice(0));
    await this.persistMediaFile(file, "sf2");

    this.sf2Banks = [newBank, ...this.sf2Banks.filter((b) => b.id !== bankId && b.name !== cleanName)];
    this.activeSf2BankId = bankId;
    this.sf2Presets = presets;
    this.sf2Enabled = true;
    this.sf2Assignments.r1 = 0;

    if (targetChannel !== null && targetChannel !== undefined) {
      const firstPreset = presets[0];
      this.assignChannelSample(targetChannel, {
        type: "sf2",
        bankId,
        presetIndex: 0,
        label: `[SF2] ${cleanName} - ${firstPreset?.name || "Preset 1"}`
      });
    }

    this.rebuildSampleLibrary();
    await this.persistEngineState();
    return newBank;
  }

  activateSf2Bank(bankId, enable = true) {
    const found = this.sf2Banks.find((b) => b.id === bankId);
    if (!found) return false;
    this.activeSf2BankId = found.id;
    this.sf2Presets = found.presets || [];
    this.sf2Enabled = Boolean(enable) && this.sf2Presets.length > 0;
    if (this.sf2Enabled && this.sf2Assignments.r1 < 0 && this.sf2Presets.length > 0) {
      this.sf2Assignments.r1 = 0;
    }
    this.rebuildSampleLibrary();
    this.persistEngineState();
    return true;
  }

  rebuildSampleLibrary() {
    const list = [];
    for (const bank of this.sf2Banks || []) {
      (bank.presets || []).forEach((preset, pIdx) => {
        list.push({
          uid: `sf2:${bank.id}:${pIdx}`,
          kind: "sf2_preset",
          name: `${bank.name} - ${preset.name}`,
          bankId: bank.id,
          presetIndex: pIdx
        });
      });
    }
    for (const wav of this.channelWavSamples || []) {
      list.push({
        uid: `chwav:${wav.id}`,
        kind: "channel_wav",
        name: `[WAV] ${wav.name}`,
        wavId: wav.id
      });
    }
    this.padBuffers.forEach((buf, idx) => {
      if (buf) {
        list.push({
          uid: `pad:${idx}`,
          kind: "wav_pad",
          name: this.padNames[idx] || `PAD WAV ${idx + 1}`,
          padIndex: idx
        });
      }
    });
    this.sampleLibrary = list;
    return this.sampleLibrary;
  }

  playSf2Zone(zone, midiNote, durationSec = 0.45, velocity = 0.85, busType = "lead", voiceKey = null, layerScale = 1) {
    if (!zone || !zone.buffer) return false;
    this.ensureContext();
    if (!this.ctx) return false;

    const now = this.ctx.currentTime;
    const semitoneDiff = Number(midiNote) - Number(zone.rootKey ?? 60) + Number(zone.tuneSemis ?? 0);
    const rate = this.clamp(Math.pow(2, semitoneDiff / 12), 0.2, 4.5, 1.0);

    const src = this.ctx.createBufferSource();
    src.buffer = zone.buffer;
    src.playbackRate.setValueAtTime(rate, now);

    if (zone.hasLoop && zone.loopEndSec > zone.loopStartSec + 0.01) {
      src.loop = true;
      src.loopStart = zone.loopStartSec;
      src.loopEnd = zone.loopEndSec;
    }

    const gain = this.ctx.createGain();
    const vel = this.clamp(velocity, 0.05, 1.0, 0.85);
    const dur = Math.max(0.18, Number(durationSec) || 0.45);
    const attenScale = Math.pow(10, -Number(zone.attenuationDb ?? 0) / 20);
    const peak = vel * 0.75 * layerScale * attenScale;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.01);
    gain.gain.setTargetAtTime(0.0001, now + dur, 0.16);

    const bus =
      busType === "drums"
        ? this.drumGain
        : busType === "accompaniment"
          ? this.accompanimentGain
          : this.leadGain;

    src.connect(gain);
    gain.connect(bus);

    const stopTime = now + dur + 0.75;
    src.start(now);
    src.stop(stopTime);

    if (voiceKey) {
      this.registerVoice(voiceKey, [src], gain, 0.18, stopTime);
    }
    return true;
  }

  playSf2Preset(presetIndex, midiNote, durationSec = 0.45, velocity = 0.85, busType = "lead", voiceKey = null) {
    const preset = this.sf2Presets?.[Number(presetIndex)];
    if (!preset || !Array.isArray(preset.zones) || preset.zones.length === 0) return false;

    const note = this.clamp(midiNote, 0, 127, 60);
    const midiVel =
      velocity <= 1 ? Math.round(this.clamp(velocity, 0.01, 1, 0.85) * 127) : this.clamp(velocity, 1, 127, 100);

    const matching = preset.zones.filter(
      (z) => note >= z.loKey && note <= z.hiKey && midiVel >= (z.loVel ?? 0) && midiVel <= (z.hiVel ?? 127)
    );
    const fallbackByKey = preset.zones.filter((z) => note >= z.loKey && note <= z.hiKey);
    const chosenZones = matching.length > 0 ? matching : fallbackByKey.length > 0 ? fallbackByKey : [preset.zones[0]];
    const layerScale = chosenZones.length > 1 ? 1 / Math.sqrt(chosenZones.length) : 1;

    let played = false;
    chosenZones.forEach((z, idx) => {
      if (this.playSf2Zone(z, note, durationSec, velocity, busType, voiceKey ? `${voiceKey}:z${idx}` : null, layerScale)) {
        played = true;
      }
    });
    return played;
  }

  playSampleLibraryItem(uid, midiNote = 60, durationSec = 0.45, velocity = 0.85) {
    if (!uid) return false;
    if (uid.startsWith("sf2:")) {
      const [, bankId, pIdxStr] = uid.split(":");
      const pIdx = Number(pIdxStr);
      const bank = this.sf2Banks.find((b) => b.id === bankId);
      if (bank) {
        if (this.activeSf2BankId !== bank.id) {
          this.activateSf2Bank(bank.id, true);
        }
        return this.playSf2Preset(pIdx, midiNote, durationSec, velocity, "lead");
      }
    }

    const triggerBuffer = (buffer, rate = 1.0) => {
      if (!buffer) return false;
      this.ensureContext();
      if (!this.ctx) return false;

      const now = this.ctx.currentTime;
      const dur = Math.max(0.15, Number(durationSec) || 0.45);
      const vel = this.clamp(velocity, 0.05, 1.0, 0.85);

      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.setValueAtTime(this.clamp(rate, 0.2, 4.5, 1.0), now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vel * 0.8, now + 0.008);
      gain.gain.setTargetAtTime(0.0004, now + dur, 0.14);

      src.connect(gain);
      gain.connect(this.leadGain);

      src.start(now);
      src.stop(now + dur + 0.7);
      return true;
    };

    if (uid.startsWith("chwav:")) {
      const wavId = uid.split(":")[1];
      const wavEntry = (this.channelWavSamples || []).find((w) => w.id === wavId);
      if (wavEntry?.buffer) {
        return triggerBuffer(wavEntry.buffer, Math.pow(2, (Number(midiNote) - (wavEntry.rootKey ?? 60)) / 12));
      }
    }
    if (uid.startsWith("pad:")) {
      const buf = this.padBuffers?.[Number(uid.split(":")[1])];
      if (buf) return triggerBuffer(buf, 1.0);
    }
    return false;
  }

  playNote(midiNote, durationSec = 0.45, velocity = 0.85, program = 0, part = "r1", voiceId = null) {
    const ch = this._partToChannel(part);
    const resolvedNote = this.resolveMidiNote(ch, midiNote);
    const key = voiceId || `part:${part}:${resolvedNote}`;
    const assignedSf2Idx = this.sf2Assignments?.[part];
    const busType = part === "left" || ch >= 13 ? "accompaniment" : "lead";

    if (this.sf2Enabled && typeof assignedSf2Idx === "number" && assignedSf2Idx >= 0) {
      if (this.playSf2Preset(assignedSf2Idx, resolvedNote, durationSec, velocity, busType, key)) {
        return;
      }
    }

    const progToUse =
      program !== undefined && program !== null
        ? program
        : this.getChannelProgram(ch, this.selectedPrograms?.[part] ?? 0);

    this.playSynthInstrument(
      progToUse,
      resolvedNote,
      durationSec,
      Math.round(this.clamp(velocity, 0.05, 1, 0.85) * 120),
      busType,
      ch,
      key
    );
  }

  async loadAudioFile(file, targetType = "pad", slotIndex = 0) {
    this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    const cleanName = file.name.replace(/\.[^/.]+$/, "") || "Audio";
    const mimeType = file.type || "audio/mpeg";

    if (targetType === "pad") {
      this.padBuffers[slotIndex] = audioBuffer;
      this.padNames[slotIndex] = cleanName;
      this.padFileMeta[slotIndex] = { name: cleanName, mimeType };
      await this.persistPadAudioSlot(slotIndex, cleanName, arrayBuffer.slice(0), mimeType);
      await this.persistMediaFile(file, "pad");
      await this.persistEngineState();
      this.rebuildSampleLibrary();
    } else if (targetType === "song") {
      this.songBuffer = { name: cleanName, buffer: audioBuffer };
      this.songMeta = { name: cleanName, mimeType, duration: audioBuffer.duration };
      await this.persistSongAudio(cleanName, arrayBuffer.slice(0), mimeType);
      await this.persistMediaFile(file, "song");
    } else {
      await this.persistMediaFile(file, targetType || "generic");
    }
    return { name: cleanName, duration: audioBuffer.duration };
  }

  playSong(loop = false) {
    if (!this.songBuffer?.buffer) return false;
    this.ensureContext();
    if (!this.ctx) return false;

    this.stopSong();
    const src = this.ctx.createBufferSource();
    src.buffer = this.songBuffer.buffer;
    src.loop = Boolean(loop);
    src.connect(this.accompanimentGain);
    src.onended = () => {
      if (this.songSource === src) {
        this.songSource = null;
        this.songPlaying = false;
      }
    };
    src.start();
    this.songSource = src;
    this.songPlaying = true;
    return true;
  }

  stopSong() {
    if (this.songSource) {
      try {
        this.songSource.onended = null;
        this.songSource.stop();
        this.songSource.disconnect();
      } catch (_) {}
      this.songSource = null;
    }
    this.songPlaying = false;
  }

  getLatencyMetrics() {
    const sr = this.ctx?.sampleRate || 44100;
    const outputMs = ((this.bufferSize / sr) * 1000).toFixed(1);
    return {
      sampleRate: sr,
      outputMs,
      totalWiredMs: (Number(outputMs) + 6).toFixed(0),
      estimatedBluetoothMs: "120"
    };
  }

  setBufferSize(size) {
    this.bufferSize = Number(size) || 256;
  }

  getDrumWavParams(note) {
    const n = Number(note);
    if (!this.drumWavParams[n]) {
      this.drumWavParams[n] = {
        volume: 1.0,
        pitchSemis: 0,
        trimStart: 0.0,
        trimEnd: 1.0,
        delayMix: 0.0,
        reverbMix: 0.12,
        toneFreq: 18000,
        autoTrimSilence: true
      };
    }
    return this.drumWavParams[n];
  }

  setDrumWavParams(note, patch = {}) {
    const n = Number(note);
    const prev = this.getDrumWavParams(n);
    const trimStart =
      patch.trimStart !== undefined ? this.clamp(patch.trimStart, 0, 0.95, prev.trimStart) : prev.trimStart;
    const trimEnd =
      patch.trimEnd !== undefined ? this.clamp(patch.trimEnd, trimStart + 0.02, 1.0, prev.trimEnd) : prev.trimEnd;

    this.drumWavParams[n] = {
      ...prev,
      volume: patch.volume !== undefined ? this.clamp(patch.volume, 0, 1.6, prev.volume) : prev.volume,
      pitchSemis: patch.pitchSemis !== undefined ? this.clamp(patch.pitchSemis, -24, 24, prev.pitchSemis) : prev.pitchSemis,
      trimStart,
      trimEnd,
      delayMix: patch.delayMix !== undefined ? this.clamp(patch.delayMix, 0, 1, prev.delayMix) : prev.delayMix,
      reverbMix: patch.reverbMix !== undefined ? this.clamp(patch.reverbMix, 0, 1, prev.reverbMix) : prev.reverbMix,
      toneFreq: patch.toneFreq !== undefined ? this.clamp(patch.toneFreq, 250, 20000, prev.toneFreq) : prev.toneFreq,
      autoTrimSilence:
        patch.autoTrimSilence !== undefined ? Boolean(patch.autoTrimSilence) : prev.autoTrimSilence
    };
    return this.drumWavParams[n];
  }

  trimDrumWavSilence(note, threshold = 0.012) {
    const n = Number(note);
    const buffer = this.drumWavMap?.[n];
    if (!buffer || buffer.length === 0) return null;

    const chData = buffer.getChannelData(0);
    let firstIdx = 0;
    for (let i = 0; i < chData.length; i++) {
      if (Math.abs(chData[i]) > threshold) {
        firstIdx = Math.max(0, i - Math.floor(buffer.sampleRate * 0.003));
        break;
      }
    }

    let lastIdx = chData.length - 1;
    for (let i = chData.length - 1; i > firstIdx; i--) {
      if (Math.abs(chData[i]) > threshold) {
        lastIdx = Math.min(chData.length - 1, i + Math.floor(buffer.sampleRate * 0.012));
        break;
      }
    }

    const trimStart = Number(this.clamp(firstIdx / chData.length, 0, 0.85, 0).toFixed(3));
    const trimEnd = Number(this.clamp(lastIdx / chData.length, trimStart + 0.05, 1.0, 1).toFixed(3));
    return this.setDrumWavParams(n, { trimStart, trimEnd, autoTrimSilence: true });
  }

  computeTrimmedWindow(buffer, cfg) {
    const dur = buffer.duration || 0.2;
    let startRatio = cfg.trimStart ?? 0;
    const endRatio = cfg.trimEnd ?? 1;

    if (cfg.autoTrimSilence && buffer.length > 0 && startRatio === 0) {
      const chData = buffer.getChannelData(0);
      for (let i = 0; i < chData.length; i++) {
        if (Math.abs(chData[i]) > 0.012) {
          const firstIdx = Math.max(0, i - Math.floor(buffer.sampleRate * 0.003));
          const autoStartRatio = firstIdx / chData.length;
          if (autoStartRatio > 0.005 && autoStartRatio < 0.4) startRatio = autoStartRatio;
          break;
        }
      }
    }

    const startSec = this.clamp(startRatio * dur, 0, dur * 0.95, 0);
    const endSec = this.clamp(endRatio * dur, startSec + 0.02, dur, dur);
    return { startSec, durationSec: Math.max(0.02, endSec - startSec) };
  }

  async loadDrumWavFile(midiNote, file) {
    this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const cleanName = file.name.replace(/\.(wav|mp3|ogg|m4a)$/i, "");
    const note = Number(midiNote);
    const mimeType = file.type || "audio/wav";
    await this.persistDrumWavBuffer(note, cleanName, arrayBuffer.slice(0), mimeType);
    await this.persistMediaFile(file, "drum");

    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    this.drumWavMap[note] = audioBuffer;
    this.drumWavNames[note] = cleanName;
    if (!this.drumWavParams[note]) this.getDrumWavParams(note);
    return {
      note,
      name: this.drumWavNames[note],
      duration: audioBuffer.duration,
      params: this.getDrumWavParams(note)
    };
  }

  clearDrumWav(midiNote) {
    const note = Number(midiNote);
    delete this.drumWavMap[note];
    delete this.drumWavNames[note];
    this.deleteStoreRecord("drum_wavs", note);
  }

  trackDrumSource(src) {
    while (this.activeDrumSources.size >= this.maxDrumVoices) {
      const oldest = this.activeDrumSources.values().next().value;
      if (!oldest) break;
      this.activeDrumSources.delete(oldest);
      try {
        oldest.stop();
      } catch (_) {}
    }
    this.activeDrumSources.add(src);
    src.onended = () => this.activeDrumSources.delete(src);
  }

  playAssignedDrumWav(midiNote, velocity = 100, channel = 10) {
    const note = Number(midiNote);
    const buffer = this.drumWavMap[note];
    if (!buffer) return false;

    this.ensureContext();
    if (!this.ctx) return false;

    const now = this.ctx.currentTime;
    const cfg = this.getDrumWavParams(note);
    const { startSec, durationSec } = this.computeTrimmedWindow(buffer, cfg);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(this.clamp(Math.pow(2, (cfg.pitchSemis || 0) / 12), 0.25, 4.0, 1.0), now);

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cfg.toneFreq || 18000, now);

    const gain = this.ctx.createGain();
    const velGain = (this.clamp(velocity, 1, 127, 100) / 127) * (cfg.volume ?? 1.0);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(velGain, now + 0.003);
    gain.gain.setTargetAtTime(0.0001, now + Math.max(0.015, durationSec - 0.015), 0.012);

    const targetBus = Number(channel) === 9 || Number(channel) === 10 ? this.drumGain : this.leadGain;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(targetBus);

    if ((cfg.reverbMix || 0) > 0.005 && this.reverbSendGain) {
      const revGain = this.ctx.createGain();
      revGain.gain.setValueAtTime(cfg.reverbMix, now);
      gain.connect(revGain);
      revGain.connect(this.reverbSendGain);
    }

    if ((cfg.delayMix || 0) > 0.005 && this.delaySendGain) {
      const delGain = this.ctx.createGain();
      delGain.gain.setValueAtTime(cfg.delayMix, now);
      gain.connect(delGain);
      delGain.connect(this.delaySendGain);
    }

    this.trackDrumSource(src);
    src.start(now, startSec, durationSec);
    src.stop(now + durationSec + 0.03);
    return true;
  }

  play61KeyDrum(keyNote, velocity = 100, channel = 10) {
    const rawKey = Number(keyNote);
    let table = [];
    if (typeof window !== "undefined" && typeof window.get61KeyDrumTable === "function") {
      table = window.get61KeyDrumTable(36, this.activeDrumKitBank);
    }

    let entry = table.find((item) => item.keyNote === rawKey);
    if (!entry && table.length === 61) {
      const wrappedIndex = (((rawKey - 36) % 61) + 61) % 61;
      entry = table[wrappedIndex];
    }

    const targetMidi = entry ? entry.midiNote : rawKey;
    if (this.drumWavMap[targetMidi]) return this.playAssignedDrumWav(targetMidi, velocity, channel);
    if (this.drumWavMap[rawKey]) return this.playAssignedDrumWav(rawKey, velocity, channel);

    return this.playDrum(targetMidi, velocity, channel);
  }

  playDrum(midiNote, velocity = 100, channel = 10) {
    if (this.playAssignedDrumWav(midiNote, velocity, channel)) return;

    this.ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const vel = this.clamp(velocity / 110, 0.08, 1, 0.8);
    const mode = this.activeDrumKitMode || "standard";
    const isSynthKit = mode === "electronic" || mode === "analog" || mode === "dance";
    const isSoftKit = mode === "brush" || mode === "jazz";

    const out = this.ctx.createGain();
    out.gain.setValueAtTime(vel * (isSoftKit ? 0.82 : 1.0), now);
    out.connect(this.drumGain);

    const n = Number(midiNote);

    if (n === 35 || n === 36) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isSynthKit ? "triangle" : "sine";
      const startPitch = n === 35 ? (isSynthKit ? 145 : 132) : isSynthKit ? 165 : 148;
      osc.frequency.setValueAtTime(startPitch, now);
      osc.frequency.exponentialRampToValueAtTime(isSynthKit ? 42 : 46, now + (isSynthKit ? 0.24 : 0.16));
      gain.gain.setValueAtTime(1.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isSynthKit ? 0.28 : 0.2));
      osc.connect(gain);
      gain.connect(out);
      this.trackDrumSource(osc);
      osc.start(now);
      osc.stop(now + 0.3);
      return;
    }

    if (n === 38 || n === 40) {
      this.playNoiseBurst(now, isSoftKit ? 0.22 : 0.15, isSynthKit ? 1400 : 1900, 0.85, out);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isSynthKit ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(n === 40 ? 225 : 190, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.09);
      gain.gain.setValueAtTime(0.55, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(out);
      this.trackDrumSource(osc);
      osc.start(now);
      osc.stop(now + 0.11);
      return;
    }

    if (n === 37 || n === 75) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(n === 75 ? 1680 : 1250, now);
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain);
      gain.connect(out);
      this.trackDrumSource(osc);
      osc.start(now);
      osc.stop(now + 0.05);
      return;
    }

    if ([41, 43, 45, 47, 48, 50].includes(n)) {
      const pitchMap = { 41: 82, 43: 102, 45: 118, 47: 142, 48: 168, 50: 198 };
      const baseFreq = (pitchMap[n] || 130) * (isSynthKit ? 1.15 : 1.0);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isSynthKit ? "sawtooth" : "sine";
      osc.frequency.setValueAtTime(baseFreq * 1.35, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.18);
      gain.gain.setValueAtTime(0.75, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain);
      gain.connect(out);
      this.trackDrumSource(osc);
      osc.start(now);
      osc.stop(now + 0.21);
      return;
    }

    if ([60, 61, 62, 63, 64, 65, 66].includes(n)) {
      const latinPitch = { 60: 390, 61: 310, 62: 340, 63: 265, 64: 225, 65: 295, 66: 235 };
      const freq = (latinPitch[n] || 280) * (mode === "latin" ? 1.06 : 1.0);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq * 1.18, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.12);
      gain.gain.setValueAtTime(0.65, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain);
      gain.connect(out);
      this.trackDrumSource(osc);
      osc.start(now);
      osc.stop(now + 0.14);
      return;
    }

    if (n === 56) {
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc1.type = "square";
      osc2.type = "square";
      osc1.frequency.setValueAtTime(540, now);
      osc2.frequency.setValueAtTime(810, now);
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(out);
      this.trackDrumSource(osc1);
      this.trackDrumSource(osc2);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.13);
      osc2.stop(now + 0.13);
      return;
    }

    if (n === 73 || n === 74) {
      this.playNoiseBurst(now, n === 74 ? 0.18 : 0.09, 3400, 0.45, out);
      return;
    }

    const isOpen = [46, 49, 51, 52, 53, 55, 57, 59].includes(n);
    this.playNoiseBurst(
      now,
      isOpen ? (isSoftKit ? 0.42 : 0.34) : 0.055,
      isOpen ? 6800 : isSoftKit ? 7600 : 9200,
      isOpen ? 0.36 : 0.3,
      out
    );
  }

  playNoiseBurst(startTime, duration, filterFreq, amp, destination, filterType = "highpass", q = 1.0) {
    if (!this.ctx) return null;
    const safeDur = Math.max(0.02, Number(duration) || 0.08);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.getWhiteNoiseBuffer(0.6);

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(amp, startTime + Math.min(0.02, safeDur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + safeDur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    this.trackDrumSource(noise);
    noise.start(startTime, 0, safeDur);
    noise.stop(startTime + safeDur + 0.02);
    return noise;
  }

  playSoundFx(program, freq, now, vel, baseDur, bus, voiceKey) {
    const p = Number(program);
    const masterEnv = this.ctx.createGain();
    const peak = vel * 0.42;

    if (p === 122) {
      const dur = Math.max(0.28, baseDur * 1.1);
      const src = this.ctx.createBufferSource();
      src.buffer = this.getWhiteNoiseBuffer(Math.max(0.6, dur + 0.2));

      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.setValueAtTime(2.6, now);
      bp.frequency.setValueAtTime(Math.max(500, freq * 2.5), now);
      bp.frequency.exponentialRampToValueAtTime(Math.max(350, freq * 1.2), now + dur);

      masterEnv.gain.setValueAtTime(0.0001, now);
      masterEnv.gain.linearRampToValueAtTime(peak * 0.9, now + 0.06);
      masterEnv.gain.exponentialRampToValueAtTime(0.0004, now + dur);

      src.connect(bp);
      bp.connect(masterEnv);
      masterEnv.connect(bus);
      const stopAt = now + dur + 0.05;
      src.start(now, 0, dur + 0.02);
      src.stop(stopAt);
      this.registerVoice(voiceKey || `fx:122:${now}`, [src], masterEnv, 0.15, stopAt);
      return true;
    }

    if (p === 123) {
      const dur = Math.max(0.75, baseDur * 1.8);
      const src = this.ctx.createBufferSource();
      src.buffer = this.getWhiteNoiseBuffer(Math.max(1.2, dur + 0.3));
      src.loop = true;

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.setValueAtTime(1.4, now);
      lp.frequency.setValueAtTime(280, now);
      lp.frequency.linearRampToValueAtTime(1350, now + dur * 0.45);
      lp.frequency.linearRampToValueAtTime(320, now + dur);

      masterEnv.gain.setValueAtTime(0.0001, now);
      masterEnv.gain.linearRampToValueAtTime(peak, now + dur * 0.45);
      masterEnv.gain.exponentialRampToValueAtTime(0.0004, now + dur);

      src.connect(lp);
      lp.connect(masterEnv);
      masterEnv.connect(bus);
      const stopAt = now + dur + 0.05;
      src.start(now);
      src.stop(stopAt);
      this.registerVoice(voiceKey || `fx:123:${now}`, [src], masterEnv, 0.25, stopAt);
      return true;
    }

    if (p === 124) {
      const dur = Math.max(0.24, baseDur * 0.9);
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      const baseF = Math.max(1400, freq * 4);
      osc.frequency.setValueAtTime(baseF, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.45, now + dur * 0.25);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.1, now + dur * 0.5);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.55, now + dur * 0.78);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.95, now + dur);

      masterEnv.gain.setValueAtTime(0.0001, now);
      masterEnv.gain.linearRampToValueAtTime(peak * 0.65, now + 0.015);
      masterEnv.gain.exponentialRampToValueAtTime(0.0004, now + dur);

      osc.connect(masterEnv);
      masterEnv.connect(bus);
      const stopAt = now + dur + 0.04;
      osc.start(now);
      osc.stop(stopAt);
      this.registerVoice(voiceKey || `fx:124:${now}`, [osc], masterEnv, 0.12, stopAt);
      return true;
    }

    if (p === 125) {
      const dur = Math.max(0.42, baseDur * 1.2);
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();

      osc1.type = "sine";
      osc2.type = "sine";
      osc1.frequency.setValueAtTime(1120, now);
      osc2.frequency.setValueAtTime(1480, now);

      lfo.type = "square";
      lfo.frequency.setValueAtTime(22, now);
      lfoGain.gain.setValueAtTime(peak * 0.45, now);

      masterEnv.gain.setValueAtTime(peak * 0.45, now);
      masterEnv.gain.setTargetAtTime(0.0004, now + dur, 0.08);

      lfo.connect(lfoGain);
      lfoGain.connect(masterEnv.gain);
      osc1.connect(masterEnv);
      osc2.connect(masterEnv);
      masterEnv.connect(bus);

      lfo.start(now);
      osc1.start(now);
      osc2.start(now);
      const stopAt = now + dur + 0.15;
      lfo.stop(stopAt);
      osc1.stop(stopAt);
      osc2.stop(stopAt);
      this.registerVoice(voiceKey || `fx:125:${now}`, [osc1, osc2, lfo], masterEnv, 0.12, stopAt);
      return true;
    }

    if (p === 126) {
      const dur = Math.max(0.65, baseDur * 1.5);
      const rotor = this.ctx.createOscillator();
      const rotorGain = this.ctx.createGain();
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();

      rotor.type = "sawtooth";
      rotor.frequency.setValueAtTime(68, now);
      rotorGain.gain.setValueAtTime(peak * 0.55, now);

      lfo.type = "sine";
      lfo.frequency.setValueAtTime(11.5, now);
      lfoGain.gain.setValueAtTime(peak * 0.45, now);

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(340, now);

      lfo.connect(lfoGain);
      lfoGain.connect(rotorGain.gain);
      rotor.connect(lp);
      lp.connect(rotorGain);
      rotorGain.connect(masterEnv);
      masterEnv.gain.setValueAtTime(peak * 0.85, now);
      masterEnv.gain.setTargetAtTime(0.0004, now + dur, 0.14);
      masterEnv.connect(bus);

      lfo.start(now);
      rotor.start(now);
      const stopAt = now + dur + 0.2;
      lfo.stop(stopAt);
      rotor.stop(stopAt);
      this.registerVoice(voiceKey || `fx:126:${now}`, [rotor, lfo], masterEnv, 0.16, stopAt);
      return true;
    }

    const dur = Math.max(0.35, baseDur * 1.1);
    const osc = this.ctx.createOscillator();
    osc.type = p === 120 ? "sawtooth" : "square";
    osc.frequency.setValueAtTime(Math.max(120, freq * 2), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.45), now + dur);
    masterEnv.gain.setValueAtTime(peak * 0.65, now);
    masterEnv.gain.exponentialRampToValueAtTime(0.0004, now + dur);
    osc.connect(masterEnv);
    masterEnv.connect(bus);
    const stopAt = now + dur + 0.05;
    osc.start(now);
    osc.stop(stopAt);
    this.registerVoice(voiceKey || `fx:${p}:${now}`, [osc], masterEnv, 0.15, stopAt);
    return true;
  }

  resolveGmXgProfile(program, msb = 0, lsb = 0) {
    const p = this._clampInt(program, 0, 127, 0);
    const bankMsb = this._clampInt(msb, 0, 127, 0);
    const bankLsb = this._clampInt(lsb, 0, 127, 0);
    const next = { ...this._getRawGmProfile(p) };

    if (bankLsb > 0) {
      if (bankLsb === 1) {
        next.filterStart = Math.min(14000, (next.filterStart || 3000) * 1.18);
        next.filterEnd = Math.min(8000, (next.filterEnd || 950) * 1.12);
        next.osc2Gain = Math.min(1.0, (next.osc2Gain ?? 0.5) + 0.08);
      } else if (bankLsb === 2) {
        next.filterStart = Math.max(250, (next.filterStart || 3000) * 0.84);
        next.filterEnd = Math.max(120, (next.filterEnd || 950) * 0.85);
        next.attack = Math.min(0.4, (next.attack ?? 0.01) * 1.15);
      } else if (bankLsb === 3 || bankLsb === 8) {
        next.detune2 = (next.detune2 || 0) + (bankLsb === 8 ? 11 : 7);
        next.osc2Gain = Math.min(1.0, (next.osc2Gain ?? 0.5) + 0.1);
      } else if (bankLsb >= 16 && bankLsb < 64) {
        const factor = 0.92 + (bankLsb % 8) * 0.025;
        next.filterStart = Math.min(14000, Math.max(200, (next.filterStart || 3000) * factor));
        next.q = Math.min(8, Math.max(0.6, (next.q || 1.5) * (0.95 + (bankLsb % 4) * 0.06)));
      } else if (bankLsb >= 64) {
        next.attack = Math.max(0.002, (next.attack ?? 0.01) * 0.82);
        next.filterStart = Math.min(14000, (next.filterStart || 3000) * 1.12);
        if ((next.vibratoRate || 0) > 0) {
          next.vibratoRate = Math.min(9.5, (next.vibratoRate || 5) * 1.1);
        }
      }
    }

    if (bankMsb === 64) {
      next.q = Math.min(9, (next.q || 1.5) * 1.25);
      next.filterStart = Math.min(14000, (next.filterStart || 3000) * 1.15);
    } else if (bankMsb > 0 && bankMsb !== 127) {
      next.osc2Gain = Math.min(1.0, (next.osc2Gain ?? 0.5) + 0.05);
    }

    return next;
  }

  getGmSynthProfile(program, msb = 0, lsb = 0) {
    return this.resolveGmXgProfile(program, msb, lsb);
  }

  _getRawGmProfile(program) {
    const p = this._clampInt(program, 0, 127, 0);

    const profiles = {
      0: { wave1: "triangle", wave2: "sine", osc2Gain: 0.45, detune2: 3, semitone2: 0, attack: 0.006, decay: 0.35, sustain: 0.25, release: 0.35, filterStart: 3100, filterEnd: 820, q: 1.1, vibratoRate: 0 },
      1: { wave1: "triangle", wave2: "sine", osc2Gain: 0.55, detune2: 6, semitone2: 0, attack: 0.004, decay: 0.32, sustain: 0.28, release: 0.34, filterStart: 4300, filterEnd: 1150, q: 1.3, vibratoRate: 0 },
      2: { wave1: "triangle", wave2: "triangle", osc2Gain: 0.52, detune2: 4, semitone2: 0, attack: 0.005, decay: 0.34, sustain: 0.42, release: 0.36, filterStart: 3500, filterEnd: 980, q: 1.2, vibratoRate: 0 },
      3: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.48, detune2: 14, semitone2: 0, attack: 0.005, decay: 0.26, sustain: 0.24, release: 0.28, filterStart: 3600, filterEnd: 920, q: 1.6, vibratoRate: 0 },
      4: { wave1: "sine", wave2: "triangle", osc2Gain: 0.6, detune2: 4, semitone2: 12, attack: 0.008, decay: 0.32, sustain: 0.58, release: 0.38, filterStart: 2900, filterEnd: 850, q: 1.1, vibratoRate: 4.2 },
      5: { wave1: "triangle", wave2: "sine", osc2Gain: 0.58, detune2: 7, semitone2: 12, attack: 0.006, decay: 0.3, sustain: 0.52, release: 0.36, filterStart: 3700, filterEnd: 1050, q: 1.3, vibratoRate: 5.0 },
      6: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.5, detune2: 3, semitone2: 12, attack: 0.002, decay: 0.14, sustain: 0.12, release: 0.14, filterStart: 4600, filterEnd: 900, q: 2.2, vibratoRate: 0 },
      7: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.55, detune2: 5, semitone2: 0, attack: 0.003, decay: 0.16, sustain: 0.22, release: 0.15, filterStart: 4200, filterEnd: 700, q: 3.8, vibratoRate: 0 },

      8: { wave1: "sine", wave2: "triangle", osc2Gain: 0.35, detune2: 4, semitone2: 24, attack: 0.002, decay: 0.2, sustain: 0.12, release: 0.34, filterStart: 4800, filterEnd: 1300, q: 1.2, vibratoRate: 0 },
      9: { wave1: "sine", wave2: "sine", osc2Gain: 0.32, detune2: 2, semitone2: 24, attack: 0.002, decay: 0.18, sustain: 0.1, release: 0.36, filterStart: 5400, filterEnd: 1600, q: 1.1, vibratoRate: 0 },
      10: { wave1: "triangle", wave2: "sine", osc2Gain: 0.38, detune2: 5, semitone2: 24, attack: 0.002, decay: 0.16, sustain: 0.1, release: 0.28, filterStart: 5000, filterEnd: 1400, q: 1.3, vibratoRate: 0 },
      11: { wave1: "sine", wave2: "triangle", osc2Gain: 0.52, detune2: 6, semitone2: 12, attack: 0.005, decay: 0.26, sustain: 0.28, release: 0.36, filterStart: 3800, filterEnd: 950, q: 1.4, vibratoRate: 5.6 },
      12: { wave1: "triangle", wave2: "sine", osc2Gain: 0.48, detune2: 4, semitone2: 12, attack: 0.003, decay: 0.14, sustain: 0.08, release: 0.15, filterStart: 3400, filterEnd: 780, q: 1.5, vibratoRate: 0 },
      13: { wave1: "triangle", wave2: "sine", osc2Gain: 0.42, detune2: 5, semitone2: 12, attack: 0.002, decay: 0.12, sustain: 0.06, release: 0.12, filterStart: 4500, filterEnd: 1100, q: 1.7, vibratoRate: 0 },
      14: { wave1: "sine", wave2: "triangle", osc2Gain: 0.45, detune2: 3, semitone2: 19, attack: 0.004, decay: 0.3, sustain: 0.2, release: 0.46, filterStart: 4200, filterEnd: 1000, q: 1.4, vibratoRate: 0 },
      15: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.46, detune2: 8, semitone2: 12, attack: 0.004, decay: 0.22, sustain: 0.18, release: 0.25, filterStart: 3900, filterEnd: 920, q: 1.8, vibratoRate: 0 },

      16: { wave1: "sine", wave2: "sine", osc2Gain: 0.65, detune2: 2, semitone2: 12, attack: 0.012, decay: 0.06, sustain: 0.86, release: 0.12, filterStart: 3200, filterEnd: 2400, q: 1.0, vibratoRate: 0 },
      17: { wave1: "sine", wave2: "triangle", osc2Gain: 0.62, detune2: 3, semitone2: 19, attack: 0.004, decay: 0.08, sustain: 0.8, release: 0.12, filterStart: 3600, filterEnd: 2200, q: 1.3, vibratoRate: 4.5 },
      18: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.65, detune2: 7, semitone2: 12, attack: 0.008, decay: 0.06, sustain: 0.88, release: 0.14, filterStart: 3900, filterEnd: 2100, q: 2.2, vibratoRate: 5.0 },
      19: { wave1: "sine", wave2: "triangle", osc2Gain: 0.75, detune2: 4, semitone2: 12, attack: 0.045, decay: 0.12, sustain: 0.9, release: 0.38, filterStart: 2800, filterEnd: 1700, q: 1.2, vibratoRate: 3.5 },
      20: { wave1: "triangle", wave2: "square", osc2Gain: 0.55, detune2: 5, semitone2: 12, attack: 0.02, decay: 0.08, sustain: 0.82, release: 0.16, filterStart: 2900, filterEnd: 1600, q: 1.5, vibratoRate: 4.0 },
      21: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.58, detune2: 8, semitone2: 0, attack: 0.025, decay: 0.07, sustain: 0.85, release: 0.18, filterStart: 2700, filterEnd: 1450, q: 1.8, vibratoRate: 5.2 },
      22: { wave1: "square", wave2: "triangle", osc2Gain: 0.52, detune2: 6, semitone2: 0, attack: 0.015, decay: 0.06, sustain: 0.84, release: 0.15, filterStart: 3300, filterEnd: 1650, q: 2.6, vibratoRate: 5.8 },
      23: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.6, detune2: 10, semitone2: 0, attack: 0.03, decay: 0.08, sustain: 0.86, release: 0.2, filterStart: 2600, filterEnd: 1300, q: 2.0, vibratoRate: 5.5 },

      24: { wave1: "triangle", wave2: "sine", osc2Gain: 0.5, detune2: 4, semitone2: 0, attack: 0.006, decay: 0.25, sustain: 0.28, release: 0.26, filterStart: 2600, filterEnd: 780, q: 1.2, vibratoRate: 0 },
      25: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.54, detune2: 7, semitone2: 0, attack: 0.005, decay: 0.24, sustain: 0.32, release: 0.26, filterStart: 3500, filterEnd: 960, q: 1.5, vibratoRate: 0 },
      26: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.48, detune2: 5, semitone2: 0, attack: 0.012, decay: 0.26, sustain: 0.46, release: 0.3, filterStart: 2400, filterEnd: 850, q: 1.4, vibratoRate: 4.2 },
      27: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.38, detune2: 4, semitone2: 0, attack: 0.006, decay: 0.22, sustain: 0.45, release: 0.24, filterStart: 3100, filterEnd: 980, q: 1.3, vibratoRate: 2.5 },
      28: { wave1: "triangle", wave2: "square", osc2Gain: 0.45, detune2: 6, semitone2: 0, attack: 0.002, decay: 0.07, sustain: 0.08, release: 0.08, filterStart: 1200, filterEnd: 420, q: 1.8, vibratoRate: 0 },
      29: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.62, detune2: 11, semitone2: 0, attack: 0.005, decay: 0.22, sustain: 0.68, release: 0.24, filterStart: 3600, filterEnd: 1650, q: 2.8, vibratoRate: 3.5 },
      30: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.72, detune2: 13, semitone2: 0, attack: 0.004, decay: 0.24, sustain: 0.74, release: 0.26, filterStart: 4200, filterEnd: 2100, q: 3.8, vibratoRate: 4.0 },
      31: { wave1: "sine", wave2: "triangle", osc2Gain: 0.55, detune2: 3, semitone2: 12, attack: 0.008, decay: 0.22, sustain: 0.25, release: 0.28, filterStart: 4600, filterEnd: 1400, q: 1.6, vibratoRate: 4.8 },

      32: { wave1: "sine", wave2: "triangle", osc2Gain: 0.42, detune2: -3, semitone2: 0, attack: 0.008, decay: 0.2, sustain: 0.52, release: 0.2, filterStart: 950, filterEnd: 360, q: 1.5, vibratoRate: 0 },
      33: { wave1: "triangle", wave2: "sine", osc2Gain: 0.48, detune2: -4, semitone2: 0, attack: 0.006, decay: 0.18, sustain: 0.58, release: 0.18, filterStart: 1200, filterEnd: 440, q: 1.8, vibratoRate: 0 },
      34: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.55, detune2: -5, semitone2: 0, attack: 0.004, decay: 0.16, sustain: 0.54, release: 0.16, filterStart: 1650, filterEnd: 520, q: 2.2, vibratoRate: 0 },
      35: { wave1: "sine", wave2: "triangle", osc2Gain: 0.5, detune2: -6, semitone2: 0, attack: 0.015, decay: 0.22, sustain: 0.62, release: 0.24, filterStart: 1300, filterEnd: 520, q: 2.5, vibratoRate: 2.2 },
      36: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.75, detune2: 10, semitone2: 0, attack: 0.002, decay: 0.12, sustain: 0.35, release: 0.14, filterStart: 2600, filterEnd: 480, q: 3.4, vibratoRate: 0 },
      37: { wave1: "triangle", wave2: "square", osc2Gain: 0.72, detune2: 12, semitone2: 0, attack: 0.002, decay: 0.11, sustain: 0.32, release: 0.14, filterStart: 2800, filterEnd: 500, q: 3.6, vibratoRate: 0 },
      38: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.6, detune2: -6, semitone2: 0, attack: 0.005, decay: 0.18, sustain: 0.72, release: 0.18, filterStart: 1750, filterEnd: 620, q: 2.4, vibratoRate: 0 },
      39: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.75, detune2: -10, semitone2: 0, attack: 0.004, decay: 0.2, sustain: 0.75, release: 0.2, filterStart: 2100, filterEnd: 680, q: 2.8, vibratoRate: 0 },

      40: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.42, detune2: 5, semitone2: 0, attack: 0.07, decay: 0.22, sustain: 0.72, release: 0.36, filterStart: 2400, filterEnd: 1250, q: 1.5, vibratoRate: 5.0 },
      41: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.46, detune2: 6, semitone2: 0, attack: 0.08, decay: 0.24, sustain: 0.74, release: 0.38, filterStart: 2050, filterEnd: 1050, q: 1.4, vibratoRate: 4.6 },
      42: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.55, detune2: 6, semitone2: 0, attack: 0.1, decay: 0.26, sustain: 0.74, release: 0.42, filterStart: 1800, filterEnd: 900, q: 1.4, vibratoRate: 4.4 },
      43: { wave1: "sawtooth", wave2: "sine", osc2Gain: 0.58, detune2: 5, semitone2: 0, attack: 0.12, decay: 0.28, sustain: 0.7, release: 0.44, filterStart: 1450, filterEnd: 720, q: 1.3, vibratoRate: 3.8 },
      44: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.65, detune2: 14, semitone2: 0, attack: 0.04, decay: 0.16, sustain: 0.78, release: 0.34, filterStart: 2600, filterEnd: 1400, q: 1.7, vibratoRate: 8.5 },
      45: { wave1: "triangle", wave2: "sine", osc2Gain: 0.45, detune2: 2, semitone2: 0, attack: 0.004, decay: 0.15, sustain: 0.1, release: 0.14, filterStart: 2500, filterEnd: 720, q: 1.4, vibratoRate: 0 },
      46: { wave1: "triangle", wave2: "sine", osc2Gain: 0.48, detune2: 3, semitone2: 12, attack: 0.006, decay: 0.26, sustain: 0.18, release: 0.36, filterStart: 3200, filterEnd: 880, q: 1.2, vibratoRate: 0 },
      47: { wave1: "sine", wave2: "triangle", osc2Gain: 0.55, detune2: 2, semitone2: 0, attack: 0.01, decay: 0.3, sustain: 0.2, release: 0.32, filterStart: 1200, filterEnd: 350, q: 1.5, vibratoRate: 0 },
      48: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.6, detune2: 11, semitone2: 0, attack: 0.11, decay: 0.25, sustain: 0.75, release: 0.44, filterStart: 2300, filterEnd: 1350, q: 1.4, vibratoRate: 4.8 },
      49: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.64, detune2: 13, semitone2: 0, attack: 0.13, decay: 0.26, sustain: 0.76, release: 0.46, filterStart: 2150, filterEnd: 1250, q: 1.5, vibratoRate: 5.0 },
      50: { wave1: "sawtooth", wave2: "sawtooth", osc2Gain: 0.62, detune2: 12, semitone2: 12, attack: 0.16, decay: 0.25, sustain: 0.74, release: 0.45, filterStart: 2400, filterEnd: 1300, q: 1.8, vibratoRate: 4.5 },
      51: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.58, detune2: 14, semitone2: 0, attack: 0.18, decay: 0.26, sustain: 0.72, release: 0.48, filterStart: 2200, filterEnd: 1150, q: 2.0, vibratoRate: 4.2 },
      52: { wave1: "sawtooth", wave2: "sine", osc2Gain: 0.62, detune2: 9, semitone2: 12, attack: 0.18, decay: 0.25, sustain: 0.76, release: 0.46, filterStart: 2100, filterEnd: 1200, q: 2.0, vibratoRate: 4.6 },
      53: { wave1: "triangle", wave2: "sine", osc2Gain: 0.6, detune2: 7, semitone2: 12, attack: 0.19, decay: 0.24, sustain: 0.75, release: 0.45, filterStart: 1850, filterEnd: 1050, q: 1.6, vibratoRate: 4.4 },
      54: { wave1: "sawtooth", wave2: "sine", osc2Gain: 0.56, detune2: 10, semitone2: 12, attack: 0.15, decay: 0.24, sustain: 0.74, release: 0.42, filterStart: 2300, filterEnd: 1250, q: 2.1, vibratoRate: 5.0 },
      55: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.75, detune2: 12, semitone2: 12, attack: 0.004, decay: 0.22, sustain: 0.3, release: 0.25, filterStart: 4200, filterEnd: 1400, q: 2.2, vibratoRate: 0 },

      56: { wave1: "sawtooth", wave2: "sawtooth", osc2Gain: 0.55, detune2: 7, semitone2: 0, attack: 0.03, decay: 0.16, sustain: 0.74, release: 0.2, filterStart: 3600, filterEnd: 1550, q: 2.2, vibratoRate: 4.6 },
      57: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.52, detune2: 5, semitone2: 0, attack: 0.04, decay: 0.18, sustain: 0.72, release: 0.22, filterStart: 2900, filterEnd: 1150, q: 2.0, vibratoRate: 4.2 },
      58: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.42, detune2: 4, semitone2: 0, attack: 0.05, decay: 0.2, sustain: 0.7, release: 0.24, filterStart: 1600, filterEnd: 620, q: 1.8, vibratoRate: 3.5 },
      59: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.48, detune2: 6, semitone2: 0, attack: 0.025, decay: 0.15, sustain: 0.66, release: 0.18, filterStart: 1750, filterEnd: 780, q: 3.2, vibratoRate: 4.5 },
      60: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.56, detune2: 8, semitone2: 0, attack: 0.065, decay: 0.2, sustain: 0.76, release: 0.26, filterStart: 2500, filterEnd: 1100, q: 1.6, vibratoRate: 4.4 },
      61: { wave1: "sawtooth", wave2: "sawtooth", osc2Gain: 0.7, detune2: 13, semitone2: 0, attack: 0.04, decay: 0.18, sustain: 0.78, release: 0.22, filterStart: 3500, filterEnd: 1500, q: 2.3, vibratoRate: 4.8 },
      62: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.65, detune2: 12, semitone2: 0, attack: 0.05, decay: 0.16, sustain: 0.75, release: 0.2, filterStart: 3700, filterEnd: 1600, q: 2.6, vibratoRate: 4.6 },
      63: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.68, detune2: 14, semitone2: 12, attack: 0.055, decay: 0.18, sustain: 0.76, release: 0.22, filterStart: 3900, filterEnd: 1750, q: 2.8, vibratoRate: 5.0 },

      64: { wave1: "square", wave2: "sawtooth", osc2Gain: 0.52, detune2: 6, semitone2: 0, attack: 0.035, decay: 0.14, sustain: 0.74, release: 0.2, filterStart: 3200, filterEnd: 1350, q: 2.1, vibratoRate: 5.4 },
      65: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.58, detune2: 7, semitone2: 0, attack: 0.035, decay: 0.15, sustain: 0.76, release: 0.22, filterStart: 3400, filterEnd: 1300, q: 2.4, vibratoRate: 5.2 },
      66: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.6, detune2: 8, semitone2: 0, attack: 0.04, decay: 0.16, sustain: 0.75, release: 0.24, filterStart: 3100, filterEnd: 1150, q: 2.3, vibratoRate: 5.0 },
      67: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.55, detune2: 6, semitone2: 0, attack: 0.05, decay: 0.18, sustain: 0.72, release: 0.25, filterStart: 2100, filterEnd: 850, q: 2.0, vibratoRate: 4.6 },
      68: { wave1: "square", wave2: "triangle", osc2Gain: 0.5, detune2: 5, semitone2: 0, attack: 0.04, decay: 0.15, sustain: 0.72, release: 0.22, filterStart: 2800, filterEnd: 1100, q: 2.2, vibratoRate: 5.2 },
      69: { wave1: "square", wave2: "triangle", osc2Gain: 0.54, detune2: 6, semitone2: 0, attack: 0.045, decay: 0.16, sustain: 0.74, release: 0.24, filterStart: 2450, filterEnd: 980, q: 2.0, vibratoRate: 4.9 },
      70: { wave1: "triangle", wave2: "square", osc2Gain: 0.52, detune2: 5, semitone2: 0, attack: 0.045, decay: 0.16, sustain: 0.7, release: 0.24, filterStart: 2100, filterEnd: 850, q: 1.9, vibratoRate: 4.5 },
      71: { wave1: "square", wave2: "sine", osc2Gain: 0.5, detune2: 4, semitone2: 12, attack: 0.03, decay: 0.14, sustain: 0.76, release: 0.2, filterStart: 3000, filterEnd: 1250, q: 2.5, vibratoRate: 4.8 },
      72: { wave1: "sine", wave2: "triangle", osc2Gain: 0.45, detune2: 3, semitone2: 12, attack: 0.02, decay: 0.12, sustain: 0.74, release: 0.18, filterStart: 3600, filterEnd: 1800, q: 1.2, vibratoRate: 5.0 },
      73: { wave1: "sine", wave2: "triangle", osc2Gain: 0.45, detune2: 3, semitone2: 0, attack: 0.03, decay: 0.14, sustain: 0.75, release: 0.22, filterStart: 2300, filterEnd: 1300, q: 1.3, vibratoRate: 5.2 },
      74: { wave1: "sine", wave2: "triangle", osc2Gain: 0.42, detune2: 2, semitone2: 0, attack: 0.025, decay: 0.12, sustain: 0.72, release: 0.2, filterStart: 2500, filterEnd: 1350, q: 1.2, vibratoRate: 4.5 },
      75: { wave1: "sine", wave2: "triangle", osc2Gain: 0.6, detune2: 5, semitone2: 12, attack: 0.035, decay: 0.15, sustain: 0.76, release: 0.24, filterStart: 2600, filterEnd: 1300, q: 1.4, vibratoRate: 6.2 },
      76: { wave1: "sine", wave2: "sine", osc2Gain: 0.48, detune2: 4, semitone2: 12, attack: 0.02, decay: 0.14, sustain: 0.65, release: 0.22, filterStart: 2400, filterEnd: 1100, q: 1.5, vibratoRate: 3.5 },
      77: { wave1: "triangle", wave2: "sine", osc2Gain: 0.52, detune2: 5, semitone2: 0, attack: 0.04, decay: 0.16, sustain: 0.74, release: 0.26, filterStart: 2200, filterEnd: 1050, q: 1.7, vibratoRate: 5.5 },
      78: { wave1: "sine", wave2: "triangle", osc2Gain: 0.35, detune2: 2, semitone2: 12, attack: 0.015, decay: 0.12, sustain: 0.7, release: 0.18, filterStart: 3400, filterEnd: 1600, q: 1.1, vibratoRate: 5.8 },
      79: { wave1: "sine", wave2: "triangle", osc2Gain: 0.5, detune2: 3, semitone2: 0, attack: 0.03, decay: 0.14, sustain: 0.74, release: 0.22, filterStart: 2100, filterEnd: 1150, q: 1.3, vibratoRate: 5.2 },

      80: { wave1: "square", wave2: "sawtooth", osc2Gain: 0.5, detune2: 6, semitone2: 0, attack: 0.01, decay: 0.2, sustain: 0.76, release: 0.22, filterStart: 3500, filterEnd: 1650, q: 3.2, vibratoRate: 5.4 },
      81: { wave1: "sawtooth", wave2: "sawtooth", osc2Gain: 0.58, detune2: 9, semitone2: 0, attack: 0.012, decay: 0.22, sustain: 0.76, release: 0.24, filterStart: 3700, filterEnd: 1700, q: 3.4, vibratoRate: 5.2 },
      82: { wave1: "triangle", wave2: "sine", osc2Gain: 0.56, detune2: 5, semitone2: 12, attack: 0.02, decay: 0.2, sustain: 0.74, release: 0.25, filterStart: 3200, filterEnd: 1500, q: 2.0, vibratoRate: 5.6 },
      83: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.52, detune2: 7, semitone2: 0, attack: 0.004, decay: 0.16, sustain: 0.72, release: 0.22, filterStart: 3800, filterEnd: 1550, q: 2.8, vibratoRate: 4.8 },
      84: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.65, detune2: 11, semitone2: 0, attack: 0.008, decay: 0.2, sustain: 0.75, release: 0.24, filterStart: 4000, filterEnd: 1850, q: 3.6, vibratoRate: 5.0 },
      85: { wave1: "sawtooth", wave2: "sine", osc2Gain: 0.58, detune2: 8, semitone2: 12, attack: 0.03, decay: 0.22, sustain: 0.76, release: 0.28, filterStart: 2700, filterEnd: 1300, q: 2.4, vibratoRate: 5.4 },
      86: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.6, detune2: 6, semitone2: 7, attack: 0.012, decay: 0.22, sustain: 0.75, release: 0.24, filterStart: 3500, filterEnd: 1650, q: 3.0, vibratoRate: 5.0 },
      87: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.7, detune2: -8, semitone2: -12, attack: 0.008, decay: 0.2, sustain: 0.76, release: 0.22, filterStart: 3200, filterEnd: 1350, q: 3.4, vibratoRate: 4.2 },
      88: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.62, detune2: 12, semitone2: 12, attack: 0.22, decay: 0.24, sustain: 0.76, release: 0.48, filterStart: 2200, filterEnd: 1200, q: 1.5, vibratoRate: 4.6 },
      89: { wave1: "sawtooth", wave2: "sine", osc2Gain: 0.65, detune2: 13, semitone2: 0, attack: 0.26, decay: 0.25, sustain: 0.78, release: 0.52, filterStart: 1850, filterEnd: 980, q: 1.3, vibratoRate: 4.2 },
      90: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.64, detune2: 14, semitone2: 12, attack: 0.16, decay: 0.22, sustain: 0.74, release: 0.44, filterStart: 2500, filterEnd: 1350, q: 2.1, vibratoRate: 5.2 },
      91: { wave1: "sawtooth", wave2: "sine", osc2Gain: 0.66, detune2: 11, semitone2: 12, attack: 0.25, decay: 0.25, sustain: 0.76, release: 0.5, filterStart: 2050, filterEnd: 1100, q: 1.7, vibratoRate: 4.8 },
      92: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.6, detune2: 10, semitone2: 0, attack: 0.28, decay: 0.26, sustain: 0.75, release: 0.52, filterStart: 1750, filterEnd: 920, q: 1.6, vibratoRate: 5.0 },
      93: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.68, detune2: 15, semitone2: 12, attack: 0.2, decay: 0.24, sustain: 0.74, release: 0.46, filterStart: 2800, filterEnd: 1450, q: 3.2, vibratoRate: 5.4 },
      94: { wave1: "sine", wave2: "triangle", osc2Gain: 0.62, detune2: 9, semitone2: 24, attack: 0.26, decay: 0.25, sustain: 0.76, release: 0.54, filterStart: 2600, filterEnd: 1400, q: 1.4, vibratoRate: 4.5 },
      95: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.66, detune2: 14, semitone2: 12, attack: 0.35, decay: 0.28, sustain: 0.72, release: 0.5, filterStart: 900, filterEnd: 3400, q: 2.5, vibratoRate: 4.0 },

      96: { wave1: "sine", wave2: "triangle", osc2Gain: 0.52, detune2: 11, semitone2: 12, attack: 0.08, decay: 0.28, sustain: 0.55, release: 0.45, filterStart: 2600, filterEnd: 1200, q: 2.2, vibratoRate: 6.5 },
      97: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.6, detune2: 13, semitone2: 7, attack: 0.14, decay: 0.26, sustain: 0.68, release: 0.46, filterStart: 2300, filterEnd: 1050, q: 1.8, vibratoRate: 4.2 },
      98: { wave1: "sine", wave2: "triangle", osc2Gain: 0.48, detune2: 7, semitone2: 24, attack: 0.005, decay: 0.24, sustain: 0.25, release: 0.36, filterStart: 4800, filterEnd: 1500, q: 1.9, vibratoRate: 5.5 },
      99: { wave1: "sawtooth", wave2: "sine", osc2Gain: 0.62, detune2: 14, semitone2: 12, attack: 0.22, decay: 0.3, sustain: 0.72, release: 0.52, filterStart: 1900, filterEnd: 950, q: 2.4, vibratoRate: 4.8 },
      100: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.6, detune2: 10, semitone2: 12, attack: 0.02, decay: 0.22, sustain: 0.62, release: 0.34, filterStart: 4400, filterEnd: 1750, q: 2.8, vibratoRate: 5.2 },
      101: { wave1: "square", wave2: "sawtooth", osc2Gain: 0.65, detune2: -14, semitone2: -5, attack: 0.015, decay: 0.24, sustain: 0.58, release: 0.36, filterStart: 2700, filterEnd: 850, q: 3.5, vibratoRate: 7.2 },
      102: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.58, detune2: 12, semitone2: 7, attack: 0.04, decay: 0.26, sustain: 0.52, release: 0.48, filterStart: 3100, filterEnd: 1100, q: 2.5, vibratoRate: 5.0 },
      103: { wave1: "square", wave2: "sawtooth", osc2Gain: 0.66, detune2: 16, semitone2: 19, attack: 0.03, decay: 0.26, sustain: 0.6, release: 0.44, filterStart: 3600, filterEnd: 1200, q: 3.6, vibratoRate: 6.8 },

      104: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.62, detune2: 9, semitone2: 7, attack: 0.008, decay: 0.24, sustain: 0.48, release: 0.3, filterStart: 3400, filterEnd: 980, q: 2.6, vibratoRate: 5.4 },
      105: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.55, detune2: 6, semitone2: 12, attack: 0.003, decay: 0.16, sustain: 0.18, release: 0.18, filterStart: 3800, filterEnd: 950, q: 2.1, vibratoRate: 0 },
      106: { wave1: "triangle", wave2: "sawtooth", osc2Gain: 0.5, detune2: 5, semitone2: 0, attack: 0.004, decay: 0.18, sustain: 0.2, release: 0.2, filterStart: 3200, filterEnd: 820, q: 1.9, vibratoRate: 0 },
      107: { wave1: "triangle", wave2: "sine", osc2Gain: 0.52, detune2: 4, semitone2: 7, attack: 0.004, decay: 0.2, sustain: 0.22, release: 0.22, filterStart: 3300, filterEnd: 880, q: 1.7, vibratoRate: 0 },
      108: { wave1: "sine", wave2: "triangle", osc2Gain: 0.54, detune2: 6, semitone2: 12, attack: 0.003, decay: 0.16, sustain: 0.14, release: 0.18, filterStart: 3700, filterEnd: 920, q: 1.5, vibratoRate: 0 },
      109: { wave1: "sawtooth", wave2: "square", osc2Gain: 0.7, detune2: 8, semitone2: 12, attack: 0.04, decay: 0.1, sustain: 0.86, release: 0.22, filterStart: 2600, filterEnd: 1350, q: 2.4, vibratoRate: 4.5 },
      110: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.5, detune2: 7, semitone2: 0, attack: 0.045, decay: 0.2, sustain: 0.72, release: 0.3, filterStart: 2700, filterEnd: 1250, q: 1.8, vibratoRate: 6.2 },
      111: { wave1: "square", wave2: "sawtooth", osc2Gain: 0.58, detune2: 8, semitone2: 7, attack: 0.03, decay: 0.18, sustain: 0.68, release: 0.24, filterStart: 3500, filterEnd: 1400, q: 2.8, vibratoRate: 6.0 },

      112: { wave1: "sine", wave2: "triangle", osc2Gain: 0.45, detune2: 5, semitone2: 24, attack: 0.002, decay: 0.15, sustain: 0.08, release: 0.24, filterStart: 5200, filterEnd: 1500, q: 1.4, vibratoRate: 0 },
      113: { wave1: "triangle", wave2: "square", osc2Gain: 0.55, detune2: 9, semitone2: 12, attack: 0.002, decay: 0.14, sustain: 0.12, release: 0.16, filterStart: 4200, filterEnd: 1200, q: 2.6, vibratoRate: 0 },
      114: { wave1: "triangle", wave2: "sine", osc2Gain: 0.58, detune2: 7, semitone2: 12, attack: 0.003, decay: 0.2, sustain: 0.24, release: 0.24, filterStart: 3900, filterEnd: 1050, q: 2.0, vibratoRate: 0 },
      115: { wave1: "triangle", wave2: "square", osc2Gain: 0.5, detune2: 4, semitone2: 12, attack: 0.001, decay: 0.09, sustain: 0.05, release: 0.09, filterStart: 3400, filterEnd: 950, q: 2.4, vibratoRate: 0 },
      116: { wave1: "sine", wave2: "triangle", osc2Gain: 0.6, detune2: -4, semitone2: 0, attack: 0.008, decay: 0.28, sustain: 0.25, release: 0.34, filterStart: 1400, filterEnd: 380, q: 1.6, vibratoRate: 0 },
      117: { wave1: "triangle", wave2: "sine", osc2Gain: 0.52, detune2: 3, semitone2: 0, attack: 0.004, decay: 0.2, sustain: 0.18, release: 0.22, filterStart: 1800, filterEnd: 460, q: 1.5, vibratoRate: 0 },
      118: { wave1: "sine", wave2: "square", osc2Gain: 0.62, detune2: 8, semitone2: 0, attack: 0.002, decay: 0.16, sustain: 0.14, release: 0.16, filterStart: 2600, filterEnd: 520, q: 3.2, vibratoRate: 0 },
      119: { wave1: "sawtooth", wave2: "triangle", osc2Gain: 0.55, detune2: 12, semitone2: 12, attack: 0.26, decay: 0.14, sustain: 0.35, release: 0.12, filterStart: 1200, filterEnd: 4800, q: 1.6, vibratoRate: 0 }
    };

    return profiles[p] || profiles[0];
  }

  playSynthInstrument(
    program,
    midiNote,
    durationSec = 0.25,
    velocity = 95,
    targetBusType = "accompaniment",
    channel = 11,
    voiceKey = null
  ) {
    const ch = Number(channel);
    const p = this.getChannelProgram(ch, program);

    if (this.channelSampleMap?.[ch] && this.playChannelSample(ch, midiNote, durationSec, velocity, p, targetBusType, voiceKey)) {
      return;
    }

    this.ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const resolvedNote = this._resolvePlayedNote(ch, p, midiNote);
    const freq = this.midiToFreq(resolvedNote);
    const vel = this.clamp(velocity / 127, 0.05, 1.0, 0.75);
    const sust = this.getChannelSustain(ch, p);
    const baseDur = Math.max(0.2, Number(durationSec) || 0.25);
    const bus = this.getChannelBus(ch, p, targetBusType);

    if (p >= 120 && p <= 127) {
      this.playSoundFx(p, freq, now, vel, baseDur, bus, voiceKey);
      return;
    }

    const bankInfo = this.getChannelGmXgProgram(ch);
    const profile = this.getGmSynthProfile(p, bankInfo.msb, bankInfo.lsb);

    const isPiano = p >= 0 && p <= 7;
    const isOrganAcc = p >= 16 && p <= 23;
    const isGuitar = p >= 24 && p <= 31;
    const isBass = p >= 32 && p <= 39;
    const isStringsPad = (p >= 40 && p <= 54) || (p >= 88 && p <= 95);
    const isBrass = p >= 56 && p <= 63;
    const isSaxReed = p >= 64 && p <= 71;
    const isPipeFlute = p >= 72 && p <= 79;
    const isWind = isBrass || isSaxReed || isPipeFlute;

    const holdTime = Math.max(0.16, baseDur * (0.75 + sust * 0.8));
    const attack = Math.max(0.002, Number(profile.attack ?? 0.01) * (isWind ? 1.12 : 1.0));
    const decay = Math.max(0.05, Number(profile.decay ?? 0.22));
    const sustainLevel = this.clamp((profile.sustain ?? 0.5) * (0.68 + sust * 0.52), 0.03, 0.95, 0.5);
    const release = Math.max(0.12, Number(profile.release ?? 0.28) * (0.85 + sust * 0.7));

    const jitter = 0.96 + Math.random() * 0.08;
    const velBright = 0.72 + Math.pow(vel, 1.15) * 0.65;
    const regBright = resolvedNote > 74 ? 1.16 : resolvedNote < 48 ? 0.8 : 1.0;
    const fStart = Math.min(14000, Math.max(150, Number(profile.filterStart ?? 3000) * velBright * regBright * jitter));
    const fEnd = Math.max(
      isBass ? 110 : 90,
      Number(profile.filterEnd ?? 950) * (0.78 + vel * 0.38) * (isStringsPad ? 1.15 : 0.95)
    );

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    const baseQ = isSaxReed
      ? Math.max(2.4, Number(profile.q ?? 2.2))
      : isBrass
        ? Math.max(2.0, Number(profile.q ?? 2.0))
        : Number(profile.q ?? 1.4);
    filter.Q.setValueAtTime(this.clamp(baseQ + (vel - 0.5) * 0.65, 0.5, 9, 1.5), now);

    const sweepTime =
      isPiano || isGuitar
        ? Math.min(0.48, decay * 1.15)
        : isWind
          ? Math.min(0.35, holdTime * 0.8)
          : Math.max(0.22, holdTime + release * 0.55);

    filter.frequency.setValueAtTime(Math.max(120, fStart * (isStringsPad ? 0.55 : 0.85)), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(90, fStart), now + Math.min(0.04, attack + 0.015));
    filter.frequency.exponentialRampToValueAtTime(Math.max(85, fEnd), now + sweepTime);

    const bodyFilter = this.ctx.createBiquadFilter();
    if (isSaxReed) {
      bodyFilter.type = "bandpass";
      bodyFilter.frequency.setValueAtTime(Math.min(3200, freq * 2.35), now);
      bodyFilter.Q.setValueAtTime(1.7, now);
    } else if (isBrass) {
      bodyFilter.type = "peaking";
      bodyFilter.frequency.setValueAtTime(Math.min(3500, freq * 2.15), now);
      bodyFilter.gain.setValueAtTime(4.0 * vel, now);
      bodyFilter.Q.setValueAtTime(1.4, now);
    } else {
      bodyFilter.type = "highshelf";
      bodyFilter.frequency.setValueAtTime(2600, now);
      bodyFilter.gain.setValueAtTime((isPiano ? 2.8 : isGuitar ? 2.2 : 1.6) * vel, now);
    }

    const osc1 = this.ctx.createOscillator();
    osc1.type = isSaxReed ? "sawtooth" : profile.wave1 || "triangle";
    osc1.frequency.setValueAtTime(freq, now);

    const lowBodyBoost = resolvedNote < 55 ? 1.15 : 1.0;
    const osc1Gain = this.ctx.createGain();
    osc1Gain.gain.setValueAtTime(Math.min(0.85, 0.64 * lowBodyBoost), now);

    const osc2 = this.ctx.createOscillator();
    osc2.type = isSaxReed ? "square" : profile.wave2 || "sine";
    const semi2 = Number(profile.semitone2 ?? 0);
    const detune2 = Number(profile.detune2 ?? 0);
    osc2.frequency.setValueAtTime(freq * Math.pow(2, semi2 / 12), now);
    const effectiveDetune2 = semi2 === 0 ? detune2 + (detune2 >= 0 ? 4.5 : -4.5) : detune2;
    osc2.detune.setValueAtTime(effectiveDetune2, now);

    const osc2Gain = this.ctx.createGain();
    const osc2Level =
      this.clamp((profile.osc2Gain ?? 0.55) * (0.82 + vel * 0.32), 0, 1.05, 0.55) *
      (isSaxReed ? 0.52 : 0.84);
    osc2Gain.gain.setValueAtTime(osc2Level, now);

    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    const useSubOctave = isBass || resolvedNote < 52;
    subOsc.type = isBass ? "triangle" : "sine";
    subOsc.frequency.setValueAtTime(useSubOctave ? freq * 0.5 : freq, now);
    if (!useSubOctave) subOsc.detune.setValueAtTime(-6, now);

    const subLevel = isBass
      ? 0.44 * vel
      : isPiano || isBrass || isStringsPad
        ? 0.15 * vel
        : 0.07 * vel;
    subGain.gain.setValueAtTime(subLevel, now);

    const envGain = this.ctx.createGain();
    const peak = Math.min(0.72, Math.pow(vel, 1.15) * 0.6 * lowBodyBoost);
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(peak, now + attack);
    envGain.gain.setTargetAtTime(Math.max(0.0005, peak * sustainLevel), now + attack, decay * 0.48);
    envGain.gain.setTargetAtTime(0.0002, now + holdTime, release * 0.42);

    const sources = [osc1, osc2, subOsc];

    if ((isWind || isPiano || isGuitar) && vel > 0.22) {
      const noiseDur = isWind ? 0.085 : 0.03;
      const bufLen = Math.max(64, Math.floor(this.ctx.sampleRate * noiseDur));
      const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufLen, 1.4);
      }

      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;

      const airFilter = this.ctx.createBiquadFilter();
      airFilter.type = "bandpass";
      airFilter.frequency.setValueAtTime(isWind ? Math.min(4400, freq * 2.8) : 2500, now);
      airFilter.Q.setValueAtTime(1.4, now);

      const airGain = this.ctx.createGain();
      const airPeak = vel * (isWind ? 0.14 : 0.055);
      airGain.gain.setValueAtTime(0.0001, now);
      airGain.gain.linearRampToValueAtTime(airPeak, now + Math.min(0.018, attack));
      airGain.gain.exponentialRampToValueAtTime(0.0002, now + noiseDur);

      noiseSrc.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(envGain);

      noiseSrc.start(now);
      noiseSrc.stop(now + noiseDur + 0.01);
      sources.push(noiseSrc);
    }

    const vibRate = Number(profile.vibratoRate ?? (isSaxReed || isPipeFlute ? 5.2 : 0));
    if (vibRate > 0 && !isOrganAcc) {
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(vibRate, now);

      const vibDepthHz = Math.max(0.45, freq * 0.005) * (0.55 + vel * 0.45);
      const delayStart = Math.min(0.2, holdTime * 0.42);
      lfoGain.gain.setValueAtTime(0.0001, now);
      lfoGain.gain.setValueAtTime(0.0001, now + delayStart);
      lfoGain.gain.linearRampToValueAtTime(vibDepthHz, now + delayStart + Math.min(0.25, holdTime * 0.5));

      lfo.connect(lfoGain);
      lfoGain.connect(osc1.frequency);
      lfoGain.connect(osc2.frequency);
      lfo.start(now);
      sources.push(lfo);
    }

    osc1.connect(osc1Gain);
    osc2.connect(osc2Gain);
    subOsc.connect(subGain);

    osc1Gain.connect(filter);
    osc2Gain.connect(filter);
    subGain.connect(filter);

    if (isSaxReed || isBrass) {
      const formantGain = this.ctx.createGain();
      formantGain.gain.setValueAtTime(isSaxReed ? 0.5 : 0.35, now);
      filter.connect(formantGain);
      formantGain.connect(bodyFilter);
      bodyFilter.connect(envGain);
      filter.connect(envGain);
    } else {
      filter.connect(bodyFilter);
      bodyFilter.connect(envGain);
    }

    envGain.connect(bus);

    const stopAt = now + holdTime + release * 4.5 + 0.1;
    for (const s of sources) {
      if (typeof s.start === "function") {
        try {
          s.start(now);
        } catch (_) {}
      }
      if (typeof s.stop === "function") {
        try {
          s.stop(stopAt);
        } catch (_) {}
      }
    }

    this.registerVoice(voiceKey || `synth:${ch}:${resolvedNote}:${now}`, sources, envGain, release, stopAt);
  }
}

// =========================================================================
// EXTENSIONES: QUANTIZE, SAMPLE EDIT + KEY SPLIT Y PADS MULTICAPA (HASTA 3)
// =========================================================================

Object.assign(AudioEngine.prototype, {
  _clampSafe(val, min, max, fallback = 0) {
    return typeof this.clamp === "function"
      ? this.clamp(val, min, max, fallback)
      : Math.min(max, Math.max(min, Number.isFinite(Number(val)) ? Number(val) : fallback));
  },

  initKorgAndPadExtensions() {
    if (!this.quantizeConfig) {
      this.quantizeConfig = {
        enabled: false,
        resolution: "1/8",
        strength: 1.0,
        quantizeLiveInput: true
      };
    }

    if (!this.sampleEditConfigs || typeof this.sampleEditConfigs !== "object") {
      this.sampleEditConfigs = {};
    }

    if (!Array.isArray(this.padLayers) || this.padLayers.length !== 4) {
      const existing = Array.isArray(this.padLayers) ? this.padLayers : [];
      this.padLayers = [0, 1, 2, 3].map((i) => (Array.isArray(existing[i]) ? existing[i] : []));
    }
  },

  setQuantizeConfig(patch = {}) {
    this.initKorgAndPadExtensions();
    const validRes = ["1/4", "1/8", "1/12", "1/16"];
    const nextRes = validRes.includes(patch.resolution) ? patch.resolution : this.quantizeConfig.resolution;

    this.quantizeConfig = {
      ...this.quantizeConfig,
      ...patch,
      resolution: nextRes,
      enabled:
        patch.enabled !== undefined
          ? Boolean(patch.enabled)
          : patch.resolution === "off"
            ? false
            : this.quantizeConfig.enabled,
      strength: this._clampSafe(patch.strength ?? this.quantizeConfig.strength, 0, 1, 1),
      quantizeLiveInput:
        patch.quantizeLiveInput !== undefined
          ? Boolean(patch.quantizeLiveInput)
          : this.quantizeConfig.quantizeLiveInput
    };

    if (typeof this.persistEngineState === "function") this.persistEngineState();
    return { ...this.quantizeConfig };
  },

  getQuantizeConfig() {
    this.initKorgAndPadExtensions();
    return { ...this.quantizeConfig };
  },

  quantizeStepIndex(stepIndex, totalSteps = 32, overrideCfg = null) {
    this.initKorgAndPadExtensions();
    const cfg = overrideCfg || this.quantizeConfig;
    const raw = Number(stepIndex) || 0;
    const maxStep = Math.max(1, Number(totalSteps) || 32);

    if (!cfg.enabled || cfg.resolution === "off") {
      return ((Math.round(raw) % maxStep) + maxStep) % maxStep;
    }

    const stepSize16 =
      cfg.resolution === "1/4" ? 4 : cfg.resolution === "1/8" ? 2 : cfg.resolution === "1/12" ? 4 / 3 : 1;

    const snapped = Math.round(raw / stepSize16) * stepSize16;
    const strength = this._clampSafe(cfg.strength ?? 1, 0, 1, 1);
    const rounded = Math.round(raw + (snapped - raw) * strength);
    return ((rounded % maxStep) + maxStep) % maxStep;
  },

  quantizePatternChannel(channelSteps = [], resolution = null, strength = null) {
    this.initKorgAndPadExtensions();
    const len = Array.isArray(channelSteps) ? channelSteps.length : 32;
    const activeRes = resolution || this.quantizeConfig.resolution || "1/8";
    const cfg = {
      enabled: activeRes !== "off",
      resolution: activeRes === "off" ? "1/16" : activeRes,
      strength: strength !== null ? strength : (this.quantizeConfig.strength ?? 1)
    };

    const result = Array.from({ length: len }, () => []);
    for (let s = 0; s < len; s++) {
      const notes = Array.isArray(channelSteps[s]) ? channelSteps[s] : [];
      if (!notes.length) continue;
      const targetStep = this.quantizeStepIndex(s, len, cfg);
      notes.forEach((n) => {
        if (!result[targetStep].includes(n)) result[targetStep].push(n);
      });
    }
    return result;
  },

  getDefaultSampleEditConfig(targetKey = "default") {
    return {
      key: String(targetKey),
      attack: 0.005,
      decay: 0.25,
      sustain: 0.85,
      release: 0.22,
      filterType: "lowpass",
      cutoffHz: 14000,
      resonance: 1.2,
      filterEnvAmt: 0.0,
      rootKey: 60,
      pitchSemis: 0,
      fineCents: 0,
      trimStart: 0.0,
      trimEnd: 1.0,
      loopEnabled: false,
      loopStart: 0.15,
      loopEnd: 0.85,
      level: 1.0,
      pan: 0.0,
      splitEnabled: false,
      splitPoint: 60,
      zoneA: { wavId: "", rootKey: 48, pitchSemis: 0, level: 1.0 },
      zoneB: { wavId: "", rootKey: 72, pitchSemis: 0, level: 1.0 }
    };
  },

  getSampleEditConfig(targetKey) {
    this.initKorgAndPadExtensions();
    const k = String(targetKey ?? "default");
    if (!this.sampleEditConfigs[k]) {
      this.sampleEditConfigs[k] = this.getDefaultSampleEditConfig(k);
    }
    return JSON.parse(JSON.stringify(this.sampleEditConfigs[k]));
  },

  setSampleEditConfig(targetKey, patch = {}) {
    this.initKorgAndPadExtensions();
    const k = String(targetKey ?? "default");
    const cur = this.getSampleEditConfig(k);

    const trimStart =
      patch.trimStart !== undefined ? this._clampSafe(patch.trimStart, 0, 0.92, cur.trimStart) : cur.trimStart;
    const trimEnd =
      patch.trimEnd !== undefined ? this._clampSafe(patch.trimEnd, trimStart + 0.03, 1.0, cur.trimEnd) : cur.trimEnd;

    const loopStart =
      patch.loopStart !== undefined ? this._clampSafe(patch.loopStart, 0, 0.94, cur.loopStart) : cur.loopStart;
    const loopEnd =
      patch.loopEnd !== undefined ? this._clampSafe(patch.loopEnd, loopStart + 0.02, 1.0, cur.loopEnd) : cur.loopEnd;

    const next = {
      ...cur,
      ...patch,
      attack: this._clampSafe(patch.attack ?? cur.attack, 0.001, 2.5, cur.attack),
      decay: this._clampSafe(patch.decay ?? cur.decay, 0.01, 3.0, cur.decay),
      sustain: this._clampSafe(patch.sustain ?? cur.sustain, 0, 1, cur.sustain),
      release: this._clampSafe(patch.release ?? cur.release, 0.01, 4.0, cur.release),
      filterType: ["lowpass", "bandpass", "highpass"].includes(patch.filterType)
        ? patch.filterType
        : cur.filterType,
      cutoffHz: this._clampSafe(patch.cutoffHz ?? cur.cutoffHz, 120, 20000, cur.cutoffHz),
      resonance: this._clampSafe(patch.resonance ?? cur.resonance, 0.5, 12, cur.resonance),
      filterEnvAmt: this._clampSafe(patch.filterEnvAmt ?? cur.filterEnvAmt, -6000, 6000, cur.filterEnvAmt),
      rootKey: Math.round(this._clampSafe(patch.rootKey ?? cur.rootKey, 0, 127, cur.rootKey)),
      pitchSemis: this._clampSafe(patch.pitchSemis ?? cur.pitchSemis, -24, 24, cur.pitchSemis),
      fineCents: this._clampSafe(patch.fineCents ?? cur.fineCents, -100, 100, cur.fineCents),
      trimStart,
      trimEnd,
      loopEnabled: patch.loopEnabled !== undefined ? Boolean(patch.loopEnabled) : cur.loopEnabled,
      loopStart,
      loopEnd,
      level: this._clampSafe(patch.level ?? cur.level, 0, 1.5, cur.level),
      pan: this._clampSafe(patch.pan ?? cur.pan, -1, 1, cur.pan),
      splitEnabled: patch.splitEnabled !== undefined ? Boolean(patch.splitEnabled) : cur.splitEnabled,
      splitPoint: Math.round(this._clampSafe(patch.splitPoint ?? cur.splitPoint, 12, 115, cur.splitPoint)),
      zoneA: {
        ...cur.zoneA,
        ...(patch.zoneA || {}),
        wavId: patch.zoneA?.wavId !== undefined ? String(patch.zoneA.wavId) : cur.zoneA.wavId,
        rootKey: Math.round(this._clampSafe(patch.zoneA?.rootKey ?? cur.zoneA.rootKey, 0, 127, 48)),
        pitchSemis: this._clampSafe(patch.zoneA?.pitchSemis ?? cur.zoneA.pitchSemis, -24, 24, 0),
        level: this._clampSafe(patch.zoneA?.level ?? cur.zoneA.level, 0, 1.5, 1.0)
      },
      zoneB: {
        ...cur.zoneB,
        ...(patch.zoneB || {}),
        wavId: patch.zoneB?.wavId !== undefined ? String(patch.zoneB.wavId) : cur.zoneB.wavId,
        rootKey: Math.round(this._clampSafe(patch.zoneB?.rootKey ?? cur.zoneB.rootKey, 0, 127, 72)),
        pitchSemis: this._clampSafe(patch.zoneB?.pitchSemis ?? cur.zoneB.pitchSemis, -24, 24, 0),
        level: this._clampSafe(patch.zoneB?.level ?? cur.zoneB.level, 0, 1.5, 1.0)
      }
    };

    this.sampleEditConfigs[k] = next;
    if (typeof this.persistEngineState === "function") this.persistEngineState();
    return JSON.parse(JSON.stringify(next));
  },

  playEditedSampleBuffer(
    buffer,
    midiNote,
    durationSec = 0.45,
    velocity = 95,
    editCfg = null,
    bus = null,
    voiceKey = null,
    extraGainScale = 1.0
  ) {
    if (!buffer) return false;
    if (typeof this.ensureContext === "function") this.ensureContext();
    if (!this.ctx) return false;
    this.initKorgAndPadExtensions();

    const cfg = editCfg || this.getDefaultSampleEditConfig("default");
    const note = this._clampSafe(Number(midiNote) || 60, 0, 127, 60);
    const midiVel = this._clampSafe(velocity, 1, 127, 95);
    const vel = this._clampSafe(midiVel / 127, 0.05, 1.0, 0.75);

    let activeBuffer = buffer;
    let rootKey = cfg.rootKey ?? 60;
    let pitchSemis = cfg.pitchSemis ?? 0;
    let zoneGain = 1.0;

    if (cfg.splitEnabled) {
      const zone = note <= (cfg.splitPoint ?? 60) ? cfg.zoneA : cfg.zoneB;
      if (zone?.wavId && Array.isArray(this.channelWavSamples)) {
        const zWav = this.channelWavSamples.find((w) => w.id === zone.wavId);
        if (zWav?.buffer) activeBuffer = zWav.buffer;
      }
      rootKey = zone?.rootKey ?? rootKey;
      pitchSemis = (zone?.pitchSemis ?? 0) + (cfg.pitchSemis ?? 0);
      zoneGain = zone?.level ?? 1.0;
    }

    const now = this.ctx.currentTime;
    const durBuf = activeBuffer.duration || 0.25;
    const startSec = this._clampSafe((cfg.trimStart ?? 0) * durBuf, 0, durBuf * 0.92, 0);
    const endSec = this._clampSafe((cfg.trimEnd ?? 1) * durBuf, startSec + 0.02, durBuf, durBuf);
    const sliceDur = Math.max(0.02, endSec - startSec);

    const totalSemis = note - rootKey + pitchSemis + (cfg.fineCents ?? 0) / 100;
    const rate = this._clampSafe(Math.pow(2, totalSemis / 12), 0.15, 5.0, 1.0);

    const src = this.ctx.createBufferSource();
    src.buffer = activeBuffer;
    src.playbackRate.setValueAtTime(rate, now);

    if (cfg.loopEnabled) {
      const lStart = this._clampSafe((cfg.loopStart ?? 0.1) * durBuf, 0, durBuf * 0.94, 0);
      const lEnd = this._clampSafe((cfg.loopEnd ?? 0.9) * durBuf, lStart + 0.015, durBuf, durBuf);
      if (lEnd > lStart + 0.01) {
        src.loop = true;
        src.loopStart = lStart;
        src.loopEnd = lEnd;
      }
    }

    const filter = this.ctx.createBiquadFilter();
    filter.type = cfg.filterType || "lowpass";
    filter.Q.setValueAtTime(this._clampSafe(cfg.resonance ?? 1.2, 0.5, 12, 1.2), now);

    const baseCut = this._clampSafe(cfg.cutoffHz ?? 14000, 120, 20000, 14000);
    const peakCut = this._clampSafe(baseCut + Number(cfg.filterEnvAmt ?? 0) * vel, 90, 20000, baseCut);
    const atk = Math.max(0.001, cfg.attack ?? 0.005);
    const dec = Math.max(0.01, cfg.decay ?? 0.25);
    const sus = this._clampSafe(cfg.sustain ?? 0.85, 0, 1, 0.85);
    const rel = Math.max(0.01, cfg.release ?? 0.22);
    const hold = Math.max(0.06, Number(durationSec) || 0.45);

    filter.frequency.setValueAtTime(Math.max(90, baseCut), now);
    filter.frequency.linearRampToValueAtTime(peakCut, now + Math.max(0.005, atk));
    filter.frequency.setTargetAtTime(Math.max(90, baseCut), now + Math.max(0.01, atk), Math.max(0.04, dec));

    const envGain = this.ctx.createGain();
    const peak = this._clampSafe(
      vel * (cfg.level ?? 1.0) * zoneGain * extraGainScale * 0.85,
      0.0005,
      1.2,
      0.7
    );

    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(peak, now + atk);
    envGain.gain.setTargetAtTime(Math.max(0.0004, peak * sus), now + atk, dec * 0.45);
    envGain.gain.setTargetAtTime(0.0002, now + atk + hold, rel * 0.4);

    let tailNode = envGain;
    if (typeof this.ctx.createStereoPanner === "function") {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(this._clampSafe(cfg.pan ?? 0, -1, 1, 0), now);
      envGain.connect(panner);
      tailNode = panner;
    }

    const targetBus = bus || this.leadGain || this.masterGain || this.ctx.destination;
    src.connect(filter);
    filter.connect(envGain);
    tailNode.connect(targetBus);

    const maxPlayTime = src.loop
      ? hold + rel * 4.5 + 0.1
      : Math.min(sliceDur / rate + 0.05, hold + rel * 4.5 + 0.1);
    const stopAt = now + Math.max(0.05, maxPlayTime);

    if (src.loop) {
      src.start(now, startSec);
    } else {
      src.start(now, startSec, sliceDur);
    }
    src.stop(stopAt);

    if (voiceKey && typeof this.registerVoice === "function") {
      this.registerVoice(voiceKey, [src], envGain, rel, stopAt);
    }
    return true;
  },

  getPadLayers(padIndex) {
    this.initKorgAndPadExtensions();
    const idx = Math.max(0, Math.min(3, Number(padIndex) || 0));
    return (this.padLayers[idx] || []).slice(0, 3).map((l) => ({ ...l }));
  },

  addSampleToPad(padIndex, sampleSpec = {}) {
    this.initKorgAndPadExtensions();
    const idx = Math.max(0, Math.min(3, Number(padIndex) || 0));
    if (!Array.isArray(this.padLayers[idx])) this.padLayers[idx] = [];

    if (this.padLayers[idx].length >= 3) {
      return { ok: false, reason: "Máximo 3 samples por pad.", layers: this.getPadLayers(idx) };
    }

    const layer = {
      id: `layer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      uid: sampleSpec.uid || "",
      sourceType: sampleSpec.sourceType || "wav",
      wavId: sampleSpec.wavId || "",
      bankId: sampleSpec.bankId || "",
      presetIndex: sampleSpec.presetIndex ?? -1,
      name: sampleSpec.name || `Sample ${this.padLayers[idx].length + 1}`,
      volume: this._clampSafe(sampleSpec.volume ?? 0.85, 0, 1.5, 0.85),
      pitchSemis: this._clampSafe(sampleSpec.pitchSemis ?? 0, -24, 24, 0),
      mute: Boolean(sampleSpec.mute)
    };

    this.padLayers[idx].push(layer);
    if (typeof this.persistEngineState === "function") this.persistEngineState();
    return { ok: true, layer, layers: this.getPadLayers(idx) };
  },

  updatePadLayer(padIndex, layerId, patch = {}) {
    this.initKorgAndPadExtensions();
    const idx = Math.max(0, Math.min(3, Number(padIndex) || 0));
    const target = (this.padLayers[idx] || []).find((l) => l.id === layerId);
    if (!target) return null;

    if (patch.volume !== undefined) target.volume = this._clampSafe(patch.volume, 0, 1.5, target.volume);
    if (patch.pitchSemis !== undefined) target.pitchSemis = this._clampSafe(patch.pitchSemis, -24, 24, target.pitchSemis);
    if (patch.mute !== undefined) target.mute = Boolean(patch.mute);
    if (patch.name !== undefined) target.name = String(patch.name);

    if (typeof this.persistEngineState === "function") this.persistEngineState();
    return { ...target };
  },

  removePadLayer(padIndex, layerId) {
    this.initKorgAndPadExtensions();
    const idx = Math.max(0, Math.min(3, Number(padIndex) || 0));
    this.padLayers[idx] = (this.padLayers[idx] || []).filter((l) => l.id !== layerId);
    if (typeof this.persistEngineState === "function") this.persistEngineState();
    return this.getPadLayers(idx);
  },

  triggerMultiSamplePad(padIndex, midiNote = 60, velocity = 100) {
    this.initKorgAndPadExtensions();
    const idx = Math.max(0, Math.min(3, Number(padIndex) || 0));
    const layers = this.padLayers[idx] || [];
    if (!layers.length) return false;

    if (typeof this.ensureContext === "function") this.ensureContext();
    let playedAny = false;

    layers.slice(0, 3).forEach((layer, lIdx) => {
      if (layer.mute || (layer.volume ?? 0) <= 0.001) return;

      const noteWithPitch = this._clampSafe(Number(midiNote) + (layer.pitchSemis || 0), 0, 127, 60);
      const layerVel = this._clampSafe(Number(velocity) * (layer.volume ?? 0.85), 1, 127, 90);

      if (layer.wavId && Array.isArray(this.channelWavSamples)) {
        const wav = this.channelWavSamples.find((w) => w.id === layer.wavId);
        if (wav?.buffer) {
          const editCfg = this.getSampleEditConfig(`wav:${wav.id}`);
          editCfg.rootKey = wav.rootKey ?? editCfg.rootKey;
          if (
            this.playEditedSampleBuffer(
              wav.buffer,
              noteWithPitch,
              0.55,
              layerVel,
              editCfg,
              this.leadGain || this.masterGain,
              `pad:${idx}:l${lIdx}`
            )
          ) {
            playedAny = true;
          }
          return;
        }
      }

      if (layer.uid && layer.uid.startsWith("sf2:") && Array.isArray(this.sf2Banks)) {
        const parts = layer.uid.split(":");
        const bank = this.sf2Banks.find((b) => b.id === parts[1]);
        const firstZone = bank?.presets?.[Number(parts[2])]?.zones?.[0];
        if (firstZone?.buffer) {
          const editCfg = this.getSampleEditConfig(layer.uid);
          editCfg.rootKey = firstZone.rootKey ?? editCfg.rootKey;
          if (
            this.playEditedSampleBuffer(
              firstZone.buffer,
              noteWithPitch,
              0.55,
              layerVel,
              editCfg,
              this.leadGain || this.masterGain,
              `pad:${idx}:l${lIdx}`
            )
          ) {
            playedAny = true;
          }
          return;
        }
      }

      if (layer.uid && typeof this.playSampleLibraryItem === "function") {
        if (this.playSampleLibraryItem(layer.uid, noteWithPitch, 0.5, (layerVel / 127) * (layer.volume ?? 0.85))) {
          playedAny = true;
        }
      }
    });

    return playedAny;
  }
});

window.AudioEngine = AudioEngine;

const GM_XG_MAP = {
  0: { name: "Acoustic Grand Piano", family: "Piano", short: "Grand Pno" },
  1: { name: "Bright Acoustic Piano", family: "Piano", short: "Bright Pno" },
  2: { name: "Electric Grand Piano", family: "Piano", short: "El.Grand" },
  3: { name: "Honky-tonk Piano", family: "Piano", short: "HonkyTonk" },
  4: { name: "Electric Piano 1", family: "Piano", short: "E.Piano 1" },
  5: { name: "Electric Piano 2", family: "Piano", short: "E.Piano 2" },
  6: { name: "Harpsichord", family: "Piano", short: "Harpsi" },
  7: { name: "Clavinet", family: "Piano", short: "Clavinet" },

  8: { name: "Celesta", family: "Chromatic Perc", short: "Celesta" },
  9: { name: "Glockenspiel", family: "Chromatic Perc", short: "Glocken" },
  10: { name: "Music Box", family: "Chromatic Perc", short: "MusicBox" },
  11: { name: "Vibraphone", family: "Chromatic Perc", short: "Vibraphone" },
  12: { name: "Marimba", family: "Chromatic Perc", short: "Marimba" },
  13: { name: "Xylophone", family: "Chromatic Perc", short: "Xylophone" },
  14: { name: "Tubular Bells", family: "Chromatic Perc", short: "Tubular" },
  15: { name: "Dulcimer", family: "Chromatic Perc", short: "Dulcimer" },

  16: { name: "Drawbar Organ", family: "Organ", short: "DrawOrgan" },
  17: { name: "Percussive Organ", family: "Organ", short: "PercOrgan" },
  18: { name: "Rock Organ", family: "Organ", short: "RockOrgan" },
  19: { name: "Church Organ", family: "Organ", short: "ChurchOrg" },
  20: { name: "Reed Organ", family: "Organ", short: "ReedOrgan" },
  21: { name: "Accordion", family: "Accordion", short: "Accordion" },
  22: { name: "Harmonica", family: "Accordion", short: "Harmonica" },
  23: { name: "Tango Accordion", family: "Accordion", short: "TangoAcd" },

  24: { name: "Acoustic Guitar (nylon)", family: "Guitar", short: "NylonGtr" },
  25: { name: "Acoustic Guitar (steel)", family: "Guitar", short: "SteelGtr" },
  26: { name: "Electric Guitar (jazz)", family: "Guitar", short: "JazzGtr" },
  27: { name: "Electric Guitar (clean)", family: "Guitar", short: "CleanGtr" },
  28: { name: "Electric Guitar (muted)", family: "Guitar", short: "MuteGtr" },
  29: { name: "Overdriven Guitar", family: "Guitar", short: "OD Guitar" },
  30: { name: "Distortion Guitar", family: "Guitar", short: "DistGtr" },
  31: { name: "Guitar Harmonics", family: "Guitar", short: "GtrHarm" },

  32: { name: "Acoustic Bass", family: "Bass", short: "Ac.Bass" },
  33: { name: "Electric Bass (finger)", family: "Bass", short: "FingerBs" },
  34: { name: "Electric Bass (pick)", family: "Bass", short: "PickBass" },
  35: { name: "Fretless Bass", family: "Bass", short: "Fretless" },
  36: { name: "Slap Bass 1", family: "Bass", short: "SlapBs 1" },
  37: { name: "Slap Bass 2", family: "Bass", short: "SlapBs 2" },
  38: { name: "Synth Bass 1", family: "Bass", short: "SynthBs1" },
  39: { name: "Synth Bass 2", family: "Bass", short: "SynthBs2" },

  40: { name: "Violin", family: "Strings", short: "Violin" },
  41: { name: "Viola", family: "Strings", short: "Viola" },
  42: { name: "Cello", family: "Strings", short: "Cello" },
  43: { name: "Contrabass", family: "Strings", short: "Contrabass" },
  44: { name: "Tremolo Strings", family: "Strings", short: "TremStr" },
  45: { name: "Pizzicato Strings", family: "Strings", short: "PizzStr" },
  46: { name: "Orchestral Harp", family: "Strings", short: "Harp" },
  47: { name: "Timpani", family: "Strings", short: "Timpani" },

  48: { name: "String Ensemble 1", family: "Ensemble", short: "Strings 1" },
  49: { name: "String Ensemble 2", family: "Ensemble", short: "Strings 2" },
  50: { name: "Synth Strings 1", family: "Ensemble", short: "SynStr 1" },
  51: { name: "Synth Strings 2", family: "Ensemble", short: "SynStr 2" },
  52: { name: "Choir Aahs", family: "Ensemble", short: "ChoirAahs" },
  53: { name: "Voice Oohs", family: "Ensemble", short: "VoiceOohs" },
  54: { name: "Synth Voice", family: "Ensemble", short: "SynVoice" },
  55: { name: "Orchestra Hit", family: "Ensemble", short: "OrchHit" },

  56: { name: "Trumpet", family: "Brass", short: "Trumpet" },
  57: { name: "Trombone", family: "Brass", short: "Trombone" },
  58: { name: "Tuba", family: "Brass", short: "Tuba" },
  59: { name: "Muted Trumpet", family: "Brass", short: "MuteTrp" },
  60: { name: "French Horn", family: "Brass", short: "Fr.Horn" },
  61: { name: "Brass Section", family: "Brass", short: "BrassSec" },
  62: { name: "Synth Brass 1", family: "Brass", short: "SynBrass1" },
  63: { name: "Synth Brass 2", family: "Brass", short: "SynBrass2" },

  64: { name: "Soprano Sax", family: "Reed", short: "Sop.Sax" },
  65: { name: "Alto Sax", family: "Reed", short: "AltoSax" },
  66: { name: "Tenor Sax", family: "Reed", short: "TenorSax" },
  67: { name: "Baritone Sax", family: "Reed", short: "BariSax" },
  68: { name: "Oboe", family: "Reed", short: "Oboe" },
  69: { name: "English Horn", family: "Reed", short: "Eng.Horn" },
  70: { name: "Bassoon", family: "Reed", short: "Bassoon" },
  71: { name: "Clarinet", family: "Reed", short: "Clarinet" },

  72: { name: "Piccolo", family: "Pipe", short: "Piccolo" },
  73: { name: "Flute", family: "Pipe", short: "Flute" },
  74: { name: "Recorder", family: "Pipe", short: "Recorder" },
  75: { name: "Pan Flute", family: "Pipe", short: "PanFlute" },
  76: { name: "Blown Bottle", family: "Pipe", short: "Bottle" },
  77: { name: "Shakuhachi", family: "Pipe", short: "Shakuhachi" },
  78: { name: "Whistle", family: "Pipe", short: "Whistle" },
  79: { name: "Ocarina", family: "Pipe", short: "Ocarina" },

  80: { name: "Lead 1 (square)", family: "Synth Lead", short: "SqrLead" },
  81: { name: "Lead 2 (sawtooth)", family: "Synth Lead", short: "SawLead" },
  82: { name: "Lead 3 (calliope)", family: "Synth Lead", short: "Calliope" },
  83: { name: "Lead 4 (chiff)", family: "Synth Lead", short: "ChiffLead" },
  84: { name: "Lead 5 (charang)", family: "Synth Lead", short: "Charang" },
  85: { name: "Lead 6 (voice)", family: "Synth Lead", short: "VoiceLead" },
  86: { name: "Lead 7 (fifths)", family: "Synth Lead", short: "FifthsLd" },
  87: { name: "Lead 8 (bass + lead)", family: "Synth Lead", short: "BassLead" },

  88: { name: "Pad 1 (new age)", family: "Synth Pad", short: "NewAgePad" },
  89: { name: "Pad 2 (warm)", family: "Synth Pad", short: "WarmPad" },
  90: { name: "Pad 3 (polysynth)", family: "Synth Pad", short: "PolyPad" },
  91: { name: "Pad 4 (choir)", family: "Synth Pad", short: "ChoirPad" },
  92: { name: "Pad 5 (bowed)", family: "Synth Pad", short: "BowedPad" },
  93: { name: "Pad 6 (metallic)", family: "Synth Pad", short: "MetalPad" },
  94: { name: "Pad 7 (halo)", family: "Synth Pad", short: "HaloPad" },
  95: { name: "Pad 8 (sweep)", family: "Synth Pad", short: "SweepPad" },

  96: { name: "FX 1 (rain)", family: "Synth FX", short: "RainFX" },
  97: { name: "FX 2 (soundtrack)", family: "Synth FX", short: "Soundtrk" },
  98: { name: "FX 3 (crystal)", family: "Synth FX", short: "Crystal" },
  99: { name: "FX 4 (atmosphere)", family: "Synth FX", short: "Atmosph" },
  100: { name: "FX 5 (brightness)", family: "Synth FX", short: "BrightFX" },
  101: { name: "FX 6 (goblins)", family: "Synth FX", short: "Goblins" },
  102: { name: "FX 7 (echoes)", family: "Synth FX", short: "Echoes" },
  103: { name: "FX 8 (sci-fi)", family: "Synth FX", short: "SciFiFX" },

  104: { name: "Sitar", family: "Ethnic", short: "Sitar" },
  105: { name: "Banjo", family: "Ethnic", short: "Banjo" },
  106: { name: "Shamisen", family: "Ethnic", short: "Shamisen" },
  107: { name: "Koto", family: "Ethnic", short: "Koto" },
  108: { name: "Kalimba", family: "Ethnic", short: "Kalimba" },
  109: { name: "Bagpipe", family: "Ethnic", short: "Bagpipe" },
  110: { name: "Fiddle", family: "Ethnic", short: "Fiddle" },
  111: { name: "Shanai", family: "Ethnic", short: "Shanai" },

  112: { name: "Tinkle Bell", family: "Percussive", short: "TinkleBel" },
  113: { name: "Agogo", family: "Percussive", short: "Agogo" },
  114: { name: "Steel Drums", family: "Percussive", short: "SteelDrm" },
  115: { name: "Woodblock", family: "Percussive", short: "Woodblock" },
  116: { name: "Taiko Drum", family: "Percussive", short: "Taiko" },
  117: { name: "Melodic Tom", family: "Percussive", short: "MelodTom" },
  118: { name: "Synth Drum", family: "Percussive", short: "SynthDrum" },
  119: { name: "Reverse Cymbal", family: "Percussive", short: "RevCymbal" },

  120: { name: "Guitar Fret Noise", family: "Sound FX", short: "FretNoise" },
  121: { name: "Breath Noise", family: "Sound FX", short: "Breath" },
  122: { name: "Seashore", family: "Sound FX", short: "Seashore" },
  123: { name: "Bird Tweet", family: "Sound FX", short: "BirdTweet" },
  124: { name: "Telephone Ring", family: "Sound FX", short: "PhoneRing" },
  125: { name: "Helicopter", family: "Sound FX", short: "Helicopt" },
  126: { name: "Applause", family: "Sound FX", short: "Applause" },
  127: { name: "Gunshot", family: "Sound FX", short: "Gunshot" }
};

const YAMAHA_DRUM_KITS_BY_BANK = [
  { msb: 127, lsb: 0, program: 1, name: "Standard Kit 1", category: "Standard", mode: "standard" },
  { msb: 127, lsb: 0, program: 2, name: "Standard Kit 2", category: "Standard", mode: "standard" },
  { msb: 127, lsb: 0, program: 9, name: "Room Kit", category: "Studio", mode: "standard" },
  { msb: 127, lsb: 0, program: 17, name: "Rock Kit", category: "Rock", mode: "standard" },
  { msb: 127, lsb: 0, program: 25, name: "Electronic Kit", category: "Electronic", mode: "electronic" },
  { msb: 127, lsb: 0, program: 26, name: "Analog Kit", category: "Electronic", mode: "analog" },
  { msb: 127, lsb: 0, program: 28, name: "Dance Kit", category: "Dance", mode: "dance" },
  { msb: 127, lsb: 0, program: 33, name: "Jazz Kit", category: "Jazz", mode: "jazz" },
  { msb: 127, lsb: 0, program: 41, name: "Brush Kit", category: "Jazz", mode: "brush" },
  { msb: 127, lsb: 0, program: 49, name: "Symphony Kit", category: "Orchestral", mode: "standard" },
  { msb: 127, lsb: 0, program: 113, name: "SFX Kit 1", category: "SFX", mode: "standard" },
  { msb: 126, lsb: 0, program: 1, name: "Latin / Percussion Kit", category: "Latin", mode: "latin" },
  { msb: 126, lsb: 0, program: 40, name: "Dance / Club Perc Kit", category: "Dance", mode: "dance" },
  { msb: 126, lsb: 0, program: 56, name: "Pop / Power Kit", category: "Pop", mode: "standard" },
  { msb: 126, lsb: 0, program: 64, name: "Urban / HipHop Kit", category: "Urban", mode: "electronic" }
];

const YAMAHA_61_KEY_BASE_MAP = [
  { midiNote: 36, name: "Kick 1 (C2)", group: "Kick" },
  { midiNote: 35, name: "Kick 2 (B1)", group: "Kick" },
  { midiNote: 38, name: "Snare 1 (D2)", group: "Snare" },
  { midiNote: 40, name: "Snare 2 (E2)", group: "Snare" },
  { midiNote: 37, name: "Side Stick (C#2)", group: "Snare" },
  { midiNote: 42, name: "Closed Hi-Hat (F#2)", group: "Hi-Hat" },
  { midiNote: 44, name: "Pedal Hi-Hat (G#2)", group: "Hi-Hat" },
  { midiNote: 46, name: "Open Hi-Hat (A#2)", group: "Hi-Hat" },
  { midiNote: 49, name: "Crash Cymbal 1 (C#3)", group: "Cymbal" },
  { midiNote: 51, name: "Ride Cymbal 1 (D#3)", group: "Cymbal" },
  { midiNote: 52, name: "Chinese Cymbal (E3)", group: "Cymbal" },
  { midiNote: 53, name: "Ride Bell (F3)", group: "Cymbal" },
  { midiNote: 55, name: "Splash Cymbal (G3)", group: "Cymbal" },
  { midiNote: 57, name: "Crash Cymbal 2 (A3)", group: "Cymbal" },
  { midiNote: 59, name: "Ride Cymbal 2 (B3)", group: "Cymbal" },
  { midiNote: 41, name: "Low Floor Tom (F2)", group: "Tom" },
  { midiNote: 43, name: "High Floor Tom (G2)", group: "Tom" },
  { midiNote: 45, name: "Low Tom (A2)", group: "Tom" },
  { midiNote: 47, name: "Low-Mid Tom (B2)", group: "Tom" },
  { midiNote: 48, name: "Hi-Mid Tom (C3)", group: "Tom" },
  { midiNote: 50, name: "High Tom (D3)", group: "Tom" },
  { midiNote: 39, name: "Hand Clap (D#2)", group: "Percussion" },
  { midiNote: 54, name: "Tambourine (F#3)", group: "Percussion" },
  { midiNote: 56, name: "Cowbell (G#3)", group: "Percussion" },
  { midiNote: 58, name: "Vibraslap (A#3)", group: "Percussion" },
  { midiNote: 60, name: "Hi Bongo (C4)", group: "Latin" },
  { midiNote: 61, name: "Low Bongo (C#4)", group: "Latin" },
  { midiNote: 62, name: "Mute Hi Conga (D4)", group: "Latin" },
  { midiNote: 63, name: "Open Hi Conga (D#4)", group: "Latin" },
  { midiNote: 64, name: "Low Conga (E4)", group: "Latin" },
  { midiNote: 65, name: "High Timbale (F4)", group: "Latin" },
  { midiNote: 66, name: "Low Timbale (F#4)", group: "Latin" },
  { midiNote: 67, name: "High Agogo (G4)", group: "Latin" },
  { midiNote: 68, name: "Low Agogo (G#4)", group: "Latin" },
  { midiNote: 69, name: "Cabasa (A4)", group: "Latin" },
  { midiNote: 70, name: "Maracas (A#4)", group: "Latin" },
  { midiNote: 71, name: "Short Whistle (B4)", group: "Percussion" },
  { midiNote: 72, name: "Long Whistle (C5)", group: "Percussion" },
  { midiNote: 73, name: "Short Guiro (C#5)", group: "Latin" },
  { midiNote: 74, name: "Long Guiro (D5)", group: "Latin" },
  { midiNote: 75, name: "Claves (D#5)", group: "Latin" },
  { midiNote: 76, name: "Hi Wood Block (E5)", group: "Percussion" },
  { midiNote: 77, name: "Low Wood Block (F5)", group: "Percussion" },
  { midiNote: 78, name: "Mute Cuica (F#5)", group: "Latin" },
  { midiNote: 79, name: "Open Cuica (G5)", group: "Latin" },
  { midiNote: 80, name: "Mute Triangle (G#5)", group: "Percussion" },
  { midiNote: 81, name: "Open Triangle (A5)", group: "Percussion" },
  { midiNote: 82, name: "Shaker (A#5)", group: "Percussion" },
  { midiNote: 83, name: "Jingle Bell (B5)", group: "Percussion" },
  { midiNote: 84, name: "Bell Tree (C6)", group: "Percussion" },
  { midiNote: 85, name: "Castanets (C#6)", group: "Latin" },
  { midiNote: 86, name: "Mute Surdo (D6)", group: "Latin" },
  { midiNote: 87, name: "Open Surdo (D#6)", group: "Latin" },
  { midiNote: 27, name: "High Q (D#1)", group: "Electronic" },
  { midiNote: 28, name: "Slap (E1)", group: "Electronic" },
  { midiNote: 29, name: "Scratch Push (F1)", group: "Electronic" },
  { midiNote: 30, name: "Scratch Pull (F#1)", group: "Electronic" },
  { midiNote: 31, name: "Sticks (G1)", group: "Percussion" },
  { midiNote: 32, name: "Square Click (G#1)", group: "Electronic" },
  { midiNote: 33, name: "Metronome Click (A1)", group: "Percussion" },
  { midiNote: 34, name: "Metronome Bell (A#1)", group: "Percussion" }
];

function formatYamahaKeyName(midiNote) {
  const notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const n = Math.max(0, Math.min(127, Number(midiNote) || 60));
  const octave = Math.floor(n / 12) - 1;
  return `${notes[n % 12]}${octave}`;
}

function resolveYamahaDrumKit(bank = {}) {
  const msb = Number(bank?.msb ?? 127);
  const lsb = Number(bank?.lsb ?? 0);
  const program = Number(bank?.program ?? 1);

  const exact = YAMAHA_DRUM_KITS_BY_BANK.find(
    (k) => k.msb === msb && k.lsb === lsb && k.program === program
  );
  if (exact) return exact;

  const sameProgram = YAMAHA_DRUM_KITS_BY_BANK.find((k) => k.program === program);
  if (sameProgram) return { ...sameProgram, msb, lsb, program };

  let mode = "standard";
  let category = "Standard";
  let name = `Yamaha Kit (${msb}/${lsb}/${program})`;

  if (program === 25 || program === 26 || program === 28 || msb === 126) {
    mode = program === 26 ? "analog" : program === 28 ? "dance" : "electronic";
    category = "Electronic";
    name = `Yamaha Synth/Perc Kit (${program})`;
  } else if (program === 33 || program === 41) {
    mode = program === 41 ? "brush" : "jazz";
    category = "Jazz";
    name = program === 41 ? "Yamaha Brush Kit" : "Yamaha Jazz Kit";
  }

  return { msb, lsb, program, name, category, mode };
}

function get61KeyDrumTable(startKeyNote = 36, bank = { msb: 127, lsb: 0, program: 1 }) {
  const startNote = Math.max(0, Math.min(67, Number(startKeyNote) || 36));
  const kit = resolveYamahaDrumKit(bank);

  return Array.from({ length: 61 }, (_, idx) => {
    const keyNote = startNote + idx;
    const baseItem = YAMAHA_61_KEY_BASE_MAP[idx] || YAMAHA_61_KEY_BASE_MAP[idx % YAMAHA_61_KEY_BASE_MAP.length];
    const cleanDrumName = baseItem.name.replace(/\s*\([A-G]#?-?\d+\)$/, "");
    return {
      index: idx,
      keyNote,
      keyLabel: formatYamahaKeyName(keyNote),
      midiNote: baseItem.midiNote,
      drumName: cleanDrumName,
      group: baseItem.group,
      kitName: kit.name,
      bank: { msb: kit.msb, lsb: kit.lsb, program: kit.program }
    };
  });
}

const DEFAULT_STYLE_LIBRARY = [
  { id: "pop_ballad_8beat", name: "8-Beat Pop Ballad", category: "Pop & Ballad", tempo: 76, timeSignature: "4/4", drumProgram: 0, bassProgram: 32, chordProgram: 0, padProgram: 48, phraseProgram: 73, fillType: "snare_roll", energy: 0.42 },
  { id: "modern_pop_16beat", name: "16-Beat Modern Pop", category: "Pop & Ballad", tempo: 104, timeSignature: "4/4", drumProgram: 0, bassProgram: 33, chordProgram: 4, padProgram: 89, phraseProgram: 27, fillType: "hat_tom", energy: 0.68 },
  { id: "synth_pop_80s", name: "80s Synth Pop Groove", category: "Pop & Ballad", tempo: 118, timeSignature: "4/4", drumProgram: 25, bassProgram: 38, chordProgram: 5, padProgram: 50, phraseProgram: 81, fillType: "snare_roll", energy: 0.76 },
  { id: "euro_dance_club", name: "Euro Dance Club", category: "Dance & EDM", tempo: 128, timeSignature: "4/4", drumProgram: 25, bassProgram: 38, chordProgram: 81, padProgram: 90, phraseProgram: 80, fillType: "hat_tom", energy: 0.92 },
  { id: "house_deep_groove", name: "Deep House Groove", category: "Dance & EDM", tempo: 122, timeSignature: "4/4", drumProgram: 25, bassProgram: 34, chordProgram: 5, padProgram: 89, phraseProgram: 11, fillType: "hat_tom", energy: 0.78 },
  { id: "trance_anthem", name: "Trance Uplift Pulse", category: "Dance & EDM", tempo: 136, timeSignature: "4/4", drumProgram: 25, bassProgram: 39, chordProgram: 90, padProgram: 91, phraseProgram: 81, fillType: "snare_roll", energy: 0.95 },
  { id: "classic_rock_drive", name: "Classic Rock Drive", category: "Rock & Pop", tempo: 124, timeSignature: "4/4", drumProgram: 16, bassProgram: 34, chordProgram: 29, padProgram: 18, phraseProgram: 30, fillType: "tom_cascade", energy: 0.84 },
  { id: "power_rock_anthem", name: "Power Rock Anthem", category: "Rock & Pop", tempo: 132, timeSignature: "4/4", drumProgram: 16, bassProgram: 34, chordProgram: 30, padProgram: 48, phraseProgram: 29, fillType: "tom_cascade", energy: 0.9 },
  { id: "funk_slap_pocket", name: "Funk Slap Pocket", category: "R&B & Funk", tempo: 108, timeSignature: "4/4", drumProgram: 0, bassProgram: 36, chordProgram: 7, padProgram: 17, phraseProgram: 62, fillType: "hat_tom", energy: 0.8 },
  { id: "soul_motown_groove", name: "Soul & Motown Groove", category: "R&B & Funk", tempo: 98, timeSignature: "4/4", drumProgram: 8, bassProgram: 33, chordProgram: 4, padProgram: 61, phraseProgram: 66, fillType: "snare_roll", energy: 0.68 },
  { id: "smooth_jazz_swing", name: "Smooth Jazz Swing", category: "Jazz & Swing", tempo: 112, timeSignature: "4/4", drumProgram: 32, bassProgram: 32, chordProgram: 4, padProgram: 89, phraseProgram: 65, fillType: "hat_tom", energy: 0.56 },
  { id: "bossa_nova_rio", name: "Bossa Nova Rio", category: "Latin & World", tempo: 134, timeSignature: "4/4", drumProgram: 40, bassProgram: 32, chordProgram: 24, padProgram: 73, phraseProgram: 12, fillType: "hat_tom", energy: 0.54 },
  { id: "salsa_montuno", name: "Salsa Montuno", category: "Latin & World", tempo: 176, timeSignature: "4/4", drumProgram: 40, bassProgram: 35, chordProgram: 1, padProgram: 61, phraseProgram: 56, fillType: "tom_cascade", energy: 0.88 },
  { id: "cumbia_tropical", name: "Cumbia Tropical", category: "Latin & World", tempo: 96, timeSignature: "4/4", drumProgram: 40, bassProgram: 33, chordProgram: 21, padProgram: 61, phraseProgram: 56, fillType: "hat_tom", energy: 0.74 },
  { id: "reggaeton_dembow", name: "Reggaeton Dembow", category: "Latin & World", tempo: 94, timeSignature: "4/4", drumProgram: 25, bassProgram: 38, chordProgram: 89, padProgram: 95, phraseProgram: 82, fillType: "snare_roll", energy: 0.82 },
  { id: "country_train_beat", name: "Country Train Beat", category: "Country & Folk", tempo: 128, timeSignature: "4/4", drumProgram: 8, bassProgram: 32, chordProgram: 25, padProgram: 25, phraseProgram: 105, fillType: "snare_roll", energy: 0.7 },
  { id: "waltz_viennese", name: "Waltz 3/4 Classic", category: "Waltz & Ballad", tempo: 108, timeSignature: "3/4", drumProgram: 8, bassProgram: 32, chordProgram: 0, padProgram: 48, phraseProgram: 40, fillType: "tom_cascade", energy: 0.52 },
  { id: "cinematic_orchestral", name: "Cinematic Film Score", category: "Ballad & Film", tempo: 84, timeSignature: "4/4", drumProgram: 48, bassProgram: 43, chordProgram: 48, padProgram: 91, phraseProgram: 60, fillType: "tom_cascade", energy: 0.72 }
];

const SAMPLE_DRUM_KITS = {
  standard: {
    name: "Standard Kit",
    kick: { freqStart: 150, freqEnd: 42, decay: 0.22, gain: 0.95 },
    snare: { toneFreq: 185, noiseFreq: 1600, decay: 0.16, gain: 0.75 },
    hatClosed: { freq: 8500, decay: 0.045, gain: 0.35 },
    hatOpen: { freq: 7200, decay: 0.24, gain: 0.42 },
    tom: { freqStart: 190, freqEnd: 75, decay: 0.18, gain: 0.65 },
    perc: { freq: 680, decay: 0.09, gain: 0.45 }
  },
  electronic: {
    name: "Electronic 808/909",
    kick: { freqStart: 130, freqEnd: 35, decay: 0.38, gain: 1.05 },
    snare: { toneFreq: 210, noiseFreq: 2200, decay: 0.2, gain: 0.8 },
    hatClosed: { freq: 9800, decay: 0.035, gain: 0.38 },
    hatOpen: { freq: 8400, decay: 0.28, gain: 0.42 },
    tom: { freqStart: 240, freqEnd: 65, decay: 0.22, gain: 0.7 },
    perc: { freq: 920, decay: 0.11, gain: 0.5 }
  },
  jazz: {
    name: "Jazz Acoustic",
    kick: { freqStart: 120, freqEnd: 48, decay: 0.16, gain: 0.72 },
    snare: { toneFreq: 170, noiseFreq: 1350, decay: 0.12, gain: 0.55 },
    hatClosed: { freq: 7800, decay: 0.055, gain: 0.32 },
    hatOpen: { freq: 6600, decay: 0.32, gain: 0.38 },
    tom: { freqStart: 165, freqEnd: 82, decay: 0.16, gain: 0.52 },
    perc: { freq: 540, decay: 0.08, gain: 0.35 }
  },
  latin: {
    name: "Latin Percussion",
    kick: { freqStart: 145, freqEnd: 45, decay: 0.19, gain: 0.88 },
    snare: { toneFreq: 225, noiseFreq: 1900, decay: 0.13, gain: 0.68 },
    hatClosed: { freq: 8900, decay: 0.04, gain: 0.36 },
    hatOpen: { freq: 7500, decay: 0.2, gain: 0.38 },
    tom: { freqStart: 260, freqEnd: 110, decay: 0.15, gain: 0.68 },
    perc: { freq: 790, decay: 0.1, gain: 0.58 }
  }
};

const SAMPLE_PHRASE_LOOPS = {
  pop_arp: { name: "Pop Bright Arp", program: 80, steps: [0, 4, 7, 12, 7, 4, 7, 11] },
  funk_riff: { name: "Funk Clav Riff", program: 7, steps: [0, 0, 3, 5, 7, 5, 3, 2] },
  sax_hook: { name: "Sax Groove Hook", program: 65, steps: [0, 2, 4, 7, 9, 7, 4, 2] },
  pad_swell: { name: "Warm Pad Swell", program: 89, steps: [0, null, 7, null, 4, null, 9, null] },
  synth_lead: { name: "Dance Saw Lead", program: 81, steps: [12, 12, 7, 9, 12, 14, 12, 7] }
};

function getInstrumentInfo(program) {
  const p = Math.max(0, Math.min(127, Number(program) || 0));
  const entry = GM_XG_MAP[p] || { name: `GM Voice ${p + 1}`, family: "GM Voice", short: `Voice ${p + 1}` };
  return {
    program: p,
    gmNumber: p + 1,
    name: entry.name,
    family: entry.family,
    short: entry.short,
    label: `${String(p + 1).padStart(3, "0")} • ${entry.name}`
  };
}

if (typeof window !== "undefined") {
  window.GM_XG_MAP = GM_XG_MAP;
  window.YAMAHA_DRUM_KITS_BY_BANK = YAMAHA_DRUM_KITS_BY_BANK;
  window.YAMAHA_61_KEY_BASE_MAP = YAMAHA_61_KEY_BASE_MAP;
  window.formatYamahaKeyName = formatYamahaKeyName;
  window.resolveYamahaDrumKit = resolveYamahaDrumKit;
  window.get61KeyDrumTable = get61KeyDrumTable;
  window.DEFAULT_STYLE_LIBRARY = DEFAULT_STYLE_LIBRARY;
  window.SAMPLE_DRUM_KITS = SAMPLE_DRUM_KITS;
  window.SAMPLE_PHRASE_LOOPS = SAMPLE_PHRASE_LOOPS;
  window.getInstrumentInfo = getInstrumentInfo;
}
