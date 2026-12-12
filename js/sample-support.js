(function () {
  "use strict";

  const SAMPLE_LIBRARY = [
    {
      id: "kick_punch",
      name: "Kick Punch",
      channel: 10,
      midiNote: 36,
      category: "Drums",
      gain: 0.95
    },
    {
      id: "snare_tight",
      name: "Snare Tight",
      channel: 10,
      midiNote: 38,
      category: "Drums",
      gain: 0.85
    },
    {
      id: "hat_closed",
      name: "Closed Hi-Hat",
      channel: 10,
      midiNote: 42,
      category: "Drums",
      gain: 0.65
    },
    {
      id: "bass_finger_c2",
      name: "Finger Bass C2",
      channel: 11,
      midiNote: 36,
      category: "Bass",
      gain: 0.9
    },
    {
      id: "chord_acmp_c4",
      name: "Acmp Chord C4",
      channel: 12,
      midiNote: 60,
      category: "Acmp",
      gain: 0.8
    }
  ];

  class SampleSupport {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this.samples = SAMPLE_LIBRARY.slice();
      this.customBuffers = new Map();
    }

    listSamples(channel = null) {
      if (channel === null || channel === undefined) {
        return this.samples.slice();
      }
      const ch = Number(channel);
      return this.samples.filter((s) => Number(s.channel) === ch);
    }

    async registerAudioFile(id, file) {
      if (!id || !file || !this.audio || typeof this.audio.ensureContext !== "function") {
        return false;
      }
      const ctx = this.audio.ensureContext();
      if (!ctx || typeof ctx.decodeAudioData !== "function") return false;

      try {
        const arrBuf = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrBuf);
        this.customBuffers.set(String(id), decoded);
        return true;
      } catch (_) {
        return false;
      }
    }

    playSample(idOrNote, velocity = 100, channel = 10) {
      if (!this.audio) return false;
      const ctx = typeof this.audio.ensureContext === "function" ? this.audio.ensureContext() : null;
      const velScale = Math.max(0.05, Math.min(1.5, (Number(velocity) || 100) / 100));

      const customBuf = this.customBuffers.get(String(idOrNote));
      if (customBuf && ctx) {
        try {
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = customBuf;
          gain.gain.value = 0.9 * velScale;
          const dest = this.audio.acmpGain || this.audio.masterGain || ctx.destination;
          src.connect(gain);
          gain.connect(dest);
          src.start(ctx.currentTime);
          return true;
        } catch (_) {
          return false;
        }
      }

      if (Number(channel) === 10 || Number(channel) === 9) {
        const note = typeof idOrNote === "number"
          ? idOrNote
          : (this.samples.find((s) => s.id === idOrNote)?.midiNote ?? 36);
        if (typeof this.audio.playDrum === "function") {
          this.audio.playDrum(note, velocity);
          return true;
        }
      }

      return false;
    }
  }

  window.SampleSupport = SampleSupport;
})();
