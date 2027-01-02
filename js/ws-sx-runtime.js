(function () {
  "use strict";

  const SX_DB_NAME = "SamplingPadSX_DB";
  const SX_STORE_PADS = "pads";

  function openSxDb() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      try {
        const req = indexedDB.open(SX_DB_NAME, 1);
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

  class WorkstationSxRuntime {
    constructor(audioEngine = null) {
      this.audioEngine = audioEngine;
      this.enabled = false;
      this.activeChannel = 10;
      this.currentKit = 1;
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
      this.currentKit = Math.max(1, Math.min(20, Number(state.currentKit ?? state.kitId ?? this.currentKit) || 1));
      if (Array.isArray(state.pads)) this.pads = state.pads.slice();
    }

    async loadKit(kitId = this.currentKit) {
      this.currentKit = Math.max(1, Math.min(20, Number(kitId) || 1));
      const db = await openSxDb();
      if (!db || !db.objectStoreNames.contains(SX_STORE_PADS)) return [];
      const ctx = this.audioEngine?.ensureContext?.(false);

      const rows = await new Promise((resolve) => {
        const tx = db.transaction(SX_STORE_PADS, "readonly");
        const req = tx.objectStore(SX_STORE_PADS).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      });

      const kitRows = rows.filter((r) => Number(r?.kit) === this.currentKit);
      this.pads = kitRows;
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

    async importKitPackage(sxKitPkg, { targetKit = 1, loadAfter = true } = {}) {
      if (!sxKitPkg || !Array.isArray(sxKitPkg.pads)) return false;
      const kit = Math.max(1, Math.min(20, Number(targetKit ?? sxKitPkg.kitId ?? 1) || 1));
      const db = await openSxDb();
      if (db && db.objectStoreNames.contains(SX_STORE_PADS)) {
        await new Promise((resolve) => {
          const tx = db.transaction(SX_STORE_PADS, "readwrite");
          const store = tx.objectStore(SX_STORE_PADS);
          sxKitPkg.pads.forEach((p, idx) => {
            if (!p?.audioBase64) return;
            const padIndex = Number(p.padIndex ?? idx) || 0;
            store.put({
              id: `${kit}-${padIndex}`,
              kit,
              padIndex,
              channel: Number(p.channel) === 9 ? 9 : 10,
              note: p.note ?? null,
              name: p.name || `PAD ${padIndex + 1}`,
              fileName: p.fileName || `kit${kit}_pad${padIndex + 1}.wav`,
              volume: Number(p.volume ?? 1.0),
              sourceType: "custom",
              rawArrayBuffer: base64ToArrayBuffer(p.audioBase64),
              loop: Boolean(p.loop),
              pitchSemitones: Number(p.pitchSemitones || 0),
              pitch: Math.pow(2, (Number(p.pitchSemitones || 0)) / 12)
            });
          });
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        });
      }
      if (loadAfter) await this.loadKit(kit);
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
      const semi = Number(pad.pitchSemitones || 0);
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

    stopAll() {
      for (const s of Array.from(this.activeSources)) {
        try { s.stop(); } catch (_) {}
      }
      this.activeSources.clear();
    }
  }

  window.WorkstationSxRuntime = WorkstationSxRuntime;
})();
