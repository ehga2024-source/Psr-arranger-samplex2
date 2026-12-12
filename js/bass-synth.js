(function () {
  "use strict";

  function midiToFreq(midi) {
    const m = Math.max(12, Math.min(120, Number(midi) || 48));
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  class InternalBassSynth {
    constructor(opts = {}) {
      this.audio = opts.audio || null;
      this.ctx = null;
      this.compressor = null;
      this.makeupGain = null;
      this.shaper = null;

      // Ajustes del compresor y del timbre de bajo
      this.config = {
        threshold: -18,     // dB donde empieza a comprimir
        knee: 12,           // transicion suave
        ratio: 4.5,         // compresion firme para nivelar notas C, E, G
        attack: 0.004,      // ataque rapido para dejar pasar el golpe inicial
        release: 0.14,      // recuperacion fluida sin bombear feo
        makeupGain: 1.35,   // compensacion de volumen tras comprimir
        subLevel: 0.55,     // sub-oscilador una octava abajo
        bodyLevel: 0.75,    // oscilador principal (saw/triangle)
        filterCutoff: 680,  // frecuencia base del filtro pasa-bajos (Hz)
        filterEnvAmt: 1150, // golpe de filtro en el ataque
        filterQ: 2.2,       // resonancia moderada
        drive: 0.18         // saturacion suave armonica
      };
    }

    _ensureGraph() {
      const baseAudio = this.audio || window.audioEngine || window.audio || null;
      const ctx = baseAudio?.ctx || baseAudio?.audioCtx || window._scBassCtx || null;
      if (!ctx) return null;

      this.ctx = ctx;
      if (this.compressor && this.compressor.context === ctx) {
        return { ctx, input: this.shaper || this.compressor };
      }

      // Curva de saturacion suave para dar armónicos graves audibles en parlantes pequeños
      const shaper = ctx.createWaveShaper();
      const samples = 256;
      const curve = new Float32Array(samples);
      const amt = Math.max(0.01, Math.min(0.9, this.config.drive));
      for (let i = 0; i < samples; i++) {
        const x = (i * 2) / samples - 1;
        curve[i] = ((3 + amt * 20) * x * 20 * (Math.PI / 180)) / (Math.PI + amt * 20 * Math.abs(x));
      }
      shaper.curve = curve;
      shaper.oversample = "2x";

      // Compresor dinamico para bajo parejo y fluido
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = this.config.threshold;
      compressor.knee.value = this.config.knee;
      compressor.ratio.value = this.config.ratio;
      compressor.attack.value = this.config.attack;
      compressor.release.value = this.config.release;

      const makeupGain = ctx.createGain();
      makeupGain.gain.value = this.config.makeupGain;

      const dest = baseAudio?.acmpGain || baseAudio?.masterGain || ctx.destination;

      shaper.connect(compressor);
      compressor.connect(makeupGain);
      makeupGain.connect(dest);

      this.shaper = shaper;
      this.compressor = compressor;
      this.makeupGain = makeupGain;

      return { ctx, input: shaper };
    }

    setConfig(patch = {}) {
      this.config = { ...this.config, ...patch };
      if (this.compressor && this.ctx) {
        const now = this.ctx.currentTime;
        if (patch.threshold !== undefined) this.compressor.threshold.setTargetAtTime(this.config.threshold, now, 0.01);
        if (patch.knee !== undefined) this.compressor.knee.setTargetAtTime(this.config.knee, now, 0.01);
        if (patch.ratio !== undefined) this.compressor.ratio.setTargetAtTime(this.config.ratio, now, 0.01);
        if (patch.attack !== undefined) this.compressor.attack.setTargetAtTime(this.config.attack, now, 0.01);
        if (patch.release !== undefined) this.compressor.release.setTargetAtTime(this.config.release, now, 0.01);
        if (patch.makeupGain !== undefined && this.makeupGain) {
          this.makeupGain.gain.setTargetAtTime(this.config.makeupGain, now, 0.01);
        }
      }
    }

    async playNote(midiNote, durationSec = 0.25, velocity = 100, prog = 33) {
      const graph = this._ensureGraph();
      if (!graph) return false;
      const { ctx, input } = graph;

      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        try { await ctx.resume(); } catch (_) {}
      }

      const now = ctx.currentTime;
      const dur = Math.max(0.07, Number(durationSec) || 0.25);
      const velNorm = Math.max(0.08, Math.min(1.25, (Number(velocity) || 100) / 100));

      const mainFreq = midiToFreq(midiNote);
      const subFreq = midiToFreq(Number(midiNote) - 12);

      // Oscilador principal: cambia sutilmente el timbre segun el programa (33 Finger, 34 Pick, 38 Synth)
      const oscMain = ctx.createOscillator();
      oscMain.type = Number(prog) === 38 ? "sawtooth" : (Number(prog) === 34 ? "sawtooth" : "triangle");
      oscMain.frequency.setValueAtTime(mainFreq, now);

      // Sub-oscilador senoidal para solidez en graves
      const oscSub = ctx.createOscillator();
      oscSub.type = "sine";
      oscSub.frequency.setValueAtTime(subFreq, now);

      // Filtro pasa-bajos con envolvente para articulacion clara
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = Number(prog) === 34 ? Math.max(2.6, this.config.filterQ) : this.config.filterQ;

      const baseCut = Number(prog) === 34 ? this.config.filterCutoff * 1.25 : this.config.filterCutoff;
      const peakCut = Math.min(4200, baseCut + this.config.filterEnvAmt * velNorm);

      filter.frequency.setValueAtTime(Math.max(80, peakCut), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(90, baseCut), now + Math.min(dur * 0.75, 0.16));

      const gainMain = ctx.createGain();
      gainMain.gain.setValueAtTime(this.config.bodyLevel * velNorm, now);

      const gainSub = ctx.createGain();
      gainSub.gain.setValueAtTime(this.config.subLevel * velNorm, now);

      // Envolvente de amplitud fluida para evitar cortes bruscos al enlazar notas
      const env = ctx.createGain();
      const attackSec = 0.005;
      const releaseSec = Math.min(0.05, dur * 0.28);
      const sustainLevel = 0.62 * velNorm;

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.72 * velNorm, now + attackSec);
      env.gain.linearRampToValueAtTime(sustainLevel, now + Math.min(dur * 0.4, 0.08));
      env.gain.setValueAtTime(sustainLevel, now + Math.max(attackSec + 0.01, dur - releaseSec));
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      oscMain.connect(gainMain);
      oscSub.connect(gainSub);
      gainMain.connect(filter);
      gainSub.connect(filter);
      filter.connect(env);
      env.connect(input);

      oscMain.start(now);
      oscSub.start(now);
      oscMain.stop(now + dur + 0.02);
      oscSub.stop(now + dur + 0.02);

      return true;
    }
  }

  window.InternalBassSynth = InternalBassSynth;
})();
