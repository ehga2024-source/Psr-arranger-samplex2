/* Ruta: js/sf2-rack.js */
(function () {
  "use strict";

  const DB_NAME = "MX1Sf2RackDB";
  const DB_VERSION = 1;
  const STORE_SF2 = "sf2Blobs";
  const META_KEY = "MX1Sf2RackMeta_v1";
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);
  const MAX_HYDRATE_PARSE_BYTES = 12 * 1024 * 1024;

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (Number(midi) - 69) / 12);
  }

  function pitchRatioFromMidi(note, rootNote, pitchBendSemis = 0, fineTuneCents = 0) {
    const totalSemis =
      (Number(note) - Number(rootNote)) +
      Number(pitchBendSemis || 0) +
      Number(fineTuneCents || 0) / 100;
    return clamp(Math.pow(2, totalSemis / 12), 0.125, 8, 1);
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(String(b64 || ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  async function computeBufferHash(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) return null;
    if (window.crypto?.subtle) {
      try {
        const digest = await window.crypto.subtle.digest("SHA-256", buffer);
        return Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      } catch (_) {}
    }
    const bytes = new Uint8Array(buffer);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619);
    }
    return `fnv_${(h >>> 0).toString(16)}_${bytes.length}`;
  }

  function openSf2DB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_SF2)) {
          db.createObjectStore(STORE_SF2, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo MX1Sf2RackDB"));
    });
  }

  function idbOp(mode, fn) {
    return openSf2DB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_SF2, mode);
          const store = tx.objectStore(STORE_SF2);
          const req = fn(store);
          tx.oncomplete = () => resolve(req ? req.result : true);
          tx.onerror = () => reject(req.error || new Error("Error tx MX1Sf2RackDB"));
          tx.onabort = () => reject(req.error || new Error("Abort tx MX1Sf2RackDB"));
        })
    );
  }

  function makeDefaultMeta() {
    return {
      enabled: true,
      name: "",
      bankName: "",
      hash: null,
      size: 0,
      sampleCount: 0,
      headerCount: 0,
      scope: "global",
      loadedAt: null,
      rootNoteOverride: null,
      fineTuneCents: 0,
      eqLow: 0,
      eqMid: 0,
      eqHigh: 0,
      attack: 0.008,
      release: 0.18,
      delay: 0,
      delayTime: 0.28,
      delayFeedback: 0.35,
      reverb: 0,
      echo: 0
    };
  }

  function parseScopedKey(key) {
    const m = /^(?:style:([^:]+):)?ch:(\d+)$/.exec(String(key || ""));
    if (!m) return null;
    return {
      scope: m[1] || "global",
      channel: Number(m[2]),
      slotKey: `ch:${Number(m[2])}`
    };
  }

  function parseSf2HeaderAndSamples(arrayBuffer, opts = {}) {
    const skipPcm = Boolean(opts.skipPcm);
    const info = {
      bankName: "",
      sampleCount: 0,
      smplOffset: -1,
      smplByteLength: 0,
      pcmSamples: null,
      sampleHeaders: []
    };
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 12) return info;

    const view = new DataView(arrayBuffer);
    const readStr = (off, len) => {
      let s = "";
      for (let i = 0; i < len; i++) {
        const c = view.getUint8(off + i);
        if (c === 0) break;
        s += String.fromCharCode(c);
      }
      return s;
    };

    if (readStr(0, 4) !== "RIFF" || readStr(8, 4) !== "sfbk") return info;

    let pos = 12;
    while (pos + 8 <= arrayBuffer.byteLength) {
      const id = readStr(pos, 4);
      const size = view.getUint32(pos + 4, true);
      const dataStart = pos + 8;
      const dataEnd = Math.min(arrayBuffer.byteLength, dataStart + size);

      if (id === "LIST" && dataStart + 4 <= dataEnd) {
        const listType = readStr(dataStart, 4);
        let sub = dataStart + 4;
        while (sub + 8 <= dataEnd) {
          const subId = readStr(sub, 4);
          const subSize = view.getUint32(sub + 4, true);
          const subStart = sub + 8;
          const subEnd = Math.min(dataEnd, subStart + subSize);

          if (listType === "INFO" && subId === "INAM") {
            info.bankName = readStr(subStart, subEnd - subStart).trim();
          }
          if (listType === "sdta" && subId === "smpl") {
            const byteLen = Math.max(0, subEnd - subStart);
            const sampleCount = Math.floor(byteLen / 2);
            info.sampleCount = sampleCount;
            info.smplOffset = subStart;
            info.smplByteLength = sampleCount * 2;
            if (!skipPcm && sampleCount > 0) {
              const f32 = new Float32Array(sampleCount);
              for (let i = 0; i < sampleCount; i++) {
                f32[i] = view.getInt16(subStart + i * 2, true) / 32768;
              }
              info.pcmSamples = f32;
            }
          }
          if (listType === "pdta" && subId === "shdr") {
            const recSize = 46;
            const count = Math.floor((subEnd - subStart) / recSize);
            for (let i = 0; i < count; i++) {
              const o = subStart + i * recSize;
              if (o + recSize > subEnd) break;
              const name = readStr(o, 20).trim();
              const start = view.getUint32(o + 20, true);
              const end = view.getUint32(o + 24, true);
              const startLoop = view.getUint32(o + 28, true);
              const endLoop = view.getUint32(o + 32, true);
              const sampleRate = view.getUint32(o + 36, true) || 44100;
              const originalPitch = view.getUint8(o + 40);
              const pitchCorrection = view.getInt8(o + 41) || 0;
              const sampleType = view.getUint16(o + 44, true);
              if (end > start && sampleType !== 0x8000) {
                info.sampleHeaders.push({
                  name,
                  start,
                  end,
                  startLoop,
                  endLoop,
                  sampleRate,
                  originalPitch: originalPitch >= 0 && originalPitch <= 127 ? originalPitch : 60,
                  pitchCorrection
                });
              }
            }
          }
          sub = subStart + subSize + (subSize % 2);
        }
      }
      pos = dataStart + size + (size % 2);
    }
    return info;
  }

  class MX1Sf2Rack {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.engine = audioEngine;
      this.activeScope = "global";
      this.rawBlobs = new Map();
      this.parsedInfo = new Map();
      this.meta = {};
      this._reverbImpulse = null;
      this._activeVoices = new Set();
      this.lastError = null;
      this._loadMeta();
      this._hydratedPromise = this._hydrateFromIdb();
    }

    _recordError(stage, err) {
      const msg = err?.message || String(err || "Error desconocido");
      this.lastError = { stage, message: msg, at: new Date().toISOString() };
      try {
        console.warn(`[MX1Sf2Rack:${stage}]`, msg);
      } catch (_) {}
    }

    setScope(scopeId = "global") {
      this.activeScope = String(scopeId || "global").trim() || "global";
    }

    static slotKeyFor(ch) {
      return `ch:${Number(ch)}`;
    }

    static keyFor(ch, scope = "global") {
      const s = String(scope || "global").trim() || "global";
      return `style:${s}:${MX1Sf2Rack.slotKeyFor(ch)}`;
    }

    _resolveReadKey(ch, scope = this.activeScope) {
      const c = Number(ch);
      const targetScope = String(scope || this.activeScope || "global").trim() || "global";
      const scoped = MX1Sf2Rack.keyFor(c, targetScope);
      if (this.rawBlobs.has(scoped) || this.meta[scoped]) return scoped;
      if (targetScope !== "global") {
        const globalKey = MX1Sf2Rack.keyFor(c, "global");
        if (this.rawBlobs.has(globalKey) || this.meta[globalKey]) return globalKey;
      }
      const legacy = MX1Sf2Rack.slotKeyFor(c);
      if (this.rawBlobs.has(legacy) || this.meta[legacy]) return legacy;
      return scoped;
    }

    _loadMeta() {
      try {
        const raw = window.localStorage?.getItem(META_KEY);
        if (raw) this.meta = JSON.parse(raw) || {};
      } catch (err) {
        this.meta = {};
        this._recordError("loadMeta", err);
      }
    }

    _saveMeta() {
      try {
        window.localStorage?.setItem(META_KEY, JSON.stringify(this.meta));
      } catch (err) {
        this._recordError("saveMeta", err);
      }
    }

    async _hydrateFromIdb() {
      try {
        const rows = await idbOp("readonly", (s) => s.getAll());
        if (!Array.isArray(rows)) return;
        let dirty = false;

        for (const row of rows) {
          if (!row?.key || !row?.arrayBuffer) continue;
          const parsedKey = parseScopedKey(row.key);
          if (!parsedKey || !SF2_CHANNELS.has(parsedKey.channel)) continue;

          const buf = row.arrayBuffer.slice(0);
          const skipPcm = buf.byteLength > MAX_HYDRATE_PARSE_BYTES;
          const parsed = parseSf2HeaderAndSamples(buf, { skipPcm });
          const hash = row.hash || this.meta[row.key]?.hash || (await computeBufferHash(buf));

          this.rawBlobs.set(row.key, {
            key: row.key,
            name: row.name || `${row.key}.sf2`,
            mime: row.mime || "application/x-soundfont",
            hash,
            arrayBuffer: buf
          });
          this.parsedInfo.set(row.key, parsed);

          const scope = parsedKey.scope || "global";
          const curMeta = this.meta[row.key] || makeDefaultMeta();
          this.meta[row.key] = {
            ...makeDefaultMeta(),
            ...curMeta,
            name: row.name || curMeta.name || `${row.key}.sf2`,
            bankName: parsed.bankName || curMeta.bankName || "",
            sampleCount: parsed.sampleCount || curMeta.sampleCount || 0,
            headerCount: parsed.sampleHeaders.length || curMeta.headerCount || 0,
            size: buf.byteLength,
            hash,
            scope
          };
          dirty = true;
        }
        if (dirty) this._saveMeta();
      } catch (err) {
        this._recordError("hydrateFromIdb", err);
      }
    }

    _ensureParsed(key, raw) {
      let parsed = this.parsedInfo.get(key);
      if (parsed && (parsed.pcmSamples || parsed.smplOffset < 0)) return parsed;
      if (!raw?.arrayBuffer) return parsed || null;
      try {
        parsed = parseSf2HeaderAndSamples(raw.arrayBuffer, { skipPcm: false });
        this.parsedInfo.set(key, parsed);
        return parsed;
      } catch (err) {
        this._recordError("parseSf2", err);
        return parsed || null;
      }
    }

    getDiagnostics() {
      const blobs = [];
      for (const [k, v] of this.rawBlobs.entries()) {
        const p = this.parsedInfo.get(k);
        blobs.push({
          key: k,
          name: v.name,
          bytes: v.arrayBuffer?.byteLength || 0,
          headers: p?.sampleHeaders?.length || 0,
          pcmReady: Boolean(p?.pcmSamples?.length)
        });
      }
      return {
        activeScope: this.activeScope,
        ctxState: this.audio?.ctx?.state || "none",
        lastError: this.lastError,
        blobCount: blobs.length,
        blobs
      };
    }

    getParams(ch, scope = this.activeScope) {
      const c = Number(ch);
      const key = this._resolveReadKey(c, scope);
      if (!this.meta[key]) {
        const writeKey = MX1Sf2Rack.keyFor(c, scope);
        this.meta[writeKey] = { ...makeDefaultMeta(), scope };
        return this.meta[writeKey];
      }
      return this.meta[key];
    }

    getChannelMeta(ch, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return null;
      const key = this._resolveReadKey(c, scope);
      const m = this.meta[key];
      const raw = this.rawBlobs.get(key);
      if (!m && !raw) return null;
      return {
        ...makeDefaultMeta(),
        ...(m || {}),
        name: m?.name || raw?.name || `ch${c}.sf2`,
        hash: m?.hash || raw?.hash || null,
        size: m?.size || raw?.arrayBuffer?.byteLength || 0,
        scope: parseScopedKey(key)?.scope || scope
      };
    }

    updateParams(ch, patch = {}, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return null;
      const readKey = this._resolveReadKey(c, scope);
      const writeKey = MX1Sf2Rack.keyFor(c, scope);
      const cur = this.meta[readKey] || makeDefaultMeta();
      const next = { ...makeDefaultMeta(), ...cur, ...patch, scope };

      next.rootNoteOverride =
        next.rootNoteOverride === null || next.rootNoteOverride === undefined || next.rootNoteOverride === ""
          ? null
          : clamp(Math.round(Number(next.rootNoteOverride)), 0, 127, 60);
      next.fineTuneCents = clamp(next.fineTuneCents, -200, 200, 0);
      next.eqLow = clamp(next.eqLow, -12, 12, 0);
      next.eqMid = clamp(next.eqMid, -12, 12, 0);
      next.eqHigh = clamp(next.eqHigh, -12, 12, 0);
      next.attack = clamp(next.attack, 0, 0.4, 0.008);
      next.release = clamp(next.release, 0.01, 1.5, 0.18);
      next.delay = clamp(next.delay, 0, 1, 0);
      next.delayTime = clamp(next.delayTime, 0.05, 0.9, 0.28);
      next.delayFeedback = clamp(next.delayFeedback, 0, 0.85, 0.35);
      next.reverb = clamp(next.reverb, 0, 1, 0);
      next.echo = clamp(next.echo, 0, 1, 0);

      this.meta[writeKey] = next;
      this._saveMeta();
      return next;
    }

    hasSf2(ch, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return false;
      const key = this._resolveReadKey(c, scope);
      return this.rawBlobs.has(key) || Boolean(this.meta[key]?.hash || this.meta[key]?.name);
    }

    async loadSf2File(ch, fileOrNote, maybeFileOrOpts, maybeOpts) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return false;

      let file = fileOrNote;
      let opts = maybeFileOrOpts || {};
      if (fileOrNote !== null && typeof fileOrNote === "number" && maybeFileOrOpts) {
        file = maybeFileOrOpts;
        opts = maybeOpts || {};
      }
      if (!file) return false;

      const scope = opts.scope || this.activeScope;
      const rawBuf = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
      const arrBuf = rawBuf.slice(0);
      const key = MX1Sf2Rack.keyFor(c, scope);
      const mime = file.type || opts.mime || "application/x-soundfont";
      const fileName = opts.name || file.name || `ch${c}.sf2`;
      const hash = opts.hash || (await computeBufferHash(arrBuf));
      const parsed = parseSf2HeaderAndSamples(arrBuf, {
        skipPcm: arrBuf.byteLength > MAX_HYDRATE_PARSE_BYTES
      });

      this.rawBlobs.set(key, {
        key,
        name: fileName,
        mime,
        hash,
        arrayBuffer: arrBuf.slice(0)
      });
      this.parsedInfo.set(key, parsed);

      const preserved =
        opts.preserveParams && typeof opts.preserveParams === "object"
          ? { ...makeDefaultMeta(), ...opts.preserveParams }
          : { ...makeDefaultMeta(), ...(this.meta[key] || {}) };

      const nextMeta = {
        ...preserved,
        enabled: true,
        name: fileName,
        bankName: parsed.bankName || opts.bankName || "",
        sampleCount: parsed.sampleCount || 0,
        headerCount: parsed.sampleHeaders.length || 0,
        size: arrBuf.byteLength,
        hash,
        scope,
        loadedAt: opts.loadedAt || new Date().toISOString()
      };

      this.meta[key] = nextMeta;
      this._saveMeta();

      try {
        await idbOp("readwrite", (s) =>
          s.put({
            key,
            name: fileName,
            mime,
            hash,
            arrayBuffer: arrBuf.slice(0)
          })
        );
      } catch (err) {
        this._recordError("idbPut", err);
      }

      return nextMeta;
    }

    async clearSf2(ch, scope = this.activeScope) {
      const c = Number(ch);
      if (!SF2_CHANNELS.has(c)) return false;
      const key = this._resolveReadKey(c, scope);
      this.rawBlobs.delete(key);
      this.parsedInfo.delete(key);
      delete this.meta[key];
      this._saveMeta();
      await idbOp("readwrite", (s) => s.delete(key)).catch((e) => this._recordError("clearSf2", e));
      return true;
    }

    async clearChannel(ch, scope = this.activeScope) {
      return this.clearSf2(ch, scope);
    }

    async clearScope(scopeId = this.activeScope) {
      this.stopAll();
      await this._hydratedPromise.catch(() => {});
      const prefix = `style:${String(scopeId || "global")}:`;
      const keys = [...new Set([...this.rawBlobs.keys(), ...Object.keys(this.meta)])].filter((k) =>
        k.startsWith(prefix)
      );
      for (const k of keys) {
        this.rawBlobs.delete(k);
        this.parsedInfo.delete(k);
        delete this.meta[k];
        await idbOp("readwrite", (s) => s.delete(k)).catch((e) => this._recordError("clearScope", e));
      }
      this._saveMeta();
    }

    async clearAll() {
      this.stopAll();
      await this._hydratedPromise.catch(() => {});
      this.rawBlobs.clear();
      this.parsedInfo.clear();
      this.meta = {};
      this._saveMeta();
      await idbOp("readwrite", (s) => s.clear()).catch((e) => this._recordError("clearAll", e));
    }

    async exportAssets(scopeId = this.activeScope) {
      await this._hydratedPromise.catch(() => {});
      const rows = await idbOp("readonly", (s) => s.getAll()).catch((e) => {
        this._recordError("exportAssets", e);
        return [];
      });
      const rowMap = new Map();
      if (Array.isArray(rows)) {
        for (const r of rows) {
          if (r?.key && r?.arrayBuffer) rowMap.set(r.key, r);
        }
      }

      const targetScope = String(scopeId || this.activeScope || "global");
      const allKeys = new Set([...this.rawBlobs.keys(), ...rowMap.keys(), ...Object.keys(this.meta)]);
      const scopedKeys = Array.from(allKeys).filter((k) => {
        const p = parseScopedKey(k);
        return p && p.scope === targetScope && SF2_CHANNELS.has(p.channel);
      });
      const keysToUse = scopedKeys.length
        ? scopedKeys
        : Array.from(allKeys).filter((k) => {
            const p = parseScopedKey(k);
            return p && p.scope === "global" && SF2_CHANNELS.has(p.channel);
          });

      const assets = [];
      for (const key of keysToUse) {
        const parsed = parseScopedKey(key);
        if (!parsed) continue;
        const entry = this.rawBlobs.get(key) || rowMap.get(key);
        const params = { ...makeDefaultMeta(), ...(this.meta[key] || {}) };
        if (!entry?.arrayBuffer) continue;

        const bufCopy = entry.arrayBuffer.slice(0);
        const mime = entry.mime || "application/x-soundfont";
        const name = entry.name || params.name || `ch${parsed.channel}.sf2`;
        const hash = params.hash || entry.hash || (await computeBufferHash(bufCopy));
        const blob = new Blob([bufCopy], { type: mime });

        assets.push({
          channel: parsed.channel,
          note: null,
          name,
          mime,
          hash,
          blob,
          buffer: bufCopy,
          arrayBuffer: bufCopy.slice(0),
          params: { ...params, name, hash, scope: targetScope },
          meta: { ...params, name, hash, scope: targetScope }
        });
      }
      return assets;
    }

    async installFromBundleEntries(sf2Mappings, inlineSamples, scopeId) {
      if (!Array.isArray(sf2Mappings) || !sf2Mappings.length) return 0;
      let restored = 0;
      for (const map of sf2Mappings) {
        const ch = Number(map?.channel);
        if (!SF2_CHANNELS.has(ch) || !map?.hash) continue;
        const smp = inlineSamples?.[map.hash];
        if (!smp?.base64) continue;
        const buf = base64ToArrayBuffer(smp.base64);
        const file = new File([new Uint8Array(buf)], map.name || smp.name || `ch${ch}.sf2`, {
          type: smp.mime || "application/x-soundfont"
        });
        const ok = await this.loadSf2File(ch, file, {
          scope: scopeId || this.activeScope,
          hash: map.hash,
          preserveParams: map.meta || map.params || null
        });
        if (ok) restored++;
      }
      return restored;
    }

    _pickSampleHeader(headers, targetNote) {
      if (!Array.isArray(headers) || !headers.length) return null;
      let best = headers[0];
      let bestDist = Math.abs((best.originalPitch ?? 60) - targetNote);
      for (let i = 1; i < headers.length; i++) {
        const h = headers[i];
        const dist = Math.abs((h.originalPitch ?? 60) - targetNote);
        if (dist < bestDist) {
          best = h;
          bestDist = dist;
        }
      }
      return best;
    }

    _trackVoice(stopFn) {
      const voice = { stop: stopFn };
      this._activeVoices.add(voice);
      return voice;
    }

    play(opts = {}) {
      const ch = Number(opts.channel);
      if (!SF2_CHANNELS.has(ch)) return false;
      const program = opts.program ?? this.audio?.channelPrograms?.[ch] ?? 0;
      return this.playNote({ ...opts, channel: ch, program, scope: opts.scope ?? this.activeScope });
    }

    playNote({ channel, note = 60, velocity = 100, durSec = 0.35, program = 0, bus = "lead", pitchBend = 0, scope = null }) {
      const ch = Number(channel);
      if (!SF2_CHANNELS.has(ch)) return false;

      const targetScope = scope || this.activeScope;
      const key = this._resolveReadKey(ch, targetScope);
      const raw = this.rawBlobs.get(key);
      const meta = this.meta[key];
      if (!raw?.arrayBuffer && !meta) return false;
      if (meta && meta.enabled === false) return false;

      const ctx = this.audio?.ensureContext?.(true);
      if (!ctx) return false;
      if (ctx.state === "suspended") {
        ctx.resume().catch((e) => this._recordError("resumeInPlay", e));
      }

      const parsed = this._ensureParsed(key, raw);
      const now = ctx.currentTime;
      const fx = this.audio?.channelFx?.[ch] || {};
      const p = this.getParams(ch, targetScope);
      const atk = clamp(fx.attack ?? p.attack, 0, 0.4, 0.008);
      const rel = fx.cutTail ? 0.04 : clamp(fx.release ?? p.release, 0.02, 1.5, 0.18);
      const totalDur = Math.max(0.08, Number(durSec) + rel);
      const velNorm = clamp(Number(velocity) / 127, 0.02, 1.5, 0.75);
      const dest = this.audio?._resolveBusDest?.(bus, ctx) || ctx.destination;

      const low = ctx.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 120;
      low.gain.value = clamp(p.eqLow, -12, 12, 0);

      const mid = ctx.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1100;
      mid.Q.value = 1.0;
      mid.gain.value = clamp(p.eqMid, -12, 12, 0);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(
        clamp(1800 + (program % 32) * 140 + velNorm * 2600 + (p.eqHigh || 0) * 180, 400, 11000, 3600),
        now
      );
      filter.Q.value = 0.85;

      const env = ctx.createGain();
      const sustainEnd = Math.max(atk + 0.01, totalDur - rel);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.55 * velNorm, now + atk);
      env.gain.setValueAtTime(0.55 * velNorm, now + sustainEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      low.connect(mid);
      mid.connect(filter);
      filter.connect(env);
      env.connect(dest);

      if (typeof this.audio?._routeTimeEffects === "function") {
        this.audio._routeTimeEffects(ctx, env, dest, { ...p, ...fx }, now);
      }

      const cleanup = (node) => {
        try { node.stop(); } catch (_) {}
        try { node.disconnect(); } catch (_) {}
        try { low.disconnect(); } catch (_) {}
        try { mid.disconnect(); } catch (_) {}
        try { filter.disconnect(); } catch (_) {}
        try { env.disconnect(); } catch (_) {}
      };

      const pcm = parsed?.pcmSamples;
      const hdr = this._pickSampleHeader(parsed?.sampleHeaders, Number(note));
      const fineTuneCents = Number(p.fineTuneCents || 0);

      if (pcm && pcm.length > 32) {
        const startIdx = hdr ? Math.max(0, Math.min(pcm.length - 1, hdr.start)) : 0;
        const endIdx = hdr ? Math.max(startIdx + 16, Math.min(pcm.length, hdr.end)) : Math.min(pcm.length, 44100);
        const sliceLen = endIdx - startIdx;
        const sampleRate = hdr?.sampleRate || 44100;
        const origPitch =
          p.rootNoteOverride !== null && p.rootNoteOverride !== undefined
            ? Number(p.rootNoteOverride)
            : (hdr?.originalPitch ?? 60);
        const hdrCents = Number(hdr?.pitchCorrection || 0);

        const srcBuf = ctx.createBuffer(1, sliceLen, sampleRate);
        srcBuf.getChannelData(0).set(pcm.subarray(startIdx, endIdx));

        const src = ctx.createBufferSource();
        src.buffer = srcBuf;

        const canLoop = hdr && hdr.endLoop > hdr.startLoop && hdr.endLoop - hdr.startLoop > 16;
        if (canLoop && !fx.cutTail) {
          src.loop = true;
          src.loopStart = Math.max(0, (hdr.startLoop - startIdx) / sampleRate);
          src.loopEnd = Math.min(srcBuf.duration, (hdr.endLoop - startIdx) / sampleRate);
        }

        const ratio = pitchRatioFromMidi(note, origPitch, pitchBend, fineTuneCents + hdrCents);
        src.playbackRate.setValueAtTime(ratio, now);
        src.connect(low);

        const voice = this._trackVoice(() => cleanup(src));
        src.onended = () => {
          this._activeVoices.delete(voice);
          cleanup(src);
        };

        src.start(now);
        src.stop(now + totalDur + 0.03);
        return true;
      }

      const osc = ctx.createOscillator();
      osc.type = ch === 11 ? "triangle" : ch === 12 ? "sawtooth" : "sine";
      const rootRef =
        p.rootNoteOverride !== null && p.rootNoteOverride !== undefined ? Number(p.rootNoteOverride) : 60;
      const ratio = pitchRatioFromMidi(note, rootRef, pitchBend, fineTuneCents);
      osc.frequency.setValueAtTime(midiToFreq(rootRef) * ratio, now);
      osc.connect(low);

      const voice = this._trackVoice(() => cleanup(osc));
      osc.onended = () => {
        this._activeVoices.delete(voice);
        cleanup(osc);
      };

      osc.start(now);
      osc.stop(now + totalDur + 0.03);
      return true;
    }

    stopAll() {
      for (const v of Array.from(this._activeVoices)) {
        try { v.stop?.(); } catch (_) {}
      }
      this._activeVoices.clear();
    }
  }

  window.MX1Sf2Rack = MX1Sf2Rack;
  window.mx1Sf2Diag = function (audioEngine) {
    const rack = audioEngine?.sf2Rack || window.audioEngine?.sf2Rack || null;
    return rack ? rack.getDiagnostics() : { error: "sf2Rack no disponible" };
  };
})();
