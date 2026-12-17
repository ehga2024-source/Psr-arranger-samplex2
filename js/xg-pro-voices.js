(function () {
  "use strict";

  const PRO_XG_VOICES = [
    {
      prog: 0,
      msb: 0,
      lsb: 0,
      name: "Acoustic Grand Piano",
      shortName: "Piano",
      family: "Piano",
      velCurve: 1.0,
      attackSec: 0.005,
      decaySec: 0.28,
      sustainLevel: 0.55,
      releaseSec: 0.62,
      brightness: 0.74,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2
    },
    {
      prog: 12,
      msb: 0,
      lsb: 0,
      name: "Marimba",
      shortName: "Marimba",
      family: "Chromatic Percussion",
      velCurve: 1.05,
      attackSec: 0.003,
      decaySec: 0.14,
      sustainLevel: 0.22,
      releaseSec: 0.26,
      brightness: 0.7,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2
    },
    {
      prog: 27,
      msb: 0,
      lsb: 0,
      name: "Clean Guitar",
      shortName: "Guitar Clean",
      family: "Guitar",
      velCurve: 0.96,
      attackSec: 0.007,
      decaySec: 0.22,
      sustainLevel: 0.62,
      releaseSec: 0.36,
      brightness: 0.64,
      vibratoRate: 4.9,
      vibratoDepth: 0.0015,
      vibratoDelay: 0.14
    },
    {
      prog: 33,
      msb: 0,
      lsb: 0,
      name: "Finger Bass",
      shortName: "Bass",
      family: "Bass",
      velCurve: 1.08,
      attackSec: 0.009,
      decaySec: 0.16,
      sustainLevel: 0.72,
      releaseSec: 0.26,
      brightness: 0.45,
      vibratoRate: 0,
      vibratoDepth: 0,
      vibratoDelay: 0.2
    },
    {
      prog: 65,
      msb: 0,
      lsb: 0,
      name: "Alto Sax",
      shortName: "Sax",
      family: "Reed",
      velCurve: 0.98,
      attackSec: 0.035,
      decaySec: 0.12,
      sustainLevel: 0.82,
      releaseSec: 0.24,
      brightness: 0.76,
      vibratoRate: 5.4,
      vibratoDepth: 0.0034,
      vibratoDelay: 0.12
    },
    {
      prog: 21,
      msb: 0,
      lsb: 0,
      name: "Accordion",
      shortName: "Accordion",
      family: "Accordion",
      velCurve: 0.95,
      attackSec: 0.024,
      decaySec: 0.1,
      sustainLevel: 0.86,
      releaseSec: 0.2,
      brightness: 0.65,
      vibratoRate: 5.1,
      vibratoDepth: 0.002,
      vibratoDelay: 0.15
    },
    {
      prog: 56,
      msb: 0,
      lsb: 0,
      name: "Trumpet",
      shortName: "Trumpet",
      family: "Brass",
      velCurve: 1.02,
      attackSec: 0.032,
      decaySec: 0.12,
      sustainLevel: 0.8,
      releaseSec: 0.2,
      brightness: 0.82,
      vibratoRate: 5.7,
      vibratoDepth: 0.0028,
      vibratoDelay: 0.14
    },
    {
      prog: 57,
      msb: 0,
      lsb: 0,
      name: "Trombone",
      shortName: "Trombone",
      family: "Brass",
      velCurve: 1.0,
      attackSec: 0.04,
      decaySec: 0.14,
      sustainLevel: 0.78,
      releaseSec: 0.24,
      brightness: 0.64,
      vibratoRate: 4.9,
      vibratoDepth: 0.0024,
      vibratoDelay: 0.15
    }
  ];

  const ALLOWED_PROGS = PRO_XG_VOICES.map((v) => v.prog);

  function snapToAllowedProgram(rawProg) {
    const p = Math.max(0, Math.min(127, Math.round(Number(rawProg) || 0)));
    if (ALLOWED_PROGS.includes(p)) return p;

    if (p <= 7) return 0;
    if (p >= 8 && p <= 15) return 12;
    if (p >= 16 && p <= 23) return 21;
    if (p >= 24 && p <= 31) return 27;
    if (p >= 32 && p <= 39) return 33;
    if (p >= 40 && p <= 55) return 57;
    if (p === 56 || (p >= 59 && p <= 60)) return 56;
    if (p === 57 || p === 58 || (p >= 61 && p <= 63)) return 57;
    if (p >= 64 && p <= 79) return 65;
    if (p >= 80 && p <= 87) return 27;
    if (p >= 88 && p <= 103) return 0;
    return 12;
  }

  function getVoiceSpec(prog) {
    const snapped = snapToAllowedProgram(prog);
    return PRO_XG_VOICES.find((v) => v.prog === snapped) || PRO_XG_VOICES[0];
  }

  function midiToFreq(midiNote) {
    return 440 * Math.pow(2, (Number(midiNote) - 69) / 12);
  }

  function clampSafe(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  class ProXgArrangerSynth {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
      this._safetyLimiter = null;
      this._limiterCtx = null;
    }

    _getSafetyDestination(ctx, rawDest) {
      if (!ctx || !rawDest) return rawDest;
      if (this._safetyLimiter && this._limiterCtx === ctx) {
        return this._safetyLimiter;
      }
      try {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.setValueAtTime(-10, ctx.currentTime);
        comp.knee.setValueAtTime(16, ctx.currentTime);
        comp.ratio.setValueAtTime(4, ctx.currentTime);
        comp.attack.setValueAtTime(0.004, ctx.currentTime);
        comp.release.setValueAtTime(0.14, ctx.currentTime);
        comp.connect(rawDest);
        this._safetyLimiter = comp;
        this._limiterCtx = ctx;
        return comp;
      } catch (_) {
        return rawDest;
      }
    }

    _getContextAndBus(bus = "lead") {
      const ctx =
        this.audio?.ctx ||
        window.psrApp?.audio?.ctx ||
        window.__proXgAudioCtx ||
        (window.__proXgAudioCtx = new (window.AudioContext || window.webkitAudioContext)());

      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      const rawMaster =
        (bus === "accompaniment" && (this.audio?.acmpGain || window.psrApp?.audio?.acmpGain)) ||
        this.audio?.masterGain ||
        window.psrApp?.audio?.masterGain ||
        ctx.destination;

      return { ctx, dest: this._getSafetyDestination(ctx, rawMaster) };
    }

    playNote(prog, midiNote, durSec = 0.45, velocity = 100, bus = "lead") {
      const spec = getVoiceSpec(prog);
      const { ctx, dest } = this._getContextAndBus(bus);
      if (!ctx || !dest) return false;

      const now = ctx.currentTime;
      const freq = midiToFreq(clampSafe(midiNote, 21, 108, 60));
      const rawVel = clampSafe(velocity, 1, 127, 96) / 127;
      // Curva perceptiva suave para mejor dinámica entre piano y forte
      const velNorm = clampSafe(Math.pow(rawVel, 0.82) * spec.velCurve, 0.06, 1.15, 0.7);
      const noteDur = clampSafe(durSec, 0.06, 8, 0.42);
      const attack = Math.min(spec.attackSec, noteDur * 0.45);
      const decay = Math.min(spec.decaySec, Math.max(0.02, noteDur * 0.45));
      const release = clampSafe(spec.releaseSec, 0.05, 2.5, 0.3);
      const releaseStart = now + Math.max(attack + 0.01, noteDur);
      const totalEnd = releaseStart + release;

      // Envolvente de amplitud (ADSR)
      const ampGain = ctx.createGain();
      const peakAmp = (bus === "accompaniment" ? 0.22 : 0.26) * Math.min(1.1, velNorm);
      const sustainAmp = Math.max(0.0008, peakAmp * spec.sustainLevel);

      ampGain.gain.setValueAtTime(0.0001, now);
      ampGain.gain.linearRampToValueAtTime(peakAmp, now + attack);
      ampGain.gain.exponentialRampToValueAtTime(Math.max(0.0008, sustainAmp), now + attack + decay);
      ampGain.gain.setValueAtTime(Math.max(0.0008, sustainAmp), Math.max(now + attack + decay + 0.005, releaseStart));
      ampGain.gain.exponentialRampToValueAtTime(0.0001, totalEnd);

      // Filtro paso bajo dinámico según velocidad y timbre
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(this._qFor(spec.prog), now);

      const velFactor = 0.52 + Math.min(1, velNorm) * 0.78;
      const sustainCutoff = clampSafe(freq * (1.8 + spec.brightness * 5.2) * velFactor, 130, 12500, 2200);
      const peakCutoff = clampSafe(
        spec.prog === 56 || spec.prog === 57 || spec.prog === 65
          ? sustainCutoff * (1.15 + velNorm * 0.35)
          : sustainCutoff * (1.45 + velNorm * 0.55),
        180,
        15500,
        3600
      );
      const endCutoff = clampSafe(sustainCutoff * 0.65, 110, 9000, 1400);

      if (spec.prog === 56 || spec.prog === 57) {
        // Vientos metal: entran un poco más oscuros y abren con el ataque
        filter.frequency.setValueAtTime(clampSafe(sustainCutoff * 0.65, 140, 8000, 1500), now);
        filter.frequency.exponentialRampToValueAtTime(peakCutoff, now + attack + 0.02);
      } else {
        filter.frequency.setValueAtTime(peakCutoff, now);
        filter.frequency.exponentialRampToValueAtTime(sustainCutoff, now + attack + decay);
      }
      filter.frequency.setValueAtTime(sustainCutoff, Math.max(now + attack + decay + 0.005, releaseStart));
      filter.frequency.exponentialRampToValueAtTime(endCutoff, totalEnd);

      // Realce de cuerpo/formante opcional para Saxo (65) y Acordeón (21)
      let bodyNode = filter;
      if (spec.prog === 65) {
        const formant = ctx.createBiquadFilter();
        formant.type = "peaking";
        formant.frequency.setValueAtTime(980, now);
        formant.Q.setValueAtTime(2.2, now);
        formant.gain.setValueAtTime(3.5 * Math.min(1, velNorm), now);
        filter.connect(formant);
        bodyNode = formant;
      } else if (spec.prog === 21) {
        const warmth = ctx.createBiquadFilter();
        warmth.type = "lowshelf";
        warmth.frequency.setValueAtTime(260, now);
        warmth.gain.setValueAtTime(2.5, now);
        filter.connect(warmth);
        bodyNode = warmth;
      }

      bodyNode.connect(ampGain);
      ampGain.connect(dest);

      // Vibrato LFO retardado para sonar natural
      let lfo = null;
      let lfoGain = null;
      if (spec.vibratoRate > 0 && spec.vibratoDepth > 0) {
        lfo = ctx.createOscillator();
        lfoGain = ctx.createGain();
        lfo.type = "sine";
        lfo.frequency.setValueAtTime(spec.vibratoRate, now);
        lfoGain.gain.setValueAtTime(0.0001, now);
        lfoGain.gain.setValueAtTime(0.0001, now + spec.vibratoDelay);
        lfoGain.gain.linearRampToValueAtTime(freq * spec.vibratoDepth, now + spec.vibratoDelay + 0.12);
        lfo.connect(lfoGain);
      }

      this._buildVoiceNodes(ctx, filter, spec.prog, freq, Math.min(1.15, velNorm), now, totalEnd, lfoGain);

      if (lfo) {
        lfo.start(now + spec.vibratoDelay);
        lfo.stop(totalEnd + 0.03);
      }

      return true;
    }

    _qFor(prog) {
      switch (prog) {
        case 65: return 2.2;
        case 56: return 2.6;
        case 57: return 1.8;
        case 27: return 1.35;
        case 12: return 1.4;
        default: return 1.05;
      }
    }

    _attachFreq(ctx, osc, baseFreq, now, lfoGain) {
      osc.frequency.setValueAtTime(baseFreq, now);
      if (lfoGain) {
        lfoGain.connect(osc.frequency);
      }
    }

    _buildVoiceNodes(ctx, target, prog, freq, vel, now, endTime, lfoGain) {
      const totalDur = Math.max(0.08, endTime - now);

      const addOsc = (type, mult, detuneCents, gainLevel, durationSec = totalDur, fadeOutSec = 0) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const dur = Math.max(0.04, Math.min(totalDur, durationSec));
        osc.type = type;
        osc.detune.setValueAtTime(detuneCents, now);
        this._attachFreq(ctx, osc, freq * mult, now, lfoGain);

        const peak = Math.max(0.0005, gainLevel);
        g.gain.setValueAtTime(peak, now);
        if (fadeOutSec > 0 && dur > fadeOutSec + 0.01) {
          g.gain.setValueAtTime(peak, now + dur - fadeOutSec);
          g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        }
        osc.connect(g);
        g.connect(target);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      };

      const addTransientClick = (centerHz, qVal, gainLevel, clickDur = 0.016) => {
        const len = Math.max(32, Math.floor(ctx.sampleRate * clickDur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.pow(1 - i / len, 2.2);
          ch[i] = (Math.random() * 2 - 1) * env;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;

        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(clampSafe(centerHz, 200, 9000, 1800), now);
        bp.Q.setValueAtTime(qVal, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(Math.max(0.001, gainLevel * vel), now);

        src.connect(bp);
        bp.connect(g);
        g.connect(target);
        src.start(now);
      };

      switch (prog) {
        case 0: // Acoustic Grand Piano: cuerpo cálido + armónicos que decaen de forma natural
          addOsc("triangle", 1, -1.5, 0.78, totalDur, 0.12);
          addOsc("sine", 2, +2, 0.34 * vel, totalDur * 0.72, 0.12);
          addOsc("sine", 3, +3.5, 0.13 * vel, totalDur * 0.42, 0.08);
          addTransientClick(2100, 1.4, 0.24, 0.013);
          break;

        case 12: // Marimba: resonador fundamental + 4ª armónica corta + ataque de baqueta
          addOsc("sine", 1, 0, 0.9, Math.min(totalDur, 0.55), 0.14);
          addOsc("triangle", 1, 0, 0.25 * vel, Math.min(totalDur, 0.35), 0.1);
          addOsc("sine", 4, 0, 0.26 * vel, Math.min(totalDur, 0.13), 0.06);
          addTransientClick(2500, 2.2, 0.36, 0.011);
          break;

        case 27: // Clean Guitar: timbre limpio tipo chorus con brillo suave
          addOsc("triangle", 1, -3.5, 0.68, totalDur, 0.08);
          addOsc("sine", 1, +4.5, 0.36, totalDur, 0.08);
          addOsc("sine", 2, 0, 0.18 * vel, totalDur * 0.65, 0.08);
          addTransientClick(1750, 1.6, 0.18, 0.014);
          break;

        case 33: // Finger Bass: grave firme + armónico de dedo que se asienta rápido
          addOsc("sine", 1, 0, 0.92, totalDur, 0.07);
          addOsc("triangle", 1, 0, 0.45 * vel, totalDur * 0.85, 0.08);
          addOsc("sine", 2, 0, 0.18 * vel, Math.min(totalDur, 0.22), 0.07);
          addTransientClick(920, 1.8, 0.22, 0.014);
          break;

        case 65: // Alto Sax: lengüeta expresiva con cuerpo medio
          addOsc("sawtooth", 1, -2.5, 0.6, totalDur, 0.07);
          addOsc("square", 1, +3.5, 0.22, totalDur, 0.07);
          addOsc("sine", 2, 0, 0.2 * vel, totalDur, 0.07);
          addTransientClick(1400, 1.5, 0.14, 0.022);
          break;

        case 21: // Accordion: doble lengüeta musette suave
          addOsc("sawtooth", 1, -6.5, 0.44, totalDur, 0.07);
          addOsc("sawtooth", 1, +6.5, 0.44, totalDur, 0.07);
          addOsc("triangle", 1, 0, 0.24, totalDur, 0.07);
          break;

        case 56: // Trumpet: metal brillante y articulado
          addOsc("sawtooth", 1, -1.8, 0.64, totalDur, 0.06);
          addOsc("square", 1, +2.2, 0.26, totalDur, 0.06);
          addOsc("sine", 2, 0, 0.24 * vel, totalDur, 0.06);
          addTransientClick(2900, 2.0, 0.2, 0.018);
          break;

        case 57: // Trombone: metal redondo y con peso grave
          addOsc("sawtooth", 1, -2.5, 0.68, totalDur, 0.07);
          addOsc("triangle", 1, +2.5, 0.36, totalDur, 0.07);
          addOsc("sine", 0.5, 0, 0.2 * vel, totalDur, 0.07);
          break;

        default:
          addOsc("triangle", 1, 0, 0.78, totalDur, 0.08);
          break;
      }
    }
  }

  const restrictedMap = {};
  PRO_XG_VOICES.forEach((v) => {
    restrictedMap[v.prog] = {
      name: v.name,
      shortName: v.shortName,
      family: v.family,
      msb: v.msb,
      lsb: v.lsb
    };
  });

  window.PRO_XG_VOICES = PRO_XG_VOICES;
  window.GM_XG_MAP = restrictedMap;
  window.XG_MAP = restrictedMap;
  window.snapToAllowedXgProgram = snapToAllowedProgram;
  window.ProXgArrangerSynth = ProXgArrangerSynth;

  function hookArrangerEngine() {
    const synth = new ProXgArrangerSynth(window.psrApp?.audio || null);
    window.proXgSynth = synth;

    const app = window.psrApp;
    if (app) {
      app.r1Program = snapToAllowedProgram(app.r1Program ?? 0);
      app.r2Program = snapToAllowedProgram(app.r2Program ?? 27);
      app.leftProgram = snapToAllowedProgram(app.leftProgram ?? 33);

      const origFallback = app._playFallbackChannelAudio?.bind(app);
      if (origFallback && !app._proXgHooked) {
        app._proXgHooked = true;
        app._playFallbackChannelAudio = function (channel, note, velocity, isDrum, durSec = 0.35, cutTail = false) {
          if (isDrum) {
            return origFallback(channel, note, velocity, isDrum, durSec, cutTail);
          }
          const rawProg = this.sty?.channelPrograms?.[channel] ?? (channel === 11 ? 33 : 0);
          const snappedProg = snapToAllowedProgram(rawProg);
          synth.audio = this.audio;
          const bus = channel === 11 || channel >= 12 ? "accompaniment" : "lead";
          synth.playNote(snappedProg, note, durSec, velocity, bus);
        };
      }
    }
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", () => setTimeout(hookArrangerEngine, 60), { once: true });
  } else {
    setTimeout(hookArrangerEngine, 60);
  }
})();
