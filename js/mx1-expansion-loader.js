(function () {
  "use strict";

  const DB_NAME = "MX1StyleCreatorDB";
  const DB_VERSION = 2;
  const STORE_MEDIA = "styleMediaAssets";
  const STORE_PACKS = "expansionPacks";
  const MX1_BUNDLE_FORMAT = "mx1-bundle-v1";
  const SF2_CHANNELS = new Set([11, 12, 13, 14, 15, 16]);

  const SX_DB_NAME = "SamplingPadSX_DB";
  const SX_DB_VERSION = 1;
  const SX_STORE_PADS = "pads";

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

  function idbOp(storeName, mode, fn) {
    return openDB().then((db) => new Promise((resolve, reject) => {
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
    }));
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

  function clampSemitones(val) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(-12, Math.min(12, Math.round(n))) : 0;
  }

  async function sha256Hex(buffer) {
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
    const clean = String(base64 || "").includes(",")
      ? String(base64).split(",").pop()
      : String(base64 || "");
    const bin = atob(clean);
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
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: "audio/wav" });
  }

  async function toWavBlob(entry) {
    if (!entry) return null;
    if (entry instanceof Blob) return entry;
    if (entry instanceof ArrayBuffer) return new Blob([entry], { type: "audio/wav" });
    if (Array.isArray(entry)) return new Blob([entry], { type: "audio/wav" });
    if (entry.blob instanceof Blob) return entry.blob;
    if (entry.file instanceof Blob) return entry.file;
    if (entry.arrayBuffer instanceof ArrayBuffer) return new Blob([entry.arrayBuffer], { type: entry.mime || "audio/wav" });
    if (entry.data instanceof Blob) return entry.data;
    if (entry.data instanceof ArrayBuffer) return new Blob([entry.data], { type: entry.mime || "audio/wav" });
    if (Array.isArray(entry.data)) return new Blob([entry.data], { type: entry.mime || "audio/wav" });
    const audioBuf = entry.audioBuffer || entry.buffer;
    if (audioBuf && typeof audioBuf.getChannelData === "function") {
      return audioBufferToWavBlob(audioBuf);
    }
    return null;
  }

  async function collectRackWavAssets(audioEngine, scopeId = null) {
    const rack = audioEngine?.wavRack || null;
    if (rack?._hydratedPromise) {
      await rack._hydratedPromise.catch(() => {});
    }
    const assets = [];
    const seen = new Set();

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
      const hash = entry.hash || entry.params?.hash || (await sha256Hex(buf));
      const params =
        entry.params ||
        (typeof rack?.getParams === "function" ? JSON.parse(JSON.stringify(rack.getParams(ch, note))) : null);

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
      const scopes = [...new Set([scopeId, rack.activeScope, "global"].filter(Boolean))];
      for (const sc of scopes) {
        const list = await rack.exportAssets(sc).catch(() => []);
        for (const item of Array.isArray(list) ? list : []) {
          await addItem(item?.channel, item?.note, item, item?.name);
        }
        if (assets.length) break;
      }
    }

    return assets;
  }

  async function collectRackSf2Assets(audioEngine, scopeId = null) {
    const sf2Rack = audioEngine?.sf2Rack || null;
    if (sf2Rack?._hydratedPromise) {
      await sf2Rack._hydratedPromise.catch(() => {});
    }
    if (!sf2Rack || typeof sf2Rack.exportAssets !== "function") return [];

    const out = [];
    const seen = new Set();
    const scopes = [...new Set([scopeId, sf2Rack.activeScope, "global"].filter(Boolean))];

    for (const sc of scopes) {
      const list = await sf2Rack.exportAssets(sc).catch(() => []);
      for (const item of Array.isArray(list) ? list : []) {
        const ch = Number(item?.channel);
        if (!SF2_CHANNELS.has(ch) || !item?.buffer) continue;
        const buf = item.buffer instanceof ArrayBuffer ? item.buffer : item.buffer.buffer;
        if (!buf || !buf.byteLength) continue;
        const hash = item.hash || item.meta?.hash || (await sha256Hex(buf));
        const key = `${ch}:${hash}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          channel: ch,
          note: null,
          name: item.name || `ch${ch}.sf2`,
          mime: item.mime || "application/x-soundfont",
          size: buf.byteLength,
          hash,
          buffer: buf,
          params: item.params || item.meta || null,
          meta: item.meta || item.params || null
        });
      }
      if (out.length) break;
    }
    return out;
  }

  function normalizeStylePackage(stylePkg, packId) {
    const raw = stylePkg && typeof stylePkg === "object" ? stylePkg : {};
    const meta = raw.meta || raw;
    const arrangement = raw.arrangement || raw;
    const mixer = raw.mixer || raw;

    return {
      format: raw.format || "mx1-style-v1",
      exportedAt: raw.exportedAt || new Date().toISOString(),
      meta: {
        ...(typeof raw.meta === "object" ? raw.meta : {}),
        styleId: meta.styleId || null,
        styleName: meta.styleName || raw.styleName || "mx1_style",
        tempo: meta.tempo ?? raw.tempo ?? 120,
        timeSignature: meta.timeSignature || raw.timeSignature || "4/4",
        currentSection: meta.currentSection || raw.currentSection || "MAIN A",
        currentChord: meta.currentChord || raw.currentChord || "C",
        activePresetId: meta.activePresetId ?? raw.activePresetId ?? null,
        activePackId: packId
      },
      arrangement: {
        sectionBars: {
          "INTRO A": 2,
          "MAIN A": 2,
          "MAIN B": 2,
          "FILL A": 1,
          "BREAK": 1,
          "ENDING A": 2,
          ...(arrangement.sectionBars || {})
        }
      },
      mixer: {
        channelPrograms: { ...(mixer.channelPrograms || {}) },
        channelBanks: { ...(mixer.channelBanks || {}) },
        channelEditConfig: JSON.parse(JSON.stringify(mixer.channelEditConfig || {})),
        channelRules: JSON.parse(JSON.stringify(mixer.channelRules || {})),
        channelFx: JSON.parse(JSON.stringify(mixer.channelFx || {})),
        channelSf2: JSON.parse(JSON.stringify(mixer.channelSf2 || {})),
        drumNoteVolumes: { ...(mixer.drumNoteVolumes || {}) },
        mutedChannels: Array.isArray(mixer.mutedChannels) ? mixer.mutedChannels.map(Number) : [],
        soloChannels: Array.isArray(mixer.soloChannels) ? mixer.soloChannels.map(Number) : [],
        ...(mixer.samplingPadSX ? { samplingPadSX: JSON.parse(JSON.stringify(mixer.samplingPadSX)) } : {})
      },
      patterns: JSON.parse(JSON.stringify(raw.patterns || {}))
    };
  }

  function mergeStylePreservingOts(stylePkg, packId) {
    const normalized = normalizeStylePackage(stylePkg, packId);
    const currentOtsId = window.otsState?.activePresetId ?? window.activeOtsPresetId ?? null;
    if (currentOtsId != null && normalized.meta.activePresetId == null) {
      normalized.meta.activePresetId = currentOtsId;
    }
    return normalized;
  }

  async function buildMx1Bundle({ stylePkg, audioEngine, creatorState = null, loopInfo = null, title = "", scopeId = null }) {
    const packTitle = title || stylePkg?.meta?.styleName || "mx1_style";
    const safeName = String(packTitle).toLowerCase().replace(/[^a-z0-9-_]+/gi, "_") || "mx1_style";
    const packId = stylePkg?.meta?.activePackId || scopeId || `pack_${safeName}_${Date.now().toString(36)}`;

    const rawAssets = await collectRackWavAssets(audioEngine, packId);
    const rawSf2Assets = await collectRackSf2Assets(audioEngine, packId);
    const samples = {};
    const wavMappings = [];
    const sf2Mappings = [];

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

    for (const sf2 of rawSf2Assets) {
      if (!samples[sf2.hash]) {
        samples[sf2.hash] = {
          hash: sf2.hash,
          name: sf2.name,
          mime: sf2.mime || "application/x-soundfont",
          size: sf2.size,
          base64: arrayBufferToBase64(sf2.buffer)
        };
      }
      sf2Mappings.push({
        channel: sf2.channel,
        note: null,
        hash: sf2.hash,
        name: sf2.name,
        params: sf2.params || null,
        meta: sf2.meta || null
      });
    }

    let loopAsset = null;
    if (loopInfo?.blob || loopInfo?.audioBuffer || loopInfo?.base64) {
      const loopBlob = loopInfo.blob || audioBufferToWavBlob(loopInfo.audioBuffer);
      const buf = loopBlob
        ? await loopBlob.arrayBuffer()
        : (loopInfo.base64 ? Uint8Array.from(atob(loopInfo.base64), (c) => c.charCodeAt(0)).buffer : null);
      if (buf && buf.byteLength) {
        const hash = loopInfo.hash || (await sha256Hex(buf));
        loopAsset = {
          hash,
          name: loopInfo.name || "loop.wav",
          mime: loopBlob?.type || loopInfo.mime || "audio/wav",
          size: buf.byteLength,
          isLooping: Boolean(loopInfo.isLooping),
          base64: arrayBufferToBase64(buf)
        };
      }
    }

    const normalizedStyle = mergeStylePreservingOts(stylePkg, packId);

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
          sf2MappingCount: sf2Mappings.length,
          hasLoop: Boolean(loopAsset)
        },
        style: normalizedStyle,
        creatorState: creatorState || null,
        wavMappings,
        sf2Mappings,
        samples,
        loopAsset
      }
    };
  }

  function downloadMx1JsonFile(bundle, safeName = "mx1_style") {
    const fileName = safeName.endsWith(".mx1.json") ? safeName : `${safeName}.mx1.json`;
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

  async function restoreWavMappingsFromCache(wavMappings, audioEngine, inlineSamples = null, scopeId = null) {
    const rack = audioEngine?.wavRack;
    if (!rack?.loadWavFile || !Array.isArray(wavMappings) || !wavMappings.length) return 0;

    let restored = 0;
    for (const map of wavMappings) {
      if (!map?.hash) continue;
      const smp = inlineSamples?.[map.hash] || await idbGet(STORE_MEDIA, map.hash).catch(() => null);
      if (!smp?.base64) continue;
      const blob = base64ToBlob(smp.base64, smp.mime || "audio/wav");
      const wavFile = new File([blob], map.name || smp.name || "sample.wav", { type: smp.mime || "audio/wav" });
      await rack.loadWavFile(Number(map.channel), normalizeNote(map.note), wavFile, {
        preserveParams: map.params || null,
        scope: scopeId || rack.activeScope
      });
      restored++;
    }
    if (audioEngine?.ctx) rack.decodePendingBuffers?.(audioEngine.ctx);
    return restored;
  }

  async function restoreSxKitsFromCache(sxKitMappings, inlineSamples = null, audioEngine = null) {
    if (!Array.isArray(sxKitMappings) || !sxKitMappings.length) return 0;
    const entries = [];

    for (const map of sxKitMappings) {
      if (!map?.hash) continue;
      const smp = inlineSamples?.[map.hash] || await idbGet(STORE_MEDIA, map.hash).catch(() => null);
      if (!smp?.base64) continue;
      const buf = await base64ToBlob(smp.base64, smp.mime || "audio/wav").arrayBuffer();
      const kit = Number(map.kit) || 1;
      const padIndex = Number(map.padIndex) || 0;
      entries.push({
        kit,
        padIndex,
        channel: Number(map.channel) === 9 ? 9 : 10,
        note: normalizeNote(map.note),
        name: map.params?.name || map.name || `PAD ${padIndex + 1}`,
        fileName: map.name || `kit${kit}_pad${padIndex + 1}.wav`,
        volume: Number(map.params?.volume ?? 1.0),
        rawArrayBuffer: buf,
        loop: Boolean(map.params?.loop),
        pitchSemitones: clampSemitones(map.params?.pitchSemitones ?? 0)
      });
    }
    if (!entries.length) return 0;

    const sx = audioEngine?.samplingPadSX || window.__mx1SamplingPadSX;
    if (typeof sx?.restoreKitsFromEntries === "function") {
      return sx.restoreKitsFromEntries(entries);
    }

    const db = await openSxDB();
    if (!db || !db.objectStoreNames.contains(SX_STORE_PADS)) return 0;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(SX_STORE_PADS, "readwrite");
        const store = tx.objectStore(SX_STORE_PADS);
        for (const e of entries) {
          store.put({
            id: `${e.kit}-${e.padIndex}`,
            kit: e.kit,
            padIndex: e.padIndex,
            channel: e.channel,
            note: e.note,
            name: e.name,
            fileName: e.fileName,
            volume: e.volume,
            sourceType: "custom",
            rawArrayBuffer: e.rawArrayBuffer,
            loop: e.loop,
            pitchSemitones: e.pitchSemitones,
            pitch: Math.pow(2, e.pitchSemitones / 12)
          });
        }
        tx.oncomplete = () => resolve(entries.length);
        tx.onerror = () => resolve(0);
      } catch (_) {
        resolve(0);
      }
    });
  }

  async function restoreSf2MappingsFromCache(sf2Mappings, audioEngine, inlineSamples = null, scopeId = null) {
    const sf2Rack = audioEngine?.sf2Rack;
    if (!sf2Rack?.loadSf2File || !Array.isArray(sf2Mappings) || !sf2Mappings.length) return 0;
    if (sf2Rack._hydratedPromise) await sf2Rack._hydratedPromise.catch(() => {});

    const scope = scopeId || sf2Rack.activeScope || "global";
    let restored = 0;

    for (const map of sf2Mappings) {
      const ch = Number(map?.channel);
      if (!SF2_CHANNELS.has(ch) || !map?.hash) continue;
      const smp = inlineSamples?.[map.hash] || await idbGet(STORE_MEDIA, map.hash).catch(() => null);
      if (!smp?.base64) continue;
      const blob = base64ToBlob(smp.base64, smp.mime || "application/x-soundfont");
      const sf2File = new File([blob], map.name || smp.name || `ch${ch}.sf2`, {
        type: smp.mime || "application/x-soundfont"
      });
      const saved = await sf2Rack.loadSf2File(ch, sf2File, {
        hash: map.hash,
        preserveParams: map.meta || map.params || null,
        scope
      });
      if (saved && audioEngine) {
        audioEngine.channelSf2 = audioEngine.channelSf2 || {};
        audioEngine.channelSf2[ch] = saved;
        restored++;
      }
    }
    return restored;
  }

  async function installBundleToStorageAndRack(parsed, fileName, audioEngine, applyStyleFn) {
    const stylePkg = parsed.style || parsed.styleData;
    if (!stylePkg) throw new Error("El paquete no contiene datos de estilo.");

    const packId = parsed.pack?.packId || stylePkg.meta?.activePackId || `pack_${Date.now()}`;
    const samples = parsed.samples && typeof parsed.samples === "object" ? { ...parsed.samples } : {};
    if (parsed.sf2Samples && typeof parsed.sf2Samples === "object") {
      Object.assign(samples, parsed.sf2Samples);
    }
    const sampleEntries = Object.values(samples);

    for (const smp of sampleEntries) {
      if (!smp?.hash || !smp?.base64) continue;
      await idbPut(STORE_MEDIA, {
        hash: smp.hash,
        name: smp.name || `${smp.hash}.bin`,
        mime: smp.mime || "application/octet-stream",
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
        isLooping: Boolean(parsed.loopAsset.isLooping)
      };
    }

    const title = parsed.pack?.title || stylePkg.meta?.styleName || String(fileName || "mx1_style").replace(/(\.mx1)?\.json$/i, "");
    const wavMappings = Array.isArray(parsed.wavMappings) ? parsed.wavMappings : [];
    const sxKitMappings = Array.isArray(parsed.sxKitMappings) ? parsed.sxKitMappings : [];
    const sf2Mappings = Array.isArray(parsed.sf2Mappings) ? parsed.sf2Mappings : [];
    const sxKitPkg = parsed.sxKit || stylePkg?.sxKit || null;

    const packRecord = {
      packId,
      title,
      fileName: fileName || `${title}.mx1.json`,
      installedAt: new Date().toLocaleString(),
      installedAtMs: Date.now(),
      sampleCount: sampleEntries.length,
      wavMappingCount: wavMappings.length,
      sxKitMappingCount: sxKitMappings.length || (Array.isArray(sxKitPkg?.pads) ? sxKitPkg.pads.filter((p) => p?.audioBase64).length : 0),
      sf2MappingCount: sf2Mappings.length,
      hasLoop: Boolean(loopMeta),
      wavMappings,
      sxKitMappings,
      sf2Mappings,
      sxKit: sxKitPkg,
      loopMeta,
      creatorState: parsed.creatorState || null,
      styleData: mergeStylePreservingOts(stylePkg, packId)
    };

    await idbPut(STORE_PACKS, packRecord).catch(() => {});

    const rack = audioEngine?.wavRack;
    const sf2Rack = audioEngine?.sf2Rack;
    if (rack?._hydratedPromise) await rack._hydratedPromise.catch(() => {});
    if (sf2Rack?._hydratedPromise) await sf2Rack._hydratedPromise.catch(() => {});
    if (rack?.setScope) rack.setScope(packId);
    if (sf2Rack?.setScope) sf2Rack.setScope(packId);

    let restoredSxKits = await restoreSxKitsFromCache(sxKitMappings, samples, audioEngine);

    if (typeof applyStyleFn === "function") {
      const ok = await applyStyleFn(packRecord.styleData, title, packRecord);
      if (!ok) {
        return {
          ok: false,
          packRecord,
          loopAsset: parsed.loopAsset || null,
          restoredWav: 0,
          restoredSxKits,
          restoredSf2: 0
        };
      }
    }

    if (rack?.setScope) rack.setScope(packId);
    if (sf2Rack?.setScope) sf2Rack.setScope(packId);

    const restoredWav = await restoreWavMappingsFromCache(wavMappings, audioEngine, samples, packId);
    const restoredSf2 = await restoreSf2MappingsFromCache(sf2Mappings, audioEngine, samples, packId);

    const sxState = parsed.creatorState?.samplingPadSX || packRecord.styleData?.mixer?.samplingPadSX || null;
    if (sxState) window.__mx1SamplingPadSXState = sxState;

    const sx = audioEngine?.samplingPadSX || window.__mx1SamplingPadSX;
    if (sxKitPkg && Array.isArray(sxKitPkg.pads) && typeof sx?.importKitPackage === "function") {
      const targetKit = sxKitPkg.kitId || sxState?.currentKit || sx.currentKit || 1;
      await sx.importKitPackage(sxKitPkg, { targetKit, loadAfter: true }).catch(() => {});
      if (!restoredSxKits) {
        restoredSxKits = sxKitPkg.pads.filter((p) => p?.audioBase64).length;
      }
    }
    if (sx?.applyState && sxState) {
      try { sx.applyState(sxState, { notify: false }); } catch (_) {}
    }
    if (sx && typeof sx.loadKit === "function") {
      await sx.loadKit(sxState?.currentKit || sxKitPkg?.kitId || sx.currentKit || 1).catch(() => {});
    }

    if (rack?.setScope) rack.setScope(packId);
    if (sf2Rack?.setScope) sf2Rack.setScope(packId);

    return {
      ok: true,
      packRecord,
      loopAsset: parsed.loopAsset || null,
      restoredWav,
      restoredSxKits,
      restoredSf2
    };
  }

  async function getPack(packId) {
    if (!packId) return null;
    return idbGet(STORE_PACKS, packId).catch(() => null);
  }

  async function restorePackWavMappings(packOrId, audioEngine, inlineSamples = null) {
    const pack = typeof packOrId === "string" ? await getPack(packOrId) : packOrId;
    if (!pack) return 0;
    const packId = pack.packId;
    const rack = audioEngine?.wavRack;
    const sf2Rack = audioEngine?.sf2Rack;
    if (rack?._hydratedPromise) await rack._hydratedPromise.catch(() => {});
    if (sf2Rack?._hydratedPromise) await sf2Rack._hydratedPromise.catch(() => {});
    if (rack?.setScope) rack.setScope(packId);
    if (sf2Rack?.setScope) sf2Rack.setScope(packId);

    const wavCount = await restoreWavMappingsFromCache(
      pack.wavMappings || [],
      audioEngine,
      inlineSamples || pack.samples || null,
      packId
    );
    let sxCount = await restoreSxKitsFromCache(
      pack.sxKitMappings || [],
      inlineSamples || pack.samples || null,
      audioEngine
    );
    const sx = audioEngine?.samplingPadSX || window.__mx1SamplingPadSX;
    if (!sxCount && pack.sxKit?.pads?.length && typeof sx?.importKitPackage === "function") {
      await sx.importKitPackage(pack.sxKit, { targetKit: pack.sxKit.kitId || 1, loadAfter: true }).catch(() => {});
      sxCount = pack.sxKit.pads.filter((p) => p?.audioBase64).length;
    }
    const sf2Count = await restoreSf2MappingsFromCache(
      pack.sf2Mappings || [],
      audioEngine,
      inlineSamples || pack.samples || null,
      packId
    );
    return wavCount + sxCount + sf2Count;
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
        for (const list of [p?.wavMappings, p?.sxKitMappings, p?.sf2Mappings]) {
          if (Array.isArray(list)) {
            for (const m of list) {
              if (m?.hash) usedHashes.add(m.hash);
            }
          }
        }
        if (p?.loopMeta?.hash) usedHashes.add(p.loopMeta.hash);
      }

      const candidateHashes = new Set();
      for (const list of [targetPack.wavMappings, targetPack.sxKitMappings, targetPack.sf2Mappings]) {
        if (Array.isArray(list)) {
          for (const m of list) {
            if (m?.hash) candidateHashes.add(m.hash);
          }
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
    restoreWavMappingsFromCache,
    restoreSxKitsFromCache,
    restoreSf2MappingsFromCache,
    installBundleToStorageAndRack,
    savePackRecord: (rec) => idbPut(STORE_PACKS, rec),
    getPack,
    restorePackWavMappings,
    deletePack,
    listPacks: () => idbGetAll(STORE_PACKS)
  };
})();
