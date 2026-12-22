(function () {
  "use strict";

  const DB_NAME = "MX1StyleCreatorDB";
  const DB_VERSION = 2;
  const STORE_MEDIA = "styleMediaAssets";
  const STORE_PACKS = "expansionPacks";
  const MX1_BUNDLE_FORMAT = "mx1-bundle-v1";

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("styleBackups")) {
          db.createObjectStore("styleBackups", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: "hash" });
        }
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: "packId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
    });
  }

  function idbOp(storeName, mode, fn) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const store = tx.objectStore(storeName);
          let req;
          try {
            req = fn(store);
          } catch (err) {
            reject(err);
            return;
          }
          tx.oncomplete = () => resolve(req ? req.result : true);
          tx.onerror = () => reject(tx.error || new Error("Error IndexedDB"));
          tx.onabort = () => reject(tx.error || new Error("Transacción abortada"));
        })
    );
  }

  const idbPut = (store, val) => idbOp(store, "readwrite", (s) => s.put(val));
  const idbGet = (store, key) => idbOp(store, "readonly", (s) => s.get(key));
  const idbGetAll = (store) => idbOp(store, "readonly", (s) => s.getAll());
  const idbDelete = (store, key) => idbOp(store, "readwrite", (s) => s.delete(key));

  function normalizeNote(rawNote) {
    if (rawNote === undefined || rawNote === null || rawNote === "" || rawNote === "null") {
      return null;
    }
    const n = Number(rawNote);
    return Number.isFinite(n) ? n : null;
  }

  function cloneBarsMap(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    Object.entries(raw).forEach(([sec, bars]) => {
      const n = Math.max(1, Math.min(32, Math.round(Number(bars) || 0)));
      if (n > 0) out[sec] = n;
    });
    return out;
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

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBlob(base64, mime = "audio/wav") {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime || "audio/wav" });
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

  async function toWavBlob(entry) {
    if (!entry) return null;
    if (entry instanceof Blob) return entry;
    if (entry instanceof ArrayBuffer) return new Blob([entry], { type: "audio/wav" });
    if (ArrayBuffer.isView(entry)) return new Blob([entry], { type: "audio/wav" });
    if (entry.blob instanceof Blob) return entry.blob;
    if (entry.file instanceof Blob) return entry.file;
    if (entry.arrayBuffer instanceof ArrayBuffer) return new Blob([entry.arrayBuffer], { type: entry.mime || "audio/wav" });
    if (entry.data instanceof Blob) return entry.data;
    if (entry.data instanceof ArrayBuffer) return new Blob([entry.data], { type: entry.mime || "audio/wav" });
    if (ArrayBuffer.isView(entry.data)) return new Blob([entry.data], { type: "audio/wav" });
    const audioBuf = entry.audioBuffer || entry.buffer;
    if (audioBuf && typeof audioBuf.getChannelData === "function") {
      return audioBufferToWavBlob(audioBuf);
    }
    return null;
  }

  async function collectRackWavAssets(audioEngine) {
    const rack = audioEngine?.wavRack || null;
    const assets = [];
    const seen = new Set();

    if (rack && typeof rack.ensureReady === "function") {
      await rack.ensureReady().catch(() => {});
    }

    const addItem = async (rawCh, rawNote, entry, fallbackName = "") => {
      const ch = Number(rawCh);
      if (!Number.isFinite(ch) || !entry) return;
      const note = normalizeNote(rawNote);
      const key = `${ch}:${note ?? "null"}`;
      if (seen.has(key)) return;

      const blob = await toWavBlob(entry);
      if (!blob) return;

      const buf = await blob.arrayBuffer();
      if (!buf.byteLength) return;

      seen.add(key);
      const hash = await sha256Hex(buf);
      const params =
        (typeof rack?.getParams === "function" ? rack.getParams(ch, note, rack.activePackId) : null) ||
        entry.params ||
        null;

      assets.push({
        channel: ch,
        note,
        name: entry.name || entry.file?.name || fallbackName || `ch${ch}${note != null ? `_n${note}` : ""}.wav`,
        mime: blob.type || entry.mime || "audio/wav",
        size: buf.byteLength,
        hash,
        buffer: buf,
        params
      });
    };

    if (rack && typeof rack.exportAssets === "function") {
      const list = await rack.exportAssets().catch(() => []);
      for (const item of Array.isArray(list) ? list : []) {
        await addItem(item?.channel, item?.note, item, item?.name);
      }
    }

    const pools = [
      rack?.samples,
      rack?.slots,
      rack?.wavMap,
      rack?.buffers,
      rack?.entries,
      audioEngine?.wavSamples
    ];

    for (const pool of pools) {
      if (!pool) continue;
      if (pool instanceof Map) {
        for (const [k, entry] of pool.entries()) {
          if (entry?.packId && rack?.activePackId && entry.packId !== rack.activePackId) continue;
          const [chStr, noteStr] = String(k).split(":");
          await addItem(entry?.channel ?? chStr, entry?.note !== undefined ? entry.note : noteStr, entry);
        }
      } else if (typeof pool === "object") {
        for (const [k, entry] of Object.entries(pool)) {
          if (entry?.packId && rack?.activePackId && entry.packId !== rack.activePackId) continue;
          const [chStr, noteStr] = String(k).split(":");
          await addItem(entry?.channel ?? chStr, entry?.note !== undefined ? entry.note : noteStr, entry);
        }
      }
    }

    if (rack?.drumPads && typeof rack.drumPads === "object") {
      for (const [padKey, entry] of Object.entries(rack.drumPads)) {
        if (entry?.packId && rack?.activePackId && entry.packId !== rack.activePackId) continue;
        await addItem(entry?.channel ?? 10, entry?.note ?? padKey, entry, `pad_${padKey}.wav`);
      }
    }

    return assets;
  }

  async function buildMx1Bundle({ stylePkg, audioEngine, creatorState = null, loopInfo = null, title = "" }) {
    const rawAssets = await collectRackWavAssets(audioEngine);
    const samples = {};
    const wavMappings = [];

    for (const asset of rawAssets) {
      samples[asset.hash] = {
        hash: asset.hash,
        name: asset.name,
        mime: asset.mime || "audio/wav",
        size: asset.size,
        base64: arrayBufferToBase64(asset.buffer)
      };
      wavMappings.push({
        channel: asset.channel,
        note: asset.note,
        hash: asset.hash,
        name: asset.name,
        params: asset.params || null
      });
    }

    let loopAsset = null;
    if (loopInfo?.blob || loopInfo?.audioBuffer || loopInfo?.base64) {
      let buf = null;
      let mime = loopInfo.mime || "audio/wav";
      if (loopInfo.base64) {
        const b = base64ToBlob(loopInfo.base64, mime);
        buf = await b.arrayBuffer();
      } else {
        const loopBlob = loopInfo.blob || audioBufferToWavBlob(loopInfo.audioBuffer);
        if (loopBlob) {
          mime = loopBlob.type || mime;
          buf = await loopBlob.arrayBuffer();
        }
      }
      if (buf && buf.byteLength) {
        const hash = loopInfo.hash || (await sha256Hex(buf));
        loopAsset = {
          hash,
          name: loopInfo.name || "loop.wav",
          mime,
          size: buf.byteLength,
          isLooping: loopInfo.isLooping !== false,
          base64: arrayBufferToBase64(buf)
        };
      }
    }

    const packTitle = title || stylePkg?.meta?.styleName || "mx1_style";
    const safeName = String(packTitle).toLowerCase().replace(/[^a-z0-9-_]+/gi, "_") || "mx1_style";
    const packId = `pack_${safeName}_${Date.now()}`;

    const sectionBars = cloneBarsMap(
      stylePkg?.arrangement?.sectionBars || stylePkg?.sectionBars || creatorState?.sectionBars
    );

    const styleWithPack = {
      ...(stylePkg && typeof stylePkg === "object" ? stylePkg : {}),
      arrangement: {
        ...(stylePkg?.arrangement && typeof stylePkg.arrangement === "object" ? stylePkg.arrangement : {}),
        sectionBars
      },
      meta: {
        ...(stylePkg?.meta && typeof stylePkg.meta === "object" ? stylePkg.meta : {}),
        activePackId: packId
      }
    };

    return {
      safeName,
      bundle: {
        format: MX1_BUNDLE_FORMAT,
        bundleVersion: 1,
        exportedAt: new Date().toISOString(),
        pack: {
          packId,
          title: packTitle,
          sampleCount: Object.keys(samples).length,
          wavMappingCount: wavMappings.length,
          hasLoop: Boolean(loopAsset)
        },
        style: styleWithPack,
        creatorState: creatorState ? { ...creatorState, sectionBars } : { sectionBars },
        wavMappings,
        samples,
        loopAsset
      }
    };
  }

  function downloadMx1JsonFile(bundle, safeName = "mx1_style") {
    const fileName = `${safeName}.mx1.json`;
    const blob = new Blob([JSON.stringify(bundle)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 2000);
    return fileName;
  }

  async function restorePackWavMappings(packRecord, audioEngine, inlineSamples = null, opts = {}) {
    const rack = audioEngine?.wavRack;
    if (!packRecord || typeof rack?.loadWavFile !== "function") {
      return 0;
    }

    const packId = packRecord.packId || null;
    const mappings = Array.isArray(packRecord.wavMappings) ? packRecord.wavMappings : [];
    const samplesObj = inlineSamples && typeof inlineSamples === "object" ? inlineSamples : {};

    if (opts.replaceMemory !== false && typeof rack.clearMemoryRack === "function") {
      rack.clearMemoryRack({ keepMetaParams: false, persistMeta: false });
    }
    if (typeof rack.setActivePack === "function") {
      rack.setActivePack(packId);
    } else {
      rack.activePackId = packId;
    }

    let restored = 0;
    for (const map of mappings) {
      if (!map?.hash) continue;
      const smp = samplesObj[map.hash] || (await idbGet(STORE_MEDIA, map.hash).catch(() => null));
      if (!smp?.base64) continue;

      const ch = Number(map.channel);
      const note = normalizeNote(map.note);
      const blob = base64ToBlob(smp.base64, smp.mime || "audio/wav");
      const wavFile = new File([blob], map.name || smp.name || "sample.wav", { type: smp.mime || "audio/wav" });

      await rack.loadWavFile(ch, note, wavFile, packId);
      if (map.params && typeof rack.updateParams === "function") {
        rack.updateParams(ch, note, map.params, packId);
      }
      restored++;
    }

    await rack.hydratePendingBuffers?.().catch(() => {});
    return restored;
  }

  async function installBundleToStorageAndRack(parsed, fileName, audioEngine, applyStyleFn) {
    const stylePkg = parsed.style || parsed.styleData;
    if (!stylePkg) throw new Error("El paquete no contiene datos de estilo.");

    const packId = parsed.pack?.packId || stylePkg.meta?.activePackId || `pack_${Date.now()}`;
    const samples = parsed.samples && typeof parsed.samples === "object" ? parsed.samples : {};
    const sampleEntries = Object.values(samples);

    for (const smp of sampleEntries) {
      if (!smp?.hash || !smp?.base64) continue;
      await idbPut(STORE_MEDIA, {
        hash: smp.hash,
        name: smp.name || `${smp.hash}.wav`,
        mime: smp.mime || "audio/wav",
        size: smp.size || 0,
        base64: smp.base64,
        updatedAt: Date.now()
      }).catch(() => {});
    }

    let loopMeta = null;
    if (parsed.loopAsset?.hash && parsed.loopAsset?.base64) {
      await idbPut(STORE_MEDIA, {
        hash: parsed.loopAsset.hash,
        name: parsed.loopAsset.name || "loop.wav",
        mime: parsed.loopAsset.mime || "audio/wav",
        size: parsed.loopAsset.size || 0,
        base64: parsed.loopAsset.base64,
        updatedAt: Date.now()
      }).catch(() => {});
      loopMeta = {
        hash: parsed.loopAsset.hash,
        name: parsed.loopAsset.name || "loop.wav",
        mime: parsed.loopAsset.mime || "audio/wav",
        isLooping: parsed.loopAsset.isLooping !== false
      };
    }

    const title =
      parsed.pack?.title ||
      stylePkg.meta?.styleName ||
      String(fileName || "mx1_style").replace(/(\.mx1)?\.json$/i, "");
    const wavMappings = Array.isArray(parsed.wavMappings) ? parsed.wavMappings : [];

    const sectionBars = cloneBarsMap(
      stylePkg.arrangement?.sectionBars || stylePkg.sectionBars || parsed.creatorState?.sectionBars
    );

    const styleWithPack = {
      ...stylePkg,
      arrangement: {
        ...(stylePkg.arrangement && typeof stylePkg.arrangement === "object" ? stylePkg.arrangement : {}),
        sectionBars
      },
      meta: {
        ...(stylePkg.meta && typeof stylePkg.meta === "object" ? stylePkg.meta : {}),
        activePackId: packId
      }
    };

    const packRecord = {
      packId,
      title,
      fileName: fileName || `${title}.mx1.json`,
      installedAt: new Date().toLocaleString(),
      installedAtMs: Date.now(),
      sampleCount: sampleEntries.length,
      wavMappingCount: wavMappings.length,
      hasLoop: Boolean(loopMeta),
      wavMappings,
      loopMeta,
      creatorState: parsed.creatorState ? { ...parsed.creatorState, sectionBars } : { sectionBars },
      styleData: styleWithPack
    };

    await idbPut(STORE_PACKS, packRecord).catch(() => {});

    audioEngine?.stopLoop?.();
    audioEngine?.wavRack?.clearMemoryRack?.({ keepMetaParams: false, persistMeta: false });

    if (typeof applyStyleFn === "function") {
      const ok = await applyStyleFn(styleWithPack, title, { packId, packRecord, loopAsset: parsed.loopAsset || null });
      if (!ok) return { ok: false, packRecord, restoredWav: 0, loopAsset: parsed.loopAsset || null };
    }

    const restoredWav = await restorePackWavMappings(packRecord, audioEngine, samples, { replaceMemory: true });

    return { ok: true, packRecord, restoredWav, loopAsset: parsed.loopAsset || null };
  }

  async function deletePack(packId, opts = {}) {
    if (!packId) return false;
    const cleanupUnusedMedia = opts.cleanupUnusedMedia !== false;

    const targetPack = await idbGet(STORE_PACKS, packId).catch(() => null);
    await idbDelete(STORE_PACKS, packId).catch(() => {});

    if (cleanupUnusedMedia && targetPack) {
      const remainingPacks = await idbGetAll(STORE_PACKS).catch(() => []);
      const usedHashes = new Set();

      for (const p of Array.isArray(remainingPacks) ? remainingPacks : []) {
        if (Array.isArray(p?.wavMappings)) {
          for (const m of p.wavMappings) {
            if (m?.hash) usedHashes.add(m.hash);
          }
        }
        if (p?.loopMeta?.hash) usedHashes.add(p.loopMeta.hash);
      }

      const candidateHashes = new Set();
      if (Array.isArray(targetPack.wavMappings)) {
        for (const m of targetPack.wavMappings) {
          if (m?.hash) candidateHashes.add(m.hash);
        }
      }
      if (targetPack.loopMeta?.hash) candidateHashes.add(targetPack.loopMeta.hash);

      for (const hash of candidateHashes) {
        if (!usedHashes.has(hash)) {
          await idbDelete(STORE_MEDIA, hash).catch(() => {});
        }
      }
    }

    return true;
  }

  window.MX1ExpansionLoader = {
    FORMAT: MX1_BUNDLE_FORMAT,
    STORE_MEDIA,
    STORE_PACKS,
    collectRackWavAssets,
    buildMx1Bundle,
    downloadMx1JsonFile,
    restorePackWavMappings,
    installBundleToStorageAndRack,
    deletePack,
    listPacks: () => idbGetAll(STORE_PACKS)
  };
})();
