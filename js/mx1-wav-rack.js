/* Ruta: js/mx1-wav-rack.js */
(function () {
  "use strict";

  const DB_NAME = "MX1WavRackDB";
  const DB_VERSION = 1;
  const STORE_WAVS = "wavBlobs";
  const META_KEY = "MX1WavRackMeta_v3";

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
          db.createObjectStore(STORE_WAVS, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbOp(mode, fn) {
    return openWavDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_WAVS, mode);
      const store = tx.objectStore(STORE_WAVS);
      const req = fn(store);
      tx.oncomplete = () => resolve(req ? req.result : true);
      tx.onerror = () => reject(tx.error);
    }));
  }

  function makeDefaultParams() {
    return {
      enabled: true,
      name: "",
      rootNote: 60,
      fineTuneCents: 0,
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
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  function parseScopedKey(key) {
    const str = String(key || "");
    const m = /^(?:style:([^:]+):)?(drum:(\d+):(-?\d+)|ch:(\d+))$/.exec(str);
    if (!m) return null;
    const scope = m[1] || "global";
    if (m[3] !== undefined) {
      return { scope, channel: Number(m[3]), note: Number(m[4]), slotKey: m[2] };
    }
    return { scope, channel: Number(m[5]), note: null, slotKey: m[2] };
  }

  class MX1WavRack {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.engine = audioEngine;
      this.activeScope = "global";
      this.buffers = new Map();
      this.rawBlobs = new Map();
      this.meta = {};
      this._reverbImpulse = null;
      this._activeSources = new Set();
      this._decodingKeys = new Set();
      this._loadMeta();
      this._hydratedPromise = this._hydrateBuffersFromIdb();
    }

    setScope(scopeId = "global") {
      this.activeScope = String(scopeId || "global").trim() || "global";
    }

    static slotKeyFor(ch, note = null) {
      const c = Number(ch);
      if ((c === 10 || c === 9) && note !== null && note !== undefined && note !== "") {
        return `drum:${c}:${Number(note)}`;
      }
      return `ch:${c}`;
    }

    static keyFor(ch, note = null, scope = "global") {
      const s = String(scope || "global").trim() || "global";
      return `style:${s}:${MX1WavRack.slotKeyFor(ch, note)}`;
    }

    _resolveReadKey(ch, note = null, scope = this.activeScope) {
      const targetScope = String(scope || this.activeScope || "global").trim() || "global";
      const scoped = MX1WavRack.keyFor(ch, note, targetScope);
      if (this.buffers.has(scoped) || this.rawBlobs.has(scoped) || this.meta[scoped]) return scoped;
      if (targetScope !== "global") {
        const globalKey = MX1WavRack.keyFor(ch, note, "global");
        if (this.buffers.has(globalKey) || this.rawBlobs.has(globalKey) || this.meta[globalKey]) return globalKey;
      }
      const legacy = MX1WavRack.slotKeyFor(ch, note);
      if (this.buffers.has(legacy) || this.rawBlobs.has(legacy) || this.meta[legacy]) return legacy;
      return scoped;
    }

    _loadMeta() {
      try {
        const raw = window.localStorage?.getItem(META_KEY);
        if (raw) this.meta = JSON.parse(raw) || {};
      } catch (_) {
        this.meta = {};
      }
    }

    _saveMeta() {
      try {
        window.localStorage?.setItem(META_KEY, JSON.stringify(this.meta));
      } catch (_) {}
    }

    async _hydrateBuffersFromIdb() {
      try {
        const rows = await idbOp("readonly", (s) => s.getAll());
        if (!Array.isArray(rows)) return;
        const ctx = this.audio?.ensureContext?.(false);

        for (const row of rows) {
          if (!row?.key || !row?.arrayBuffer) continue;
          const bufCopy = row.arrayBuffer.slice(0);
          this.rawBlobs.set(row.key, {
            key: row.key,
            name: row.name || `${row.key}.wav`,
            mime: row.mime || "audio/wav",
            arrayBuffer: bufCopy
          });

          if (ctx) {
            try {
              const decoded = await ctx.decodeAudioData(row.arrayBuffer.slice(0));
              this.buffers.set(row.key, decoded);
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    async decodePendingBuffers(ctx = null) {
      const audioCtx = ctx || this.audio?.ensureContext?.(true) || this.audio?.ctx;
      if (!audioCtx) return 0;
      if (audioCtx.state === "suspended") {
        try { await audioCtx.resume(); } catch (_) {}
      }
      let decodedCount = 0;
      for (const [key, raw] of this.rawBlobs.entries()) {
        if (this.buffers.has(key) || !raw?.arrayBuffer || this._decodingKeys.has(key)) continue;
        this._decodingKeys.add(key);
        try {
          const decoded = await audioCtx.decodeAudioData(raw.arrayBuffer.slice(0));
          this.buffers.set(key, decoded);
          decodedCount++;
        } catch (_) {} finally {
          this._decodingKeys.delete(key);
        }
      }
      return decodedCount;
    }

    getParams(ch, note = null, scope = this.activeScope) {
      const key = this._resolveReadKey(ch, note, scope);
      if (!this.meta[key]) {
        const targetKey = MX1WavRack.keyFor(ch, note, scope || this.activeScope);
        this.meta[targetKey] = makeDefaultParams();
        return this.meta[targetKey];
      }
      return this.meta[key];
    }

    updateParams(ch, note, patch = {}, scope = this.activeScope) {
      const readKey = this._resolveReadKey(ch, note, scope);
      const writeKey = MX1WavRack.keyFor(ch, note, scope || this.activeScope);
      const cur = this.meta[readKey] || makeDefaultParams();
      const next = { ...cur, ...patch };

      next.rootNote = clamp(Math.round(Number(next.rootNote ?? 60)), 0, 127, 60);
      next.fineTuneCents = clamp(next.fineTuneCents, -200, 200, 0);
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

      this.meta[writeKey] = next;
      this._saveMeta();
      return next;
    }

    hasWav(ch, note = null, scope = this.activeScope) {
      const key = this._resolveReadKey(ch, note, scope);
      if (this.meta[key]?.enabled === false) return false;
      return this.buffers.has(key) || this.rawBlobs.has(key);
    }

    async loadWavFile(ch, note, file, opts = {}) {
      if (!file || !this.audio) return false;
      const scope = opts.scope || this.activeScope;
      const arrBuf = await file.arrayBuffer();
      const key = MX1WavRack.keyFor(ch, note, scope);
      const mime = file.type || "audio/wav";

      this.rawBlobs.set(key, {
        key,
        name: file.name || `${key}.wav`,
        mime,
        arrayBuffer: arrBuf.slice(0)
      });

      const ctx = this.audio.ensureContext(true);
      if (ctx) {
        try {
          const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
          this.buffers.set(key, decoded);
        } catch (_) {}
      }

      const preserved = opts.preserveParams && typeof opts.preserveParams === "object"
        ? { ...makeDefaultParams(), ...opts.preserveParams, name: file.name }
        : { name: file.name, startPct: 0, endPct: 100, enabled: true };

      this.meta[key] = { ...makeDefaultParams(), ...preserved };
      this._saveMeta();
      await idbOp("readwrite", (s) => s.put({
        key,
        name: file.name,
        mime,
        arrayBuffer: arrBuf
      })).catch(() => {});
      return true;
    }

    async clearWav(ch, note = null) {
      const key = MX1WavRack.keyFor(ch, note, this.activeScope);
      const legacy = MX1WavRack.slotKeyFor(ch, note);
      for (const k of [key, legacy]) {
        this.buffers.delete(k);
        this.rawBlobs.delete(k);
        delete this.meta[k];
        await idbOp("readwrite", (s) => s.delete(k)).catch(() => {});
      }
      this._saveMeta();
    }

    async clearScope(scopeId = this.activeScope) {
      this.stopAll();
      await this._hydratedPromise.catch(() => {});
      const prefix = `style:${String(scopeId || "global")}:`;
      const keysToRemove = [
        ...this.buffers.keys(),
        ...this.rawBlobs.keys(),
        ...Object.keys(this.meta)
      ].filter((k) => k.startsWith(prefix));

      for (const k of keysToRemove) {
        this.buffers.delete(k);
        this.rawBlobs.delete(k);
        delete this.meta[k];
        await idbOp("readwrite", (s) => s.delete(k)).catch(() => {});
      }
      this._saveMeta();
    }

    async clearAll() {
      this.stopAll();
      await this._hydratedPromise.catch(() => {});
      this.buffers.clear();
      this.rawBlobs.clear();
      this.meta = {};
      this._saveMeta();
      await idbOp("readwrite", (s) => s.clear()).catch(() => {});
    }

    async exportAssets(scopeId = this.activeScope) {
      await this._hydratedPromise.catch(() => {});
      const rows = await idbOp("readonly", (s) => s.getAll()).catch(() => []);
      const rowMap = new Map();
      if (Array.isArray(rows)) {
        for (const r of rows) {
          if (r?.key && r?.arrayBuffer) rowMap.set(r.key, r);
        }
      }

      const targetScope = String(scopeId || this.activeScope || "global");
      const allKeys = new Set([
        ...this.rawBlobs.keys(),
        ...rowMap.keys(),
        ...this.buffers.keys()
      ]);

      const scopedKeys = Array.from(allKeys).filter((k) => {
        const parsed = parseScopedKey(k);
        return parsed && parsed.scope === targetScope;
      });
      const keysToUse = scopedKeys.length
        ? scopedKeys
        : Array.from(allKeys).filter((k) => {
            const parsed = parseScopedKey(k);
            return parsed && parsed.scope === "global";
          });

      const assets = [];
      for (const key of keysToUse) {
        const parsed = parseScopedKey(key);
        if (!parsed) continue;

        const params = this.meta[key] || makeDefaultParams();
        const rawEntry = this.rawBlobs.get(key) || rowMap.get(key);
        let blob = null;
        let name = params.name || `${parsed.slotKey}.wav`;
        let mime = "audio/wav";

        if (rawEntry?.arrayBuffer) {
          mime = rawEntry.mime || "audio/wav";
          name = rawEntry.name || name;
          blob = new Blob([rawEntry.arrayBuffer], { type: mime });
        } else if (this.buffers.has(key)) {
          blob = audioBufferToWavBlob(this.buffers.get(key));
        }

        if (!blob || blob.size === 0) continue;

        assets.push({
          channel: parsed.channel,
          note: parsed.note,
          name,
          mime,
          blob,
          params: JSON.parse(JSON.stringify(params))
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

    play({ channel, note = 60, velocity = 100, durSec = 0.5, rootNote = null, bus = "lead", pitchBend = 0, scope = null }) {
      const ch = Number(channel);
      const isDrum = ch === 10 || ch === 9;
      const key = this._resolveReadKey(ch, isDrum ? note : null, scope || this.activeScope);
      let buffer = this.buffers.get(key);
      const raw = this.rawBlobs.get(key);

      if (!buffer && raw?.arrayBuffer) {
        const ctx = this.audio?.ensureContext?.(true);
        if (ctx && !this._decodingKeys.has(key)) {
          if (ctx.state === "suspended") ctx.resume().catch(() => {});
          this._decodingKeys.add(key);
          ctx.decodeAudioData(raw.arrayBuffer.slice(0))
            .then((decoded) => {
              this.buffers.set(key, decoded);
              this.play({ channel, note, velocity, durSec, rootNote, bus, pitchBend, scope });
            })
            .catch(() => {})
            .finally(() => this._decodingKeys.delete(key));
        }
        return false;
      }
      if (!buffer) return false;

      const ctx = this.audio?.ensureContext?.(true);
      if (!ctx) return false;
      if (ctx.state === "suspended") ctx.resume().catch(() => {});

      const p = this.getParams(ch, isDrum ? note : null, scope || this.activeScope);
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;

      if (!isDrum) {
        const resolvedRoot =
          rootNote !== null && rootNote !== undefined && Number.isFinite(Number(rootNote))
            ? Number(rootNote)
            : Number(p.rootNote ?? 60);
        const fineCents = Number(p.fineTuneCents || 0);
        const semiDiff = (Number(note) - resolvedRoot) + Number(pitchBend || 0) + fineCents / 100;
        src.playbackRate.setValueAtTime(clamp(Math.pow(2, semiDiff / 12), 0.125, 8, 1), now);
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
        mid.frequency.value = ch === 11 ? 600 : (ch === 12 ? 1200 : 1000);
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
      const dest = this.audio?._resolveBusDest?.(bus, ctx) || ctx.destination;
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
        const taps = [0.16, 0.32, 0.48];
        taps.forEach((t, idx) => {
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

      this._activeSources.add(src);
      src.onended = () => {
        this._activeSources.delete(src);
        try { src.disconnect(); env.disconnect(); } catch (_) {}
      };

      src.start(now, startSec, playDur);
      return true;
    }

    stopAll() {
      for (const src of Array.from(this._activeSources)) {
        try { src.stop(); } catch (_) {}
        try { src.disconnect(); } catch (_) {}
      }
      this._activeSources.clear();
    }
  }

  window.MX1WavRack = MX1WavRack;
})();
