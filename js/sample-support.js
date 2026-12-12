(function () {
  "use strict";

  const clampNum = (v, min, max, fallback = min) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };

  class SampleSupport {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.library = [];
      this.spd20Configs = {};
    }

    attachAudio(audioEngine) {
      this.audio = audioEngine;
      this.refreshLibrary();
    }

    refreshLibrary() {
      const list = [];
      if (this.audio) {
        (this.audio.sf2Banks || []).forEach((bank) => {
          (bank.presets || []).forEach((preset, pIdx) => {
            list.push({
              uid: `sf2:${bank.id}:${pIdx}`,
              type: "sf2",
              name: `${bank.name} - ${preset.name}`,
              bankId: bank.id,
              presetIndex: pIdx,
              rootKey: 60
            });
          });
        });

        (this.audio.channelWavSamples || []).forEach((wav) => {
          list.push({
            uid: `chwav:${wav.id}`,
            type: "wav",
            name: wav.name,
            wavId: wav.id,
            rootKey: wav.rootKey ?? 60
          });
        });
      }
      this.library = list;
      return this.library;
    }

    getLibrary() {
      return this.library;
    }

    getSpd20NoteConfig(note) {
      const n = Math.round(clampNum(note, 0, 127, 36));
      if (!this.spd20Configs[n]) {
        this.spd20Configs[n] = {
          gain: 1.0,
          tuneSemis: 0,
          mute: false
        };
      }
      return this.spd20Configs[n];
    }

    updateSpd20NoteConfig(note, patch = {}) {
      const n = Math.round(clampNum(note, 0, 127, 36));
      const cur = this.getSpd20NoteConfig(n);
      this.spd20Configs[n] = {
        ...cur,
        ...patch,
        gain: clampNum(patch.gain ?? cur.gain, 0, 1.5, 1.0),
        tuneSemis: Math.round(clampNum(patch.tuneSemis ?? cur.tuneSemis, -12, 12, 0)),
        mute: patch.mute !== undefined ? Boolean(patch.mute) : cur.mute
      };
      return this.spd20Configs[n];
    }

    async loadChannelWavFile(ch, file, rootKey = 60) {
      if (!this.audio || typeof this.audio.loadChannelWavFile !== "function") return null;
      const entry = await this.audio.loadChannelWavFile(ch, file, rootKey);
      this.refreshLibrary();
      return entry;
    }

    playChannelSample(ch, midiNote = 60, velocity = 95, durationSec = 0.35) {
      if (!this.audio) return false;
      const sampleMeta = this.audio.getChannelSample?.(ch);
      if (!sampleMeta) return false;

      if (sampleMeta.type === "wav") {
        return Boolean(this.audio.playChannelWavSample?.(ch, midiNote, velocity, "accompaniment"));
      }
      if (sampleMeta.type === "sf2") {
        return Boolean(this.audio.playChannelSf2Preset?.(ch, midiNote, durationSec, velocity, "accompaniment"));
      }
      return false;
    }
  }

  const instance = new SampleSupport(window.audioEngine || null);
  window.SampleSupport = SampleSupport;
  window.sampleSupport = instance;
})();
