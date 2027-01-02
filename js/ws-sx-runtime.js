(function () {
  "use strict";

  const SX_DB_NAME = "SamplingPadSX_DB";
  const SX_DB_VERSION = 1;
  const SX_STORE_PADS = "pads";

  function openSxDb() {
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

  function base64ToArrayBuffer(b64) {
    const clean = String(b64 || "").includes(",") ? String(b64).split(",").pop() : String(b64 || "");
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function clampSemitones(val) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(-24, Math.min(24, n)) : 0;
  }

  class WorkstationSxRuntime {
    constructor(audioEngine = null) {
      this.audioEngine = audioEngine;
      this.enabled = false;
      this.activeChannel = 10;
      this.currentKit = 1;
      this.kitName = "";
      this.pads = [];
      this.decodedBuffers = new Map(); // `${kit}-${padIndex}` -> AudioBuffer
      this.activeSources = new Set();
    }

    isEnabled(channel = 10) {
      if (!this.enabled) return false;
      const ch = Number(channel);
      return ch === 9 || ch === 10 ? ch === this.activeChannel || this.activeChannel === 10 : false;
    }

    setEnabled(enabled, activeChannel = 10) {
      this.enabled = Boolean(enabled);
      this.activeChannel = Number(activeChannel) === 9 ? 9 : 10;
    }

    applyState(state = {}) {
      if (!state || typeof state !== "object") return;
      this.enabled = Boolean(state.enabled);
      this.activeChannel = Number(state.activeChannel) === 9 ? 9 : 10;
      const kitId = Math.max(1, Math.min(20, Number(state.currentKit ?? state.kitId ?? this.currentKit) || 1));
      this.currentKit = kitId;
      this.kitName = String(state.kitName || state.kitNames?.[kitId] || this.kitName || "").trim();
      if (Array.isArray(state.pads)) {
        this.pads = state.pads.slice();
      }
    }

    exportState() {
      return {
        enabled: Boolean(this.enabled),
        activeChannel: Number(this.activeChannel) === 9 ? 9 : 10,
        currentKit: this.currentKit,
        kitName: this.kitName || "",
        kitNames: this.kitName ? { [this.currentKit]: this.kitName } : {},
        pads: Array.isArray(this.pads) ? this.pads.slice(0, 12) : []
      };
    }

    async loadKit(kitId = this.currentKit) {
      this.currentKit = Math.max(1, Math.min(20, Number(kitId) || 1));
      const db = await openSxDb();
      if (!db || !db.objectStoreNames.contains(SX_STORE_PADS)) return [];
      const ctx = this.audioEngine?.ensureContext?.(false);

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

      const kitRows = rows.filter((r) => Number(r?.kit) === this.currentKit);
      if (kitRows.length) {
        this.pads = kitRows;
      }

      if (ctx) {
        for (const r of kitRows) {
          const buf = r?.rawArrayBuffer || (r?.audioBase64 ? base64ToArrayBuffer(r.audioBase64) : null);
          if (!buf || !buf.byteLength) continue;
          try {
            const decoded = await ctx.decodeAudioData(buf.slice(0));
            this.decodedBuffers.set(`${this.currentKit}-${Number(r.padIndex) || 0}`, decoded);
          } catch (_) {}
        }
      }
      return kitRows;
    }

    async restoreKitsFromEntries(entries = []) {
      if (!Array.isArray(entries) || !entries.length) return 0;
      const db = await openSxDb();
      const ctx = this.audioEngine?.ensureContext?.(false);
      let count = 0;

      if (db && db.objectStoreNames.contains(SX_STORE_PADS)) {
        await new Promise((resolve) => {
          try {
            const tx = db.transaction(SX_STORE_PADS, "readwrite");
            const store = tx.objectStore(SX_STORE_PADS);
            for (const e of entries) {
              const kit = Math.max(1, Math.min(20, Number(e.kit) || 1));
              const padIndex = Number(e.padIndex) || 0;
              store.put({
                id: `${kit}-${padIndex}`,
                kit,
                padIndex,
                channel: Number(e.channel) === 9 ? 9 : 10,
                note: e.note ?? null,
                name: e.name || `PAD ${padIndex + 1}`,
                fileName: e.fileName || `kit${kit}_pad${padIndex + 1}.wav`,
                volume: Number(e.volume ?? 1.0),
                sourceType: "custom",
                rawArrayBuffer: e.rawArrayBuffer || null,
                loop: Boolean(e.loop),
                pitchSemitones: clampSemitones(e.pitchSemitones ?? 0),
                pitch: Math.pow(2, clampSemitones(e.pitchSemitones ?? 0) / 12)
              });
              count++;
            }
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
          } catch (_) {
            resolve(false);
          }
        });
      }

      if (ctx) {
        for (const e of entries) {
          if (!e?.rawArrayBuffer) continue;
          const kit = Math.max(1, Math.min(20, Number(e.kit) || 1));
          const padIndex = Number(e.padIndex) || 0;
          try {
            const decoded = await ctx.decodeAudioData(e.rawArrayBuffer.slice(0));
            this.decodedBuffers.set(`${kit}-${padIndex}`, decoded);
          } catch (_) {}
        }
      }
      return count;
    }

    async importKitPackage(sxKitPkg, { targetKit = 1, loadAfter = true } = {}) {
      if (!sxKitPkg || !Array.isArray(sxKitPkg.pads)) return false;
      const kit = Math.max(1, Math.min(20, Number(targetKit ?? sxKitPkg.kitId ?? 1) || 1));
      this.kitName = String(sxKitPkg.kitName || this.kitName || "").trim();

      const entries = [];
      sxKitPkg.pads.forEach((p, idx) => {
        if (!p?.audioBase64) return;
        const padIndex = Number(p.padIndex ?? idx) || 0;
        entries.push({
          kit,
          padIndex,
          channel: Number(p.channel) === 9 ? 9 : 10,
          note: p.note ?? null,
          name: p.name || p.label || `PAD ${padIndex + 1}`,
          fileName: p.fileName || `kit${kit}_pad${padIndex + 1}.wav`,
          volume: Number(p.volume ?? 1.0),
          rawArrayBuffer: base64ToArrayBuffer(p.audioBase64),
          loop: Boolean(p.loop),
          pitchSemitones: clampSemitones(p.pitchSemitones ?? 0)
        });
      });

      if (entries.length) {
        await this.restoreKitsFromEntries(entries);
      }
      if (loadAfter) {
        await this.loadKit(kit);
      }
      return true;
    }

    playDrumNote(note, velocity = 100, channel = 10) {
      if (!this.isEnabled(channel)) return false;
      const ctx = this.audioEngine?.ensureContext?.(true);
      if (!ctx) return false;

      const pad = this.pads.find((p) => Number(p?.note) === Number(note));
      if (!pad) return false;
      const padIndex = Number(pad.padIndex) || 0;
      const buffer = this.decodedBuffers.get(`${this.currentKit}-${padIndex}`);
      if (!buffer) return false;

      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = Boolean(pad.loop);
      const semi = clampSemitones(pad.pitchSemitones ?? 0);
      src.playbackRate.setValueAtTime(Math.max(0.25, Math.min(4, Math.pow(2, semi / 12))), now);

      const g = ctx.createGain();
      const gainVal = Math.max(0.01, Math.min(1.5, (Number(velocity) / 127) * Number(pad.volume ?? 1)));
      g.gain.setValueAtTime(gainVal, now);

      src.connect(g);
      g.connect(this.audioEngine?._resolveBusGain?.("drums") || this.audioEngine?.masterGain || ctx.destination);
      this.activeSources.add(src);
      src.onended = () => {
        this.activeSources.delete(src);
        try { src.disconnect(); g.disconnect(); } catch (_) {}
      };
      src.start(now);
      return true;
    }

    stopAllVoices() {
      this.stopAll();
    }

    stopAll() {
      for (const s of Array.from(this.activeSources)) {
        try { s.stop(); } catch (_) {}
      }
      this.activeSources.clear();
    }
  }

  window.WorkstationSxRuntime = WorkstationSxRuntime;
})();
