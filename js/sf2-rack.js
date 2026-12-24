/* Ruta: js/sf2-rack.js */
(function () {
  "use strict";

  const DB_NAME = "MX1Sf2RackDB";
  const DB_VERSION = 1;
  const STORE_SF2 = "sf2Blobs";
  const META_KEY = "MX1Sf2RackMeta_v1";

  function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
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
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  function makeDefaultParams() {
    return {
      enabled: true,
      name: "",
      bank: 0,
      preset: 0,
      gain: 1.0,
      pan: 0,
      transpose: 0,
      attack: 0.006,
      release: 0.22,
      eqLow: 0,
      eqMid: 0,
      eqHigh: 0,
      reverb: 0,
      delay: 0
    };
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

  function base64ToArrayBuffer(b64) {
    const bin = atob(String(b64 || ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function sha256Hex(buffer) {
    if (window.crypto?.subtle) {
      const digest = await window.crypto.subtle.digest("SHA-256", buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    const bytes = new Uint8Array(buffer);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619);
    }
    return `fnv_${(h >>> 0).toString(16)}_${bytes.length}`;
  }

  class MX1Sf2Rack {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.engine = audioEngine;
      this.activeScope = "global";
      this.rawBlobs = new Map();
      this.meta = {};
      this._activeVoices = new Set();
      this._loadMeta();
      this._hydratedPromise = this._hydrateFromIdb();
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
      return `style:${s}:${MX1Sf2Rack.slotKeyFor(ch, note)}`;
    }

    _resolveReadKey(ch, note = null) {
      const scoped = MX1Sf2Rack.keyFor(ch, note, this.activeScope);
      if (this.rawBlobs.has(scoped) || this.meta[scoped]) return scoped;
      if (note !== null && note !== undefined) {
        const scopedCh = MX1Sf2Rack.keyFor(ch, null, this.activeScope);
        if (this.rawBlobs.has(scopedCh) || this.meta[scopedCh]) return scopedCh;
      }
      const legacy = MX1Sf2Rack.slotKeyFor(ch, note);
      if (this.rawBlobs.has(legacy) || this.meta[legacy]) return legacy;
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

    async _hydrateFromIdb() {
      try {
        const rows = await idbOp("readonly", (s) => s.getAll());
        if (!Array.isArray(rows)) return;
        for (const row of rows) {
          if (!row?.key || !row?.arrayBuffer) continue;
          const buf = row.arrayBuffer.slice(0);
          const hash = row.hash || (await sha256Hex(buf));
          this.rawBlobs.set(row.key, {
            key: row.key,
            hash,
            name: row.name || `${row.key}.sf2`,
            mime: row.mime || "audio/x-soundfont",
            arrayBuffer: buf
          });
        }
      } catch (_) {}
    }

    getParams(ch, note = null) {
      const key = this._resolveReadKey(ch, note);
      if (!this.meta[key]) {
        const writeKey = MX1Sf2Rack.keyFor(ch, note, this.activeScope);
        this.meta[writeKey] = makeDefaultParams();
        return this.meta[writeKey];
      }
      return this.meta[key];
    }

    updateParams(ch, note, patch = {}) {
      const readKey = this._resolveReadKey(ch, note);
      const writeKey = MX1Sf2Rack.keyFor(ch, note, this.activeScope);
      const cur = this.meta[readKey] || makeDefaultParams();
      const next = {
        ...cur,
        ...patch,
        bank: clamp(patch.bank ?? cur.bank, 0, 128, 0),
        preset: clamp(patch.preset ?? cur.preset, 0, 127, 0),
        gain: clamp(patch.gain ?? cur.gain, 0, 2, 1),
        pan: clamp(patch.pan ?? cur.pan, -1, 1, 0),
        transpose: clamp(patch.transpose ?? cur.transpose, -24, 24, 0),
        attack: clamp(patch.attack ?? cur.attack, 0, 0.5, 0.006),
        release: clamp(patch.release ?? cur.release, 0.01, 2.5, 0.22),
        eqLow: clamp(patch.eqLow ?? cur.eqLow, -12, 12, 0),
        eqMid: clamp(patch.eqMid ?? cur.eqMid, -12, 12, 0),
        eqHigh: clamp(patch.eqHigh ?? cur.eqHigh, -12, 12, 0),
        reverb: clamp(patch.reverb ?? cur.reverb, 0, 1, 0),
        delay: clamp(patch.delay ?? cur.delay, 0, 1, 0)
      };
      this.meta[writeKey] = next;
      this._saveMeta();
      return next;
    }

    hasSf2(ch, note = null) {
      const key = this._resolveReadKey(ch, note);
      return this.rawBlobs.has(key);
    }

    async loadSf2File(ch, note, file, opts = {}) {
      if (!file) return false;
      const scope = opts.scope || this.activeScope;
      const arrBuf = await file.arrayBuffer();
      if (!arrBuf.byteLength) return false;
      const hash = opts.hash || (await sha256Hex(arrBuf));
      const key = MX1Sf2Rack.keyFor(ch, note, scope);
      const mime = file.type || "audio/x-soundfont";

      this.rawBlobs.set(key, {
        key,
        hash,
        name: file.name || `${key}.sf2`,
        mime,
        arrayBuffer: arrBuf.slice(0)
      });

      const baseParams =
        opts.preserveParams && typeof opts.preserveParams === "object"
          ? { ...makeDefaultParams(), ...opts.preserveParams, name: file.name }
          : { ...makeDefaultParams(), name: file.name };
      this.meta[key] = baseParams;
      this._saveMeta();

      await idbOp("readwrite", (s) =>
        s.put({
          key,
          hash,
          name: file.name || `${key}.sf2`,
          mime,
          arrayBuffer: arrBuf
        })
      ).catch(() => {});

      return true;
    }

    async clearScope(scopeId = this.activeScope) {
      await this._hydratedPromise.catch(() => {});
      const prefix = `style:${String(scopeId || "global")}:`;
      const keys = [...this.rawBlobs.keys(), ...Object.keys(this.meta)].filter((k) => k.startsWith(prefix));
      for (const k of keys) {
        this.rawBlobs.delete(k);
        delete this.meta[k];
        await idbOp("readwrite", (s) => s.delete(k)).catch(() => {});
      }
      this._saveMeta();
    }

    async exportAssets(scopeId = this.activeScope) {
      await this._hydratedPromise.catch(() => {});
      const targetScope = String(scopeId || this.activeScope || "global");
      const allKeys = new Set([...this.rawBlobs.keys(), ...Object.keys(this.meta)]);
      const scopedKeys = Array.from(allKeys).filter((k) => {
        const p = parseScopedKey(k);
        return p && p.scope === targetScope;
      });
      const keysToUse = scopedKeys.length
        ? scopedKeys
        : Array.from(allKeys).filter((k) => {
            const p = parseScopedKey(k);
            return p && p.scope === "global";
          });

      const out = [];
      for (const key of keysToUse) {
        const parsed = parseScopedKey(key);
        const raw = this.rawBlobs.get(key);
        if (!parsed || !raw?.arrayBuffer) continue;
        const params = this.meta[key] || makeDefaultParams();
        out.push({
          channel: parsed.channel,
          note: parsed.note,
          name: params.name || raw.name || `${parsed.slotKey}.sf2`,
          mime: raw.mime || "audio/x-soundfont",
          hash: raw.hash,
          buffer: raw.arrayBuffer.slice(0),
          params: JSON.parse(JSON.stringify(params))
        });
      }
      return out;
    }

    play({ channel, note = 60, velocity = 100, durSec = 0.5, bus = "lead", pitchBend = 0 }) {
      const ch = Number(channel);
      const isDrum = ch === 10 || ch === 9;
      const key = this._resolveReadKey(ch, isDrum ? note : null);
      const raw = this.rawBlobs.get(key);
      if (!raw?.arrayBuffer) return false;

      const p = this.getParams(ch, isDrum ? note : null);
      if (p.enabled === false) return false;

      const bridge =
        this.audio?.sf2Synth ||
        this.audio?.soundfontEngine ||
        window.proSf2Synth ||
        window.sf2Engine ||
        null;

      if (!bridge) return false;

      const midiNote = Math.max(0, Math.min(127, Math.round(Number(note) + (Number(p.transpose) || 0))));
      const vel = Math.max(1, Math.min(127, Math.round((Number(velocity) || 100) * (Number(p.gain) || 1))));

      try {
        if (typeof bridge.playNote === "function") {
          const voice = bridge.playNote({
            buffer: raw.arrayBuffer,
            hash: raw.hash,
            channel: ch,
            note: midiNote,
            velocity: vel,
            durSec,
            bank: p.bank,
            preset: p.preset,
            pan: p.pan,
            pitchBend,
            bus
          });
          if (voice) this._activeVoices.add(voice);
          return Boolean(voice !== false);
        }
      } catch (_) {
        return false;
      }
      return false;
    }

    async installFromBundleEntries(sf2Mappings, inlineSamples, scopeId) {
      if (!Array.isArray(sf2Mappings) || !sf2Mappings.length) return 0;
      let restored = 0;
      for (const map of sf2Mappings) {
        if (!map?.hash) continue;
        const smp = inlineSamples?.[map.hash];
        if (!smp?.base64) continue;
        const buf = base64ToArrayBuffer(smp.base64);
        const file = new File([buf], map.name || smp.name || "bank.sf2", {
          type: smp.mime || "audio/x-soundfont"
        });
        const ok = await this.loadSf2File(Number(map.channel), map.note ?? null, file, {
          scope: scopeId || this.activeScope,
          hash: map.hash,
          preserveParams: map.params || null
        });
        if (ok) restored++;
      }
      return restored;
    }

    stopAll() {
      for (const v of this._activeVoices) {
        try {
          v?.stop?.();
        } catch (_) {}
      }
      this._activeVoices.clear();
    }
  }

  window.MX1Sf2Rack = MX1Sf2Rack;
  window.sf2RackHelper = {
    arrayBufferToBase64,
    base64ToArrayBuffer,
    sha256Hex
  };
})();
