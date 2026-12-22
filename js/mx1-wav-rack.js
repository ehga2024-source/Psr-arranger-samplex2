(function () {
  "use strict";

  const DB_NAME = "MX1WavRackDB";
  const DB_VERSION = 2;
  const STORE_WAVS = "wavBlobs";
  const META_KEY = "MX1WavRackMeta_v2";
  const DEFAULT_PACK_SCOPE = "__default__";

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function openWavDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_WAVS)) {
          db.createObjectStore(STORE_WAVS, { keyPath: "recordKey" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo MX1WavRackDB"));
    });
  }

  function idbOp(mode, fn) {
    return openWavDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_WAVS, mode);
          const store = tx.objectStore(STORE_WAVS);
          const req = fn(store);
          tx.oncomplete = () => resolve(req ? req.result : true);
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  function makeDefaultParams() {
    return {
      enabled: true,
      name: "",
      startPct: 0,
      endPct: 100,
      eqLow: 0,
      eqMid: 0,
      eqHigh: 0,
      attack: 0.006,
      release: 0.14,
      delay: 0,
      delayTime: 0.28,
      delayFeedback: 0.35,
      reverb: 0,
      echo: 0,
      bassDrive: 0,
      bassSub: 0,
      bassComp: 0.35,
      gtrDrive: 0,
      gtrTone: 0,
      gtrChorus: 0
    };
  }

  function makeDistortionCurve(amount = 0) {
    const k = Math.max(0, Math.min(1, amount)) * 80;
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = k === 0 ? x : ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  function createImpulseBuffer(ctx, seconds = 1.6, decay = 2.4) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  function audioBufferToWavBlob(audioBuffer) {
    if (!audioBuffer || typeof audioBuffer.getChannelData !== "function") return null;
    const numChannels = audioBuffer.numberOfChannels || 1;
    const sampleRate = audioBuffer.sampleRate || 44100;
    const length = audioBuffer.length || 0;
    const blockAlign = numChannels * 2;
    const dataSize = length * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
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

    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const s = Math.max(-1, Math.min(1, audioBuffer.getChannelData(ch)[i] || 0));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  function parseKey(key) {
    const str = String(key || "");
    const drumMatch = /^drum:(\d+):(-?\d+)$/.exec(str);
    if (drumMatch) return { channel: Number(drumMatch[1]), note: Number(drumMatch[2]) };
    const chMatch = /^ch:(\d+)$/.exec(str);
    if (chMatch) return { channel: Number(chMatch[1]), note: null };
    return null;
  }

  class MX1WavRack {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.buffers = new Map();
      this.rawBlobs = new Map();
      this.keyOwners = new Map();
      this.activeSources = new Set();
      this.activePackId = null;
      this.metaByPack = {};
      this.meta = {};
      this._reverbImpulse = null;
      this._decodingKeys = new Set();
      this._loadMeta();
      this._readyPromise = this._hydrateBuffersFromIdb();
    }

    static keyFor(ch, note = null) {
      const c = Number(ch);
      if (c === 10 || c === 9) return `drum:${c}:${Number(note)}`;
      return `ch:${c}`;
    }

    _scope(packId = this.activePackId) {
      return packId ? String(packId) : DEFAULT_PACK_SCOPE;
    }

    _recordKey(packId, key) {
      return `${this._scope(packId)}::${key}`;
    }

    _syncActiveMetaRef() {
      const scope = this._scope(this.activePackId);
      if (!this.metaByPack[scope] || typeof this.metaByPack[scope] !== "object") {
        this.metaByPack[scope] = {};
      }
      this.meta = this.metaByPack[scope];
    }

    _loadMeta() {
      try {
        const raw = window.localStorage?.getItem(META_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) || {};
          this.activePackId = parsed._activePackId || null;
          if (parsed._keyOwners && typeof parsed._keyOwners === "object") {
            this.keyOwners = new Map(Object.entries(parsed._keyOwners));
          }
          if (parsed._metaByPack && typeof parsed._metaByPack === "object") {
            this.metaByPack = parsed._metaByPack;
          } else {
            const copy = { ...parsed };
            delete copy._activePackId;
            delete copy._keyOwners;
            delete copy._metaByPack;
            this.metaByPack = { [this._scope(this.activePackId)]: copy };
          }
        }
      } catch (_) {
        this.metaByPack = {};
      }
      this._syncActiveMetaRef();
    }

    _saveMeta() {
      try {
        this._syncActiveMetaRef();
        const payload = {
          _activePackId: this.activePackId || null,
          _keyOwners: Object.fromEntries(this.keyOwners.entries()),
          _metaByPack: this.metaByPack
        };
        window.localStorage?.setItem(META_KEY, JSON.stringify(payload));
      } catch (_) {}
    }

    clearMemoryRack({ keepMetaParams = false, persistMeta = false } = {}) {
      this.stopAll();
      this.buffers.clear();
      this.rawBlobs.clear();
      this.keyOwners.clear();
      this._decodingKeys.clear();
      const prevScope = this._scope(this.activePackId);
      this.activePackId = null;
      if (!keepMetaParams) {
        delete this.metaByPack[prevScope];
        this.meta = {};
      }
      this._syncActiveMetaRef();
      if (persistMeta) this._saveMeta();
    }

    setActivePack(packId = null) {
      const nextId = packId || null;
      if (this.activePackId !== nextId) {
        this.stopAll();
        this.buffers.clear();
        this.rawBlobs.clear();
        this._decodingKeys.clear();
      }
      this.activePackId = nextId;
      this._syncActiveMetaRef();
      this._saveMeta();
      void this._hydrateBuffersFromIdb(nextId);
    }

    stopAll() {
      for (const src of Array.from(this.activeSources)) {
        try {
          src.stop();
        } catch (_) {}
      }
      this.activeSources.clear();
    }

    async _decodeKeyFromRaw(key, ctx) {
      if (!key || !ctx || typeof ctx.decodeAudioData !== "function") return null;
      if (this.buffers.has(key)) return this.buffers.get(key);
      if (this._decodingKeys.has(key)) return null;
      const raw = this.rawBlobs.get(key);
      if (!raw?.arrayBuffer) return null;

      this._decodingKeys.add(key);
      try {
        const decoded = await ctx.decodeAudioData(raw.arrayBuffer.slice(0));
        if (decoded) this.buffers.set(key, decoded);
        return decoded;
      } catch (_) {
        return null;
      } finally {
        this._decodingKeys.delete(key);
      }
    }

    async ensureReady() {
      if (this._readyPromise) await this._readyPromise.catch(() => {});
      await this.hydratePendingBuffers().catch(() => {});
    }

    async hydratePendingBuffers() {
      const ctx = this.audio?.ensureContext?.(false);
      if (!ctx) return;
      for (const key of this.rawBlobs.keys()) {
        if (!this.buffers.has(key)) await this._decodeKeyFromRaw(key, ctx);
      }
    }

    async _hydrateBuffersFromIdb(targetPackId = this.activePackId) {
      try {
        const rows = await idbOp("readonly", (s) => s.getAll());
        if (!Array.isArray(rows)) return;
        const ctx = this.audio?.ensureContext?.(false);
        const targetScope = this._scope(targetPackId);

        for (const row of rows) {
          if (!row?.key || !row?.arrayBuffer) continue;
          const ownerId = row.packId || null;
          const rowScope = this._scope(ownerId);
          if (rowScope !== targetScope) continue;

          const bufCopy = row.arrayBuffer.slice(0);
          this.rawBlobs.set(row.key, {
            key: row.key,
            packId: ownerId,
            name: row.name || `${row.key}.wav`,
            mime: row.mime || "audio/wav",
            arrayBuffer: bufCopy
          });
          if (ownerId) this.keyOwners.set(this._recordKey(ownerId, row.key), ownerId);

          if (ctx) {
            await this._decodeKeyFromRaw(row.key, ctx);
          }
        }
      } catch (_) {}
    }

    getParams(ch, note = null, packId = this.activePackId) {
      const key = MX1WavRack.keyFor(ch, note);
      const scope = this._scope(packId);
      if (!this.metaByPack[scope]) this.metaByPack[scope] = {};
      if (!this.metaByPack[scope][key]) this.metaByPack[scope][key] = makeDefaultParams();
      if (scope === this._scope(this.activePackId)) this.meta = this.metaByPack[scope];
      return this.metaByPack[scope][key];
    }

    updateParams(ch, note, patch = {}, packId = this.activePackId) {
      const key = MX1WavRack.keyFor(ch, note);
      const scope = this._scope(packId);
      const cur = this.getParams(ch, note, packId);
      const next = { ...cur, ...patch };

      next.startPct = clamp(next.startPct, 0, 95, 0);
      next.endPct = clamp(next.endPct, Math.max(next.startPct + 2, 2), 100, 100);
      next.eqLow = clamp(next.eqLow, -12, 12, 0);
      next.eqMid = clamp(next.eqMid, -12, 12, 0);
      next.eqHigh = clamp(next.eqHigh, -12, 12, 0);

      next.attack = clamp(next.attack, 0, 0.4, 0.006);
      next.release = clamp(next.release, 0.01, 1.5, 0.14);
      next.delay = clamp(next.delay, 0, 1, 0);
      next.delayTime = clamp(next.delayTime, 0.05, 0.9, 0.28);
      next.delayFeedback = clamp(next.delayFeedback, 0, 0.85, 0.35);
      next.reverb = clamp(next.reverb, 0, 1, 0);
      next.echo = clamp(next.echo, 0, 1, 0);

      next.bassDrive = clamp(next.bassDrive, 0, 1, 0);
      next.bassSub = clamp(next.bassSub, 0, 12, 0);
      next.bassComp = clamp(next.bassComp, 0, 1, 0.35);
      next.gtrDrive = clamp(next.gtrDrive, 0, 1, 0);
      next.gtrTone = clamp(next.gtrTone, -12, 12, 0);
      next.gtrChorus = clamp(next.gtrChorus, 0, 1, 0);

      this.metaByPack[scope][key] = next;
      if (scope === this._scope(this.activePackId)) this.meta = this.metaByPack[scope];
      this._saveMeta();
      return next;
    }

    hasWav(ch, note = null) {
      const key = MX1WavRack.keyFor(ch, note);
      if (!this.buffers.has(key) && !this.rawBlobs.has(key)) return false;
      const rawEntry = this.rawBlobs.get(key);
      const ownerId = rawEntry?.packId || null;
      if (this.activePackId && ownerId && ownerId !== this.activePackId) return false;
      return true;
    }

    async loadWavFile(ch, note, file, packId = null) {
      if (!file) return false;
      const arrBuf = await file.arrayBuffer();
      const key = MX1WavRack.keyFor(ch, note);
      const mime = file.type || "audio/wav";
      const ownerId = packId || this.activePackId || null;
      const recordKey = this._recordKey(ownerId, key);

      if (this._scope(ownerId) === this._scope(this.activePackId)) {
        this.rawBlobs.set(key, {
          key,
          packId: ownerId,
          name: file.name || `${key}.wav`,
          mime,
          arrayBuffer: arrBuf.slice(0)
        });
        const ctx = this.audio?.ensureContext?.(false);
        if (ctx) {
          await this._decodeKeyFromRaw(key, ctx);
        }
      }

      if (ownerId) this.keyOwners.set(recordKey, ownerId);
      this.updateParams(ch, note, { name: file.name, startPct: 0, endPct: 100, enabled: true }, ownerId);

      await idbOp("readwrite", (s) =>
        s.put({
          recordKey,
          key,
          packId: ownerId,
          name: file.name,
          mime,
          arrayBuffer: arrBuf
        })
      ).catch(() => {});
      return true;
    }

    async clearWav(ch, note = null, packId = this.activePackId) {
      const key = MX1WavRack.keyFor(ch, note);
      const scope = this._scope(packId);
      const recordKey = this._recordKey(packId, key);
      if (scope === this._scope(this.activePackId)) {
        this.buffers.delete(key);
        this.rawBlobs.delete(key);
      }
      this.keyOwners.delete(recordKey);
      if (this.metaByPack[scope]?.[key]) {
        this.metaByPack[scope][key].name = "";
        this._saveMeta();
      }
      await idbOp("readwrite", (s) => s.delete(recordKey)).catch(() => {});
    }

    async exportAssets() {
      await this.ensureReady();
      const assets = [];
      const activeScope = this._scope(this.activePackId);

      for (const [key, rawEntry] of this.rawBlobs.entries()) {
        const ownerId = rawEntry?.packId || null;
        if (this._scope(ownerId) !== activeScope) continue;

        const parsed = parseKey(key);
        if (!parsed) continue;

        const params = this.getParams(parsed.channel, parsed.note, ownerId);
        let blob = null;
        const mime = rawEntry?.mime || "audio/wav";
        const name = rawEntry?.name || params.name || `${key}.wav`;

        if (rawEntry?.arrayBuffer) {
          blob = new Blob([rawEntry.arrayBuffer], { type: mime });
        } else if (this.buffers.has(key)) {
          blob = audioBufferToWavBlob(this.buffers.get(key));
        }
        if (!blob || blob.size === 0) continue;

        assets.push({
          channel: parsed.channel,
          note: parsed.note,
          packId: ownerId,
          name,
          mime,
          blob,
          params
        });
      }

      return assets;
    }

    _getReverbImpulse(ctx) {
      if (!this._reverbImpulse || this._reverbImpulse.sampleRate !== ctx.sampleRate) {
        this._reverbImpulse = createImpulseBuffer(ctx, 1.7, 2.3);
      }
      return this._reverbImpulse;
    }

    play({ channel, note = 60, velocity = 100, durSec = 0.5, rootNote = 60, bus = "lead", pitchBend = 0 }) {
      const ch = Number(channel);
      const isDrum = ch === 10 || ch === 9;
      const key = MX1WavRack.keyFor(ch, isDrum ? note : null);

      const rawEntry = this.rawBlobs.get(key);
      const ownerId = rawEntry?.packId || null;
      if (this.activePackId && ownerId && ownerId !== this.activePackId) {
        return false;
      }

      const buffer = this.buffers.get(key);
      const ctx = this.audio?.ensureContext?.(true);
      if (!ctx) return false;

      if (!buffer) {
        if (this.rawBlobs.has(key)) {
          void this._decodeKeyFromRaw(key, ctx);
        }
        return false;
      }

      const p = this.getParams(ch, isDrum ? note : null);
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;

      if (!isDrum) {
        const semiDiff = Number(note) - Number(rootNote) + Number(pitchBend || 0);
        src.playbackRate.setValueAtTime(Math.pow(2, semiDiff / 12), now);
      }

      const startSec = (p.startPct / 100) * buffer.duration;
      const endSec = Math.max(startSec + 0.02, (p.endPct / 100) * buffer.duration);
      const sliceDur = endSec - startSec;
      const playDur = isDrum ? sliceDur : Math.min(sliceDur, Math.max(0.06, durSec + p.release));

      let node = src;

      if (p.enabled) {
        const low = ctx.createBiquadFilter();
        low.type = "lowshelf";
        low.frequency.value = 120;
        low.gain.value = p.eqLow + (ch === 11 ? p.bassSub : 0);

        const mid = ctx.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.value = ch === 11 ? 600 : ch === 12 ? 1200 : 1000;
        mid.Q.value = 1.0;
        mid.gain.value = p.eqMid;

        const high = ctx.createBiquadFilter();
        high.type = "highshelf";
        high.frequency.value = 4800;
        high.gain.value = p.eqHigh + (ch === 12 ? p.gtrTone : 0);

        node.connect(low);
        low.connect(mid);
        mid.connect(high);
        node = high;

        if (ch === 11 && p.bassDrive > 0.01) {
          const shaper = ctx.createWaveShaper();
          shaper.curve = makeDistortionCurve(p.bassDrive * 0.6);
          node.connect(shaper);
          node = shaper;
        }
        if (ch === 11 && p.bassComp > 0.05) {
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -10 - p.bassComp * 24;
          comp.ratio.value = 2 + p.bassComp * 6;
          node.connect(comp);
          node = comp;
        }
        if (ch === 12 && p.gtrDrive > 0.01) {
          const shaper = ctx.createWaveShaper();
          shaper.curve = makeDistortionCurve(p.gtrDrive);
          node.connect(shaper);
          node = shaper;
        }
      }

      const env = ctx.createGain();
      const velNorm = clamp(Number(velocity) / 127, 0.02, 1.5, 0.8);
      const atk = p.enabled ? Math.min(p.attack, playDur * 0.45) : 0.005;
      const rel = p.enabled ? Math.min(p.release, playDur * 0.7) : 0.04;
      const sustainEnd = Math.max(atk + 0.01, playDur - rel);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(velNorm, now + atk);
      env.gain.setValueAtTime(velNorm, now + sustainEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, now + playDur);

      node.connect(env);
      const dest = this.audio?._resolveBusDest?.(bus, ctx) || this.audio?._resolveBusGain?.(bus) || ctx.destination;
      env.connect(dest);

      if (p.enabled && p.delay > 0.01) {
        const dNode = ctx.createDelay(1.2);
        dNode.delayTime.setValueAtTime(p.delayTime, now);
        const fb = ctx.createGain();
        fb.gain.setValueAtTime(p.delayFeedback, now);
        const dMix = ctx.createGain();
        dMix.gain.setValueAtTime(p.delay * 0.65, now);
        env.connect(dNode);
        dNode.connect(fb);
        fb.connect(dNode);
        dNode.connect(dMix);
        dMix.connect(dest);
      }

      if (p.enabled && p.echo > 0.01) {
        [0.16, 0.32, 0.48].forEach((t, idx) => {
          const eDelay = ctx.createDelay(1.0);
          eDelay.delayTime.setValueAtTime(t, now);
          const eGain = ctx.createGain();
          eGain.gain.setValueAtTime(p.echo * Math.pow(0.55, idx + 1), now);
          env.connect(eDelay);
          eDelay.connect(eGain);
          eGain.connect(dest);
        });
      }

      if (p.enabled && p.reverb > 0.01) {
        const conv = ctx.createConvolver();
        conv.buffer = this._getReverbImpulse(ctx);
        const rMix = ctx.createGain();
        rMix.gain.setValueAtTime(p.reverb * 0.6, now);
        env.connect(conv);
        conv.connect(rMix);
        rMix.connect(dest);
      }

      this.activeSources.add(src);
      src.onended = () => {
        this.activeSources.delete(src);
        try {
          src.disconnect();
          env.disconnect();
        } catch (_) {}
      };

      src.start(now, startSec, playDur);
      return true;
    }
  }

  window.MX1WavRack = MX1WavRack;
})();
