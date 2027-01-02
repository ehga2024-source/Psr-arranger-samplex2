/* Ruta: js/workstation-sx-runtime.js */
(function () {
  "use strict";

  const TOTAL_PADS = 12;
  const TOTAL_KITS = 20;
  const DRUM_CHANNELS = new Set([9, 10]);
  const DEFAULT_PAD_NOTES = [36, 38, 42, 40, 39, 46, 45, 47, 56, 37, 51, 49];
  const SX_DB_NAME = "SamplingPadSX_DB";
  const SX_DB_VERSION = 1;
  const SX_STORE_PADS = "pads";

  function sanitizeDrumChannel(ch, fallback = 10) {
    const n = Number(ch);
    return DRUM_CHANNELS.has(n) ? n : fallback;
  }

  function clampSemitones(val) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(-12, Math.min(12, Math.round(n))) : 0;
  }

  function semitonesToRate(semi) {
    return Math.pow(2, clampSemitones(semi) / 12);
  }

  function base64ToArrayBuffer(b64) {
    if (!b64 || typeof b64 !== "string") return null;
    try {
      const clean = b64.includes(",") ? b64.split(",").pop() : b64;
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    } catch (_) {
      return null;
    }
  }

  function trimLeadingSilence(ctx, buffer, threshold = 0.005) {
    if (!ctx || !buffer) return buffer;
    const channels = buffer.numberOfChannels;
    const length = buffer.length;
    let startOffset = 0;
    for (let i = 0; i < length; i++) {
      let maxSample = 0;
      for (let c = 0; c < channels; c++) {
        const v = Math.abs(buffer.getChannelData(c)[i]);
        if (v > maxSample) maxSample = v;
      }
      if (maxSample > threshold) {
        startOffset = Math.max(0, i - 16);
        break;
      }
    }
    if (startOffset === 0 || startOffset >= length - 100) return buffer;
    const trimmed = ctx.createBuffer(channels, length - startOffset, buffer.sampleRate);
    for (let c = 0; c < channels; c++) {
      trimmed.copyToChannel(buffer.getChannelData(c).subarray(startOffset), c);
    }
    return trimmed;
  }

  function openSxDB() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      try {
        const req = indexedDB.open(SX_DB_NAME, SX_DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(SX_STORE_PADS)) {
            db.createObjectStore(SX_STORE_PADS, { keyPath: "id" });
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  class WorkstationSxRuntime {
    constructor(audioEngine = null) {
      this.audioEngine = audioEngine;
      this.enabled = false;
      this.activeChannel = 10;
      this.currentKit = 1;
      this.masterVolume = 0.95;
      this.db = null;
      this._outGain = null;
      this._outCtx = null;
      this._decodingPadIndices = new Set();

      this.pads = Array.from({ length: TOTAL_PADS }, (_, i) => ({
        index: i,
        pad: i + 1,
        padIndex: i + 1,
        channel: 10,
        note: DEFAULT_PAD_NOTES[i],
        name: `PAD ${i + 1}`,
        label: `PAD ${i + 1}`,
        volume: 1.0,
        sourceType: "empty",
        buffer: null,
        rawArrayBuffer: null,
        fileName: "",
        loaded: false,
        loop: false,
        pitchSemitones: 0,
        pitch: 1.0,
        activeSources: []
      }));

      this._hydratedPromise = this._initDB();
    }

    async _initDB() {
      this.db = await openSxDB();
      if (this.db) {
        await this.loadKit(this.currentKit);
      }
    }

    isDrumChannel(ch) {
      return DRUM_CHANNELS.has(Number(ch));
    }

    isEnabled(ch = null) {
      if (!this.enabled) return false;
      if (ch === null || ch === undefined) return true;
      return this.isDrumChannel(ch);
    }

    setEnabled(val, ch = 10) {
      this.enabled = Boolean(val);
      if (this.isDrumChannel(ch)) this.activeChannel = Number(ch);
      if (!this.enabled) this.stopAllVoices();
    }

    setMasterVolume(vol) {
      const v = Number(vol);
      if (!Number.isFinite(v)) return;
      this.masterVolume = Math.max(0, Math.min(1.5, v));
      if (this._outGain && this.audioEngine?.ctx) {
        this._outGain.gain.setValueAtTime(this.masterVolume, this.audioEngine.ctx.currentTime);
      }
    }

    _ensureOutputBus(ctx, destNode) {
      if (!ctx || !destNode) return null;
      if (this._outGain && this._outCtx === ctx) return this._outGain;
      const g = ctx.createGain();
      g.gain.setValueAtTime(this.masterVolume, ctx.currentTime);
      g.connect(destNode);
      this._outGain = g;
      this._outCtx = ctx;
      return g;
    }

    stopPad(idx) {
      const pad = this.pads[idx];
      if (!pad) return;
      for (const s of pad.activeSources) {
        try { s.stop(); } catch (_) {}
        try { s.disconnect(); } catch (_) {}
      }
      pad.activeSources = [];
    }

    stopAllVoices() {
      for (let i = 0; i < this.pads.length; i++) {
        this.stopPad(i);
      }
    }

    async loadKit(kit) {
      const kitNum = Math.max(1, Math.min(TOTAL_KITS, Number(kit) || 1));
      this.currentKit = kitNum;
      this.stopAllVoices();

      this.pads.forEach((p, i) => {
        p.channel = 10;
        p.note = DEFAULT_PAD_NOTES[i];
        p.name = `PAD ${i + 1}`;
        p.label = p.name;
        p.volume = 1.0;
        p.sourceType = "empty";
        p.buffer = null;
        p.rawArrayBuffer = null;
        p.fileName = "";
        p.loaded = false;
        p.loop = false;
        p.pitchSemitones = 0;
        p.pitch = 1.0;
      });

      const db = this.db || await openSxDB();
      if (!db) return;
      this.db = db;

      const rows = await new Promise((resolve) => {
        try {
          const tx = db.transaction(SX_STORE_PADS, "readonly");
          const req = tx.objectStore(SX_STORE_PADS).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve([]);
        } catch (_) {
          resolve([]);
        }
      });

      const ctx = this.audioEngine?.ctx || null;
      const kitRows = rows.filter((r) => Number(r?.kit) === kitNum);

      for (const item of kitRows) {
        const idx = Number(item?.padIndex);
        const p = this.pads[idx];
        if (!p) continue;
        p.channel = sanitizeDrumChannel(item.channel, 10);
        if (Number.isFinite(Number(item.note))) p.note = Number(item.note);
        const cleanName = String(item.name || item.label || p.name);
        p.name = cleanName;
        p.label = cleanName;
        p.volume = Number.isFinite(Number(item.volume)) ? Number(item.volume) : 1.0;
        p.loop = Boolean(item.loop);
        p.pitchSemitones = clampSemitones(item.pitchSemitones ?? 0);
        p.pitch = semitonesToRate(p.pitchSemitones);
        p.fileName = String(item.fileName || "");

        if (item.rawArrayBuffer) {
          p.rawArrayBuffer = item.rawArrayBuffer;
          p.sourceType = "custom";
          p.loaded = true;
          if (ctx) {
            try {
              const dec = await ctx.decodeAudioData(item.rawArrayBuffer.slice(0));
              p.buffer = trimLeadingSilence(ctx, dec);
            } catch (_) {}
          }
        }
      }
    }

    async restoreKitsFromEntries(entries = [], opts = {}) {
      if (!Array.isArray(entries) || !entries.length) return 0;
      const db = this.db || await openSxDB();
      if (!db) return 0;
      this.db = db;

      const count = await new Promise((resolve) => {
        try {
          const tx = db.transaction(SX_STORE_PADS, "readwrite");
          const store = tx.objectStore(SX_STORE_PADS);
          let written = 0;
          for (const entry of entries) {
            const kit = Math.max(1, Math.min(TOTAL_KITS, Number(entry?.kit) || 1));
            const padIndex = Math.max(0, Math.min(TOTAL_PADS - 1, Number(entry?.padIndex) || 0));
            const pitchSemitones = clampSemitones(entry?.pitchSemitones ?? 0);
            store.put({
              id: `${kit}-${padIndex}`,
              kit,
              padIndex,
              channel: sanitizeDrumChannel(entry?.channel, 10),
              note: Number.isFinite(Number(entry?.note)) ? Number(entry.note) : DEFAULT_PAD_NOTES[padIndex],
              name: String(entry?.name || entry?.label || `PAD ${padIndex + 1}`),
              fileName: String(entry?.fileName || ""),
              volume: Number.isFinite(Number(entry?.volume)) ? Number(entry.volume) : 1.0,
              sourceType: entry?.rawArrayBuffer ? "custom" : "empty",
              rawArrayBuffer: entry?.rawArrayBuffer || null,
              loop: Boolean(entry?.loop),
              pitchSemitones,
              pitch: semitonesToRate(pitchSemitones)
            });
            written++;
          }
          tx.oncomplete = () => resolve(written);
          tx.onerror = () => resolve(0);
        } catch (_) {
          resolve(0);
        }
      });

      if (opts?.reloadCurrent !== false) {
        await this.loadKit(this.currentKit);
      }
      return count;
    }

    async importKitPackage(pkg, { targetKit = null, loadAfter = true } = {}) {
      if (!pkg || typeof pkg !== "object" || !Array.isArray(pkg.pads)) return 0;
      const destKit = Math.max(
        1,
        Math.min(TOTAL_KITS, Number(targetKit ?? pkg.kitId ?? this.currentKit) || 1)
      );
      const entries = pkg.pads.map((item, idx) => ({
        kit: destKit,
        padIndex: Math.max(0, Math.min(TOTAL_PADS - 1, Number(item?.padIndex ?? idx) || 0)),
        channel: item?.channel,
        note: item?.note,
        name: item?.name ?? item?.label,
        fileName: item?.fileName,
        volume: item?.volume,
        loop: item?.loop,
        pitchSemitones: item?.pitchSemitones,
        rawArrayBuffer: item?.rawArrayBuffer || base64ToArrayBuffer(item?.audioBase64)
      }));

      const written = await this.restoreKitsFromEntries(entries, { reloadCurrent: false });
      if (loadAfter) {
        await this.loadKit(destKit);
      }
      return written;
    }

    applyState(rawState = {}) {
      if (!rawState || typeof rawState !== "object") return;
      if (rawState.enabled !== undefined) this.enabled = Boolean(rawState.enabled);
      this.activeChannel = sanitizeDrumChannel(rawState.activeChannel, this.activeChannel);
      if (rawState.currentKit) {
        this.currentKit = Math.max(1, Math.min(TOTAL_KITS, Number(rawState.currentKit) || 1));
      }
      const incoming = Array.isArray(rawState.pads) ? rawState.pads : [];
      this.pads.forEach((p, i) => {
        const snap = incoming[i];
        if (!snap) return;
        p.channel = sanitizeDrumChannel(snap.channel, p.channel);
        if (Number.isFinite(Number(snap.note))) p.note = Number(snap.note);
        if (snap.name || snap.label) {
          const clean = String(snap.name || snap.label);
          p.name = clean;
          p.label = clean;
        }
        if (Number.isFinite(Number(snap.volume))) p.volume = Number(snap.volume);
        p.loop = Boolean(snap.loop);
        p.pitchSemitones = clampSemitones(snap.pitchSemitones ?? 0);
        p.pitch = semitonesToRate(p.pitchSemitones);
      });
    }

    async _decodePadBuffer(pad) {
      if (!pad || pad.buffer || !pad.rawArrayBuffer) return pad?.buffer || null;
      if (this._decodingPadIndices.has(pad.index)) return null;
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx) return null;
      if (ctx.state === "suspended") {
        try { await ctx.resume(); } catch (_) {}
      }
      this._decodingPadIndices.add(pad.index);
      try {
        const dec = await ctx.decodeAudioData(pad.rawArrayBuffer.slice(0));
        pad.buffer = trimLeadingSilence(ctx, dec);
        return pad.buffer;
      } catch (_) {
        return null;
      } finally {
        this._decodingPadIndices.delete(pad.index);
      }
    }

    _resolvePadForNote(note, channel) {
      const n = Number(note);
      const ch = sanitizeDrumChannel(channel, this.activeChannel);

      // 1. Coincidencia exacta por nota y canal del pad cargado
      let pad = this.pads.find(
        (p) => p && (p.buffer || p.rawArrayBuffer) && Number(p.note) === n && sanitizeDrumChannel(p.channel, 10) === ch
      );
      if (pad) return pad;

      // 2. Coincidencia por nota sin importar canal (por si el kit cambió de CH9/CH10)
      pad = this.pads.find(
        (p) => p && (p.buffer || p.rawArrayBuffer) && Number(p.note) === n
      );
      if (pad) return pad;

      // 3. Fallback GM por índice de nota por defecto
      const defIdx = DEFAULT_PAD_NOTES.indexOf(n);
      if (defIdx >= 0 && (this.pads[defIdx]?.buffer || this.pads[defIdx]?.rawArrayBuffer)) {
        return this.pads[defIdx];
      }

      return null;
    }

    _startBufferOnPad(pad, buffer, velocity = 100, destNode = null) {
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx || !buffer) return false;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      if (pad.loop && pad.activeSources.length > 0) {
        this.stopPad(pad.index);
        return true;
      }

      const targetDest = destNode || this.audioEngine?.drumsGain || this.audioEngine?.masterGain || ctx.destination;
      const bus = this._ensureOutputBus(ctx, targetDest);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = Boolean(pad.loop);
      src.playbackRate.setValueAtTime(semitonesToRate(pad.pitchSemitones), ctx.currentTime);

      const velScale = Math.max(
        0.02,
        Math.min(1.5, ((Number(velocity) || 100) / 127) * (pad.volume ?? 1.0))
      );
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(velScale, ctx.currentTime);

      src.connect(gain);
      gain.connect(bus);
      src.start(0);

      pad.activeSources.push(src);
      src.onended = () => {
        pad.activeSources = pad.activeSources.filter((x) => x !== src);
        try { src.disconnect(); gain.disconnect(); } catch (_) {}
      };
      return true;
    }

    playDrumNote(note, velocity = 100, channel = 10, destNode = null) {
      const ch = sanitizeDrumChannel(channel, this.activeChannel);
      if (!this.isEnabled(ch)) return false;

      const pad = this._resolvePadForNote(note, ch);
      if (!pad) return false;

      if (pad.buffer) {
        return this._startBufferOnPad(pad, pad.buffer, velocity, destNode);
      }

      if (pad.rawArrayBuffer) {
        void this._decodePadBuffer(pad).then((buf) => {
          if (buf && this.isEnabled(ch)) {
            this._startBufferOnPad(pad, buf, velocity, destNode);
          }
        });
        return true;
      }

      return false;
    }
  }

  window.WorkstationSxRuntime = WorkstationSxRuntime;
})();
