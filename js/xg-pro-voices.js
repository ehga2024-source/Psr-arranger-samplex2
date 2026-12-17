(function () {
  "use strict";

  /**
   * Catálogo reducido a 8 voces XG/GM esenciales de arranger:
   *  0: Acoustic Grand Piano
   * 12: Marimba
   * 27: Electric Guitar (Clean)
   * 33: Electric Bass (Finger)
   * 65: Alto Sax
   * 21: Accordion
   * 56: Trumpet
   * 57: Trombone
   */
  const PRO_XG_VOICES = [
    {
      prog: 0,
      msb: 0,
      lsb: 0,
      name: "Acoustic Grand Piano",
      shortName: "Piano",
      family: "Piano",
      velCurve: 1.0,
      releaseSec: 0.55,
      brightness: 0.72,
      vibratoRate: 0,
      vibratoDepth: 0
    },
    {
      prog: 12,
      msb: 0,
      lsb: 0,
      name: "Marimba",
      shortName: "Marimba",
      family: "Chromatic Percussion",
      velCurve: 1.05,
      releaseSec: 0.24,
      brightness: 0.68,
      vibratoRate: 0,
      vibratoDepth: 0
    },
    {
      prog: 27,
      msb: 0,
      lsb: 0,
      name: "Clean Guitar",
      shortName: "Guitar Clean",
      family: "Guitar",
      velCurve: 0.96,
      releaseSec: 0.32,
      brightness: 0.62,
      vibratoRate: 4.8,
      vibratoDepth: 0.0014
    },
    {
      prog: 33,
      msb: 0,
      lsb: 0,
      name: "Finger Bass",
      shortName: "Bass",
      family: "Bass",
      velCurve: 1.08,
      releaseSec: 0.28,
      brightness: 0.42,
      vibratoRate: 0,
      vibratoDepth: 0
    },
    {
      prog: 65,
      msb: 0,
      lsb: 0,
      name: "Alto Sax",
      shortName: "Sax",
      family: "Reed",
      velCurve: 0.98,
      releaseSec: 0.22,
      brightness: 0.78,
      vibratoRate: 5.5,
      vibratoDepth: 0.0032
    },
    {
      prog: 21,
      msb: 0,
      lsb: 0,
      name: "Accordion",
      shortName: "Accordion",
      family: "Accordion",
      velCurve: 0.95,
      releaseSec: 0.18,
      brightness: 0.66,
      vibratoRate: 5.2,
      vibratoDepth: 0.0022
    },
    {
      prog: 56,
      msb: 0,
      lsb: 0,
      name: "Trumpet",
      shortName: "Trumpet",
      family: "Brass",
      velCurve: 1.02,
      releaseSec: 0.18,
      brightness: 0.85,
      vibratoRate: 5.8,
      vibratoDepth: 0.0028
    },
    {
      prog: 57,
      msb: 0,
      lsb: 0,
      name: "Trombone",
      shortName: "Trombone",
      family: "Brass",
      velCurve: 1.0,
      releaseSec: 0.22,
      brightness: 0.65,
      vibratoRate: 5.0,
      vibratoDepth: 0.0025
    }
  ];

  const ALLOWED_PROGS = PRO_XG_VOICES.map((v) => v.prog);

  /**
   * Mapea cualquier número GM/XG (0..127) a uno de los 8 programas permitidos,
   * manteniendo coherencia musical (p. ej. pianos/teclados -> 0, mallets -> 12,
   * guitarras -> 27, bajos -> 33, cañas/flautas -> 65, acordeón/armónica -> 21,
   * metales agudos -> 56, metales graves/medios -> 57).
   */
  function snapToAllowedProgram(rawProg) {
    const p = Math.max(0, Math.min(127, Math.round(Number(rawProg) || 0)));
    if (ALLOWED_PROGS.includes(p)) return p;

    if (p <= 7) return 0;               // Pianos
    if (p >= 8 && p <= 15) return 12;   // Chromatic Percussion -> Marimba
    if (p >= 16 && p <= 20) return 21;  // Organs -> Accordion (o 0 si prefieres)
    if (p >= 21 && p <= 23) return 21;  // Accordion / Harmonica
    if (p >= 24 && p <= 31) return 27;  // Guitars -> Clean Guitar
    if (p >= 32 && p <= 39) return 33;  // Bass -> Finger Bass
    if (p >= 40 && p <= 55) return 57;  // Strings / Ensemble -> Trombone / Brass fallback
    if (p === 56 || (p >= 59 && p <= 60)) return 56; // Trumpet
    if (p === 57 || p === 58 || (p >= 61 && p <= 63)) return 57; // Trombone / Brass
    if (p >= 64 && p <= 79) return 65;  // Sax / Reeds / Pipes -> Alto Sax
    if (p >= 80 && p <= 87) return 27;  // Leads -> Clean Guitar
    if (p >= 88 && p <= 103) return 0;  // Pads / Synth -> Piano
    return 12;
  }

  function getVoiceSpec(prog) {
    const snapped = snapToAllowedProgram(prog);
    return PRO_XG_VOICES.find((v) => v.prog === snapped) || PRO_XG_VOICES[0];
  }

  function midiToFreq(midiNote) {
    return 440 * Math.pow(2, (Number(midiNote) - 69) / 12);
  }

  /**
   * Motor de síntesis multimodo pensado para sonar redondo y articulado
   * en arranger (ataque, filtro dinámico por velocidad, vibrato LFO y liberación).
   */
  class ProXgArrangerSynth {
    constructor(audioEngine = null) {
      this.audio = audioEngine;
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

      const master =
        (bus === "accompaniment" && (this.audio?.acmpGain || window.psrApp?.audio?.acmpGain)) ||
        this.audio?.masterGain ||
        window.psrApp?.audio?.masterGain ||
        ctx.destination;

      return { ctx, dest: master };
    }

    playNote(prog, midiNote, durSec = 0.45, velocity = 100, bus = "lead") {
      const spec = getVoiceSpec(prog);
      const { ctx, dest } = this._getContextAndBus(bus);
      if (!ctx || !dest) return false;

      const now = ctx.currentTime;
      const freq = midiToFreq(midiNote);
      const velNorm = Math.max(0.05, Math.min(1, (Number(velocity) || 96) / 127 * spec.velCurve));
      const noteDur = Math.max(0.08, Number(durSec) || 0.4);
      const totalDur = noteDur + spec.releaseSec;

      const masterVoiceGain = ctx.createGain();
      const peakGain = 0.26 * velNorm;
      masterVoiceGain.gain.setValueAtTime(0.0001, now);
      masterVoiceGain.gain.linearRampToValueAtTime(peakGain, now + this._attackFor(spec.prog));
      masterVoiceGain.gain.setValueAtTime(peakGain * 0.78, now + Math.max(0.02, noteDur * 0.75));
      masterVoiceGain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = this._qFor(spec.prog);

      const baseCutoff = Math.min(14000, freq * (2.2 + spec.brightness * 6.5) * (0.55 + velNorm * 0.75));
      const peakCutoff = Math.min(16000, baseCutoff * (1.25 + velNorm * 0.45));
      filter.frequency.setValueAtTime(Math.max(120, peakCutoff), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(110, baseCutoff * 0.75), now + totalDur);

      filter.connect(masterVoiceGain);
      masterVoiceGain.connect(dest);

      // LFO de vibrato para voces expresivas (Sax, Trompeta, Trombón, Guitarra, Acordeón)
      let lfo = null;
      let lfoGain = null;
      if (spec.vibratoRate > 0 && spec.vibratoDepth > 0) {
        lfo = ctx.createOscillator();
        lfoGain = ctx.createGain();
        lfo.frequency.setValueAtTime(spec.vibratoRate, now);
        lfoGain.gain.setValueAtTime(freq * spec.vibratoDepth, now);
        lfo.connect(lfoGain);
      }

      this._buildVoiceNodes(ctx, filter, spec.prog, freq, velNorm, now, totalDur, lfoGain);

      if (lfo) {
        lfo.start(now + 0.06);
        lfo.stop(now + totalDur + 0.02);
      }

      return true;
    }

    _attackFor(prog) {
      switch (prog) {
        case 0: return 0.006;
        case 12: return 0.004;
        case 27: return 0.008;
        case 33: return 0.012;
        case 65: return 0.032;
        case 21: return 0.024;
        case 56: return 0.025;
        case 57: return 0.035;
        default: return 0.01;
      }
    }

    _qFor(prog) {
      switch (prog) {
        case 65: return 2.4;
        case 56: return 2.8;
        case 57: return 1.9;
        case 27: return 1.5;
        default: return 1.1;
      }
    }

    _attachFreq(ctx, osc, baseFreq, now, lfoGain) {
      osc.frequency.setValueAtTime(baseFreq, now);
      if (lfoGain) {
        lfoGain.connect(osc.frequency);
      }
    }

    _buildVoiceNodes(ctx, target, prog, freq, vel, now, dur, lfoGain) {
      const addOsc = (type, mult, detuneCents, gainLevel, stopTime = dur) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.detune.setValueAtTime(detuneCents, now);
        this._attachFreq(ctx, osc, freq * mult, now, lfoGain);
        g.gain.setValueAtTime(gainLevel, now);
        osc.connect(g);
        g.connect(target);
        osc.start(now);
        osc.stop(now + stopTime + 0.02);
      };

      // Golpe transitorio corto para dar ataque de arranger
      const addTransientClick = (cutoffHz, gainLevel, clickDur = 0.018) => {
        const len = Math.max(32, Math.floor(ctx.sampleRate * clickDur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const hp = ctx.createBiquadFilter();
        hp.type = "bandpass";
        hp.frequency.setValueAtTime(cutoffHz, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(gainLevel * vel, now);
        src.connect(hp);
        hp.connect(g);
        g.connect(target);
        src.start(now);
      };

      switch (prog) {
        case 0: // Piano: fundamental + 2ª y 3ª armónica cálida + martillo sutil
          addOsc("triangle", 1, -2, 0.75);
          addOsc("sine", 2, +3, 0.28 * vel);
          addOsc("sine", 3, 0, 0.1 * vel);
          addTransientClick(1900, 0.22, 0.014);
          break;

        case 12: // Marimba: cuerpo madera + armónico de octava + golpe de baqueta
          addOsc("sine", 1, 0, 0.85, Math.min(dur, 0.45));
          addOsc("sine", 4, 0, 0.22 * vel, Math.min(dur, 0.14));
          addTransientClick(2400, 0.32, 0.012);
          break;

        case 27: // Guitarra clean: cuerpo chorus suave + armónico limpio
          addOsc("triangle", 1, -4, 0.65);
          addOsc("sine", 1, +5, 0.35);
          addOsc("sine", 2, 0, 0.16 * vel);
          addTransientClick(1600, 0.18, 0.015);
          break;

        case 33: // Bajo: grave sólido + armónico de dedo definido
          addOsc("sine", 1, 0, 0.85);
          addOsc("triangle", 1, 0, 0.42 * vel);
          addOsc("sine", 2, 0, 0.15 * vel);
          addTransientClick(850, 0.2, 0.016);
          break;

        case 65: // Alto Sax: saw + square con brillo de caña y expresión
          addOsc("sawtooth", 1, -3, 0.58);
          addOsc("square", 1, +4, 0.24);
          addOsc("sine", 2, 0, 0.18 * vel);
          break;

        case 21: // Acordeón: doble lengüeta ligeramente desafinada (musette/arranger)
          addOsc("sawtooth", 1, -7, 0.45);
          addOsc("sawtooth", 1, +7, 0.45);
          addOsc("triangle", 2, 0, 0.16);
          break;

        case 56: // Trompeta: metal brillante con ataque decidido
          addOsc("sawtooth", 1, -2, 0.62);
          addOsc("square", 1, +2, 0.26);
          addOsc("sine", 2, 0, 0.22 * vel);
          addTransientClick(2800, 0.2, 0.02);
          break;

        case 57: // Trombón: cuerpo metálico más grave y redondo
          addOsc("sawtooth", 1, -3, 0.66);
          addOsc("triangle", 1, +3, 0.34);
          addOsc("sine", 0.5, 0, 0.18 * vel);
          break;

        default:
          addOsc("triangle", 1, 0, 0.75);
          break;
      }
    }
  }

  // Expone mapa XG/GM restringido a solo estos 8 sonidos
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

  // Enganche automático suave cuando psrApp o su motor de audio estén listos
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
