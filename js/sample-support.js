(function () {
  "use strict";

  const clampNum = (v, min, max, fallback = min) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  function createLayerId() {
    return `lyr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  /**
   * Soporte y editor dedicado para Samples (WAV, SF2, capas de Pad y piezas de batería).
   * Mantiene la edición de muestras separada del motor principal y del soporte Style.
   */
  class SampleSupport {
    constructor(audioEngine = null) {
      this.audio = audioEngine || window.audioEngine || null;
      this.sampleLibrary = [];
      this.padLayers = Array.from({ length: 4 }, () => []);
      this.drumPieceEditors = {};
      this.channelSamples = {};
      this.channelWavSamples = [];
      this.sf2Banks = [];
      this.activeSf2BankId = null;
      this.sf2Assignments = { r1: 0, r2: 0, left: 0 };
    }

    attachAudio(audioEngine) {
      if (!audioEngine) return;
      this.audio = audioEngine;
      this.syncFromAudio();
    }

    syncFromAudio() {
      if (!this.audio) return;
      if (Array.isArray(this.audio.sampleLibrary)) {
        this.sampleLibrary = this.audio.sampleLibrary;
      }
      if (Array.isArray(this.audio.channelWavSamples)) {
        this.channelWavSamples = this.audio.channelWavSamples;
      }
      if (Array.isArray(this.audio.sf2Banks)) {
        this.sf2Banks = this.audio.sf2Banks;
      }
      if (this.audio.activeSf2BankId !== undefined) {
        this.activeSf2BankId = this.audio.activeSf2BankId;
      }
      if (this.audio.sf2Assignments && typeof this.audio.sf2Assignments === "object") {
        this.sf2Assignments = this.audio.sf2Assignments;
      }
      if (this.audio.channelSamples && typeof this.audio.channelSamples === "object") {
        this.channelSamples = this.audio.channelSamples;
      }
    }

    refreshLibrary() {
      this.syncFromAudio();
      const map = new Map();

      (this.channelWavSamples || []).forEach((wav) => {
        const uid = `chwav:${wav.id}`;
        map.set(uid, {
          uid,
          kind: "wav",
          wavId: wav.id,
          name: `[WAV] ${wav.name || wav.id}`,
          rootKey: clampNum(wav.rootKey ?? 60, 0, 127, 60)
        });
      });

      (this.sf2Banks || []).forEach((bank) => {
        (bank.presets || []).forEach((preset, pIdx) => {
          const uid = `sf2:${bank.id}:${pIdx}`;
          map.set(uid, {
            uid,
            kind: "sf2",
            bankId: bank.id,
            presetIndex: pIdx,
            name: `[SF2] ${bank.name} - ${preset.name || `Preset ${pIdx}`}`,
            rootKey: 60
          });
        });
      });

      (this.audio?.sampleLibrary || []).forEach((item) => {
        if (item && item.uid && !map.has(item.uid)) {
          map.set(item.uid, item);
        }
      });

      this.sampleLibrary = Array.from(map.values());
      if (this.audio) {
        this.audio.sampleLibrary = this.sampleLibrary;
      }
      return this.sampleLibrary;
    }

    getLibrary() {
      this.refreshLibrary();
      return this.sampleLibrary;
    }

    getPadLayers(slotIdx) {
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      if (typeof this.audio?.getPadLayers === "function") {
        this.padLayers[idx] = this.audio.getPadLayers(idx);
      }
      return this.padLayers[idx] || [];
    }

    addSampleToPad(slotIdx, layerSpec = {}) {
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      const current = [...this.getPadLayers(idx)];
      if (current.length >= 3) return current;

      const newLayer = {
        id: layerSpec.id || createLayerId(),
        uid: layerSpec.uid || "",
        sourceType: layerSpec.sourceType || "wav",
        wavId: layerSpec.wavId || "",
        bankId: layerSpec.bankId || "",
        presetIndex: layerSpec.presetIndex ?? -1,
        name: layerSpec.name || `Layer ${current.length + 1}`,
        volume: clampNum(layerSpec.volume ?? 0.85, 0, 1.2, 0.85),
        pitchSemis: Math.round(clampNum(layerSpec.pitchSemis ?? 0, -24, 24, 0)),
        rootKey: Math.round(clampNum(layerSpec.rootKey ?? 60, 0, 127, 60)),
        mute: Boolean(layerSpec.mute)
      };

      current.push(newLayer);
      this.padLayers[idx] = current;

      if (typeof this.audio?.setPadLayers === "function") {
        this.audio.setPadLayers(idx, current);
      } else if (typeof this.audio?.addSampleToPad === "function") {
        this.audio.addSampleToPad(idx, newLayer);
      }
      return current;
    }

    updatePadLayer(slotIdx, layerId, patch = {}) {
      const idx = Math.round(clampNum(slotIdx, 0, 3, 0));
      const layers = this.getPadLayers(idx);
      const target = layers.find((l) => l.id === layerId);
      if (!target) return null;

      if (typeof patch.volume === "number") {
        target.volume = clampNum(patch.volume, 0, 1.2, target.volume);
      }
      if (typeof patch.pitchSemis === "number") {
        target.pitchSemis = Math.round(clampNum(patch.pitchSemis, -24, 24, target.pitchSemis));
      }
      if (typeof patch.rootKey === "number") {
        target.rootKey = Math.round(clampNum(patch.rootKey, 0, 127, target.rootKey));
      }
      if (typeof patch.mute === "boolean") {
        target.mute = patch.mute;
      }

      this.padLayers[idx] = layers;
      if (typeof this.audio?.updatePadLayer === "function") {
        this.audio.updatePadLayer(idx, layerId, patch);
      }
      return target;
    }

    getSpd20NoteConfig(note) {
      const midi = Math.round(clampNum(note, 0, 127, 36));
      if (!this.drumPieceEditors[midi]) {
        const fromAudio = typeof this.audio?.getSpd20NoteConfig === "function"
          ? this.audio.getSpd20NoteConfig(midi)
          : null;
        this.drumPieceEditors[midi] = {
          gain: clampNum(fromAudio?.gain ?? 1.0, 0, 1.5, 1.0),
          tuneSemis: Math.round(clampNum(fromAudio?.tuneSemis ?? 0, -24, 24, 0)),
          rootKey: Math.round(clampNum(fromAudio?.rootKey ?? midi, 0, 127, midi)),
          mute: Boolean(fromAudio?.mute)
        };
      }
      return this.drumPieceEditors[midi];
    }

    updateSpd20NoteConfig(note, patch = {}) {
      const midi = Math.round(clampNum(note, 0, 127, 36));
      const current = this.getSpd20NoteConfig(midi);
      const next = {
        ...current,
        gain: patch.gain !== undefined ? clampNum(patch.gain, 0, 1.5, current.gain) : current.gain,
        tuneSemis: patch.tuneSemis !== undefined ? Math.round(clampNum(patch.tuneSemis, -24, 24, current.tuneSemis)) : current.tuneSemis,
        rootKey: patch.rootKey !== undefined ? Math.round(clampNum(patch.rootKey, 0, 127, current.rootKey)) : current.rootKey,
        mute: patch.mute !== undefined ? Boolean(patch.mute) : current.mute
      };
      this.drumPieceEditors[midi] = next;

      if (typeof this.audio?.updateSpd20NoteConfig === "function") {
        this.audio.updateSpd20NoteConfig(midi, next);
      }
      return next;
    }

    setDrumWavParams(note, params = {}) {
      const midi = Math.round(clampNum(note, 0, 127, 36));
      const patch = {};
      if (typeof params.pitchSemis === "number") patch.tuneSemis = params.pitchSemis;
      if (typeof params.tuneSemis === "number") patch.tuneSemis = params.tuneSemis;
      if (typeof params.gain === "number") patch.gain = params.gain;
      if (typeof params.mute === "boolean") patch.mute = params.mute;
      this.updateSpd20NoteConfig(midi, patch);

      if (typeof this.audio?.setDrumWavParams === "function") {
        this.audio.setDrumWavParams(midi, params);
      }
    }

    async loadDrumWavFile(note, file) {
      if (!file) return null;
      const midi = Math.round(clampNum(note, 0, 127, 36));
      let result = null;
      if (typeof this.audio?.loadDrumWavFile === "function") {
        result = await this.audio.loadDrumWavFile(midi, file);
      }
      this.refreshLibrary();
      return result;
    }

    async loadChannelWavFile(ch, file, rootKey = 60) {
      if (!file) return null;
      const channel = Math.round(clampNum(ch, 1, 16, 1));
      const rk = Math.round(clampNum(rootKey, 0, 127, 60));
      let result = null;
      if (typeof this.audio?.loadChannelWavFile === "function") {
        result = await this.audio.loadChannelWavFile(channel, file, rk);
      }
      this.refreshLibrary();
      return result;
    }
  }

  const instance = new SampleSupport();
  window.SampleSupport = SampleSupport;
  window.sampleSupport = instance;
  window.SampleEditorSupport = instance;
  window.SampleEngine = instance;
})();
