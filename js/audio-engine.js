(function () {
  "use strict";

  function midiToFreq(midi) {
    const m = Math.max(12, Math.min(127, Number(midi) || 60));
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  function readAscii(view, offset, length) {
    let out = "";
    const end = Math.min(view.byteLength, offset + length);
    for (let i = offset; i < end; i++) {
      out += String.fromCharCode(view.getUint8(i));
    }
    return out;
  }

  function parseNoteFromFilename(fileName = "") {
    const base = String(fileName || "").replace(/\.[^.]+$/, "");
    // Busca notas tipo C3, F#4, Bb2, C-3, etc.
    const match = base.match(/(?:^|[^A-Ga-g])([A-Ga-g][#b]?)[-_]?(-?\d{1,2})(?:$|[^0-9])/);
    if (!match) return 60;
    const noteMap = {
      C: 0, "C#": 1, Db: 1,
      D: 2, "D#": 3, Eb: 3,
      E: 4,
      F: 5, "F#": 6, Gb: 6,
      G: 7, "G#": 8, Ab: 8,
      A: 9, "A#": 10, Bb: 10,
      B: 11
    };
    const pitchName = match[1].charAt(0).toUpperCase() + (match[1].slice(1) || "");
    const octave = Number(match[2]);
    if (!(pitchName in noteMap) || !Number.isFinite(octave)) return 60;
    // En notación MIDI estándar: C4 = 60 -> (octave + 1) * 12 + semitone
    const midi = (octave + 1) * 12 + noteMap[pitchName];
    return Math.max(12, Math.min(120, midi));
  }

  function parseSf2SampleBuffers(arrayBuffer, ctx) {
    const result = {
      samples: [],
      defaultBuffer: null,
      defaultRootNote: 60
    };
    if (!arrayBuffer || !ctx || arrayBuffer.byteLength < 16) return result;

    const view = new DataView(arrayBuffer);
    const isRiffSfbk =
      readAscii(view, 0, 4) === "RIFF" &&
      readAscii(view, 8, 4) === "sfbk";

    if (!isRiffSfbk) return result;

    let smplInfo = null;
    const shdrList = [];

    const parseListChunks = (start, end, depth = 0) => {
      if (depth > 6) return;
      let pos = start;
      while (pos + 8 <= end) {
        const chunkId = readAscii(view, pos, 4);
        const chunkSize = view.getUint32(pos + 4, true);
        const dataStart = pos + 8;
        if (chunkSize === 0 || dataStart + chunkSize > end) {
          break;
        }
        const dataEnd = dataStart + chunkSize;

        if (chunkId === "LIST" && dataStart + 4 <= dataEnd) {
          parseListChunks(dataStart + 4, dataEnd, depth + 1);
        } else if (chunkId === "smpl") {
          smplInfo = { offset: dataStart, size: chunkSize };
        } else if (chunkId === "shdr") {
          const recSize = 46;
          for (let p = dataStart; p + recSize <= dataEnd; p += recSize) {
            const name = readAscii(view, p, 20).replace(/\0+$/, "").trim() || `SF2 Sample ${shdrList.length + 1}`;
            const dwStart = view.getUint32(p + 20, true);
            const dwEnd = view.getUint32(p + 24, true);
            const dwStartloop = view.getUint32(p + 28, true);
            const dwEndloop = view.getUint32(p + 32, true);
            const dwSampleRate = view.getUint32(p + 36, true) || 44100;
            const byOriginalPitch = view.getUint8(p + 40);
            const chPitchCorrection = view.getInt8(p + 41);
            const sampleType = view.getUint16(p + 44, true);

            const rootNote = (byOriginalPitch >= 12 && byOriginalPitch <= 120)
              ? byOriginalPitch + (chPitchCorrection / 100)
              : 60;

            shdrList.push({
              name,
              dwStart,
              dwEnd,
              dwStartloop,
              dwEndloop,
              sampleRate: Math.max(8000, Math.min(96000, dwSampleRate)),
              rootNote,
              sampleType
            });
          }
        }

        pos = dataEnd + (chunkSize % 2);
      }
    };

    parseListChunks(12, view.byteLength, 0);

    if (smplInfo && smplInfo.size >= 4) {
      const totalPcmSamples = Math.floor(smplInfo.size / 2);
      const pcm16 = new Int16Array(arrayBuffer, smplInfo.offset, totalPcmSamples);

      for (const hdr of shdrList) {
        if ((hdr.sampleType & 0x8000) !== 0 || hdr.sampleType === 8) continue;
        const s0 = Math.max(0, Math.min(totalPcmSamples - 1, hdr.dwStart));
        const s1 = Math.max(s0 + 1, Math.min(totalPcmSamples, hdr.dwEnd));
        const len = s1 - s0;
        if (len < 32) continue;

        const audioBuf = ctx.createBuffer(1, len, hdr.sampleRate);
        const chData = audioBuf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          chData[i] = pcm16[s0 + i] / 32768;
        }

        result.samples.push({
          name: hdr.name,
          buffer: audioBuf,
          rootNote: hdr.rootNote,
          loop: hdr.dwEndloop > hdr.dwStartloop + 16,
          loopStart: Math.max(0, (hdr.dwStartloop - hdr.dwStart) / hdr.sampleRate),
          loopEnd: Math.min(audioBuf.duration, Math.max(0.01, (hdr.dwEndloop - hdr.dwStart) / hdr.sampleRate))
        });
      }

      if (!result.samples.length && totalPcmSamples >= 64) {
        const sr = 44100;
        const audioBuf = ctx.createBuffer(1, totalPcmSamples, sr);
        const chData = audioBuf.getChannelData(0);
        for (let i = 0; i < totalPcmSamples; i++) {
          chData[i] = pcm16[i] / 32768;
        }
        result.samples.push({
          name: "SF2 PCM",
          buffer: audioBuf,
          rootNote: 60,
          loop: false,
          loopStart: 0,
          loopEnd: audioBuf.duration
        });
      }
    }

    if (result.samples.length) {
      result.defaultBuffer = result.samples[0].buffer;
      result.defaultRootNote = result.samples[0].rootNote;
    }

    return result;
  }

  function extractEmbeddedWaveAudioBuffer(arrayBuffer, ctx) {
    if (!arrayBuffer || !ctx || arrayBuffer.byteLength < 44) return null;
    const view = new DataView(arrayBuffer);

    if (readAscii(view, 0, 4) === "RIFF" && readAscii(view, 8, 4) === "WAVE") {
      let fmtRate = 44100;
      let fmtChannels = 1;
      let fmtBits = 16;
      let dataStart = -1;
      let dataSize = 0;

      let pos = 12;
      while (pos + 8 <= view.byteLength) {
        const id = readAscii(view, pos, 4);
        const sz = view.getUint32(pos + 4, true);
        const bodyStart = pos + 8;
        const bodyEnd = Math.min(view.byteLength, bodyStart + sz);

        if (id === "fmt " && bodyStart + 16 <= bodyEnd) {
          fmtChannels = Math.max(1, Math.min(2, view.getUint16(bodyStart + 2, true) || 1));
          fmtRate = Math.max(8000, Math.min(96000, view.getUint32(bodyStart + 4, true) || 44100));
          fmtBits = view.getUint16(bodyStart + 14, true) || 16;
        } else if (id === "data") {
          dataStart = bodyStart;
          dataSize = bodyEnd - bodyStart;
          break;
        }
        pos = bodyEnd + (sz % 2);
      }

      if (dataStart >= 0 && dataSize >= 32 && fmtBits === 16) {
        const frameBytes = 2 * fmtChannels;
        const frames = Math.floor(dataSize / frameBytes);
        if (frames >= 16) {
          const audioBuf = ctx.createBuffer(fmtChannels, frames, fmtRate);
          for (let ch = 0; ch < fmtChannels; ch++) {
            const outCh = audioBuf.getChannelData(ch);
            for (let i = 0; i < frames; i++) {
              const sampleOff = dataStart + (i * frameBytes) + (ch * 2);
              outCh[i] = view.getInt16(sampleOff, true) / 32768;
            }
          }
          return audioBuf;
        }
      }
    }

    return null;
  }

  /**
   * Decodifica básica para archivos NCW (Native Compressed Wave):
   * 1) Si el contenedor es RIFF/WAVE o audio estándar, lo decodifica directamente.
   * 2) Si tiene cabecera 'NCW' con bloques PCM/delta de 16 bits, extrae las muestras.
   */
  function decodeNcwToAudioBuffer(arrayBuffer, ctx) {
    if (!arrayBuffer || !ctx || arrayBuffer.byteLength < 32) return null;

    const embedded = extractEmbeddedWaveAudioBuffer(arrayBuffer, ctx);
    if (embedded) return embedded;

    const view = new DataView(arrayBuffer);
    const magic = readAscii(view, 0, 4);

    // Cabecera típica NCW / NKI container con chunks o PCM 16-bit
    if (magic === "NCW1" || magic === "NCW2" || magic.startsWith("NCW")) {
      const channels = Math.max(1, Math.min(2, view.getUint16(4, true) || 1));
      const sampleRate = Math.max(8000, Math.min(96000, view.getUint32(8, true) || 44100));
      const bits = view.getUint16(12, true) || 16;
      const dataOffset = Math.min(view.byteLength - 4, Math.max(16, view.getUint32(16, true) || 32));

      if (bits === 16 && dataOffset + 4 <= view.byteLength) {
        const availBytes = view.byteLength - dataOffset;
        const frameBytes = 2 * channels;
        const frames = Math.floor(availBytes / frameBytes);
        if (frames >= 32) {
          const buf = ctx.createBuffer(channels, frames, sampleRate);
          for (let ch = 0; ch < channels; ch++) {
            const out = buf.getChannelData(ch);
            let acc = 0;
            for (let i = 0; i < frames; i++) {
              const sample = view.getInt16(dataOffset + i * frameBytes + ch * 2, true);
              // Soporta PCM directo o deltas suaves si el pico es anormalmente pequeño
              out[i] = Math.max(-1, Math.min(1, sample / 32768));
              acc += sample;
            }
            if (Math.abs(acc) < 1 && frames > 100) {
              // Reconstrucción acumulativa si los valores parecen deltas
              let running = 0;
              for (let i = 0; i < frames; i++) {
                const delta = view.getInt16(dataOffset + i * frameBytes + ch * 2, true);
                running = Math.max(-32768, Math.min(32767, running + delta));
                out[i] = running / 32768;
              }
            }
          }
          return buf;
        }
      }
    }

    return null;
  }

  /**
   * Extrae pistas de texto/XML/ASCII en archivos .nki (útil en parches Kontakt no encriptados)
   * para encontrar referencias a samples o notas.
   */
  function inspectNkiBinary(arrayBuffer) {
    if (!arrayBuffer || arrayBuffer.byteLength < 8) {
      return { referencedSamples: [], rootNote: null, hasJson: false, config: null };
    }

    const sampleLimit = Math.min(arrayBuffer.byteLength, 262144);
    const bytes = new Uint8Array(arrayBuffer, 0, sampleLimit);
    let ascii = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      ascii += (b >= 32 && b <= 126) ? String.fromCharCode(b) : " ";
    }

    const trimmed = ascii.trim();
    if (trimmed.startsWith("{")) {
      try {
        const cfg = JSON.parse(trimmed.slice(0, 8192));
        return {
          referencedSamples: Array.isArray(cfg.samples) ? cfg.samples : [],
          rootNote: Number(cfg.rootNote) || null,
          hasJson: true,
          config: cfg
        };
      } catch (_) {}
    }

    const matches = ascii.match(/[\w\-. ()]+\.(?:ncw|wav|aif|aiff|ogg|mp3)/gi) || [];
    const uniqueSamples = Array.from(new Set(matches.map((s) => s.trim())));
    let rootNote = null;
    if (uniqueSamples.length) {
      rootNote = parseNoteFromFilename(uniqueSamples[0]);
    }

    return {
      referencedSamples: uniqueSamples,
      rootNote,
      hasJson: false,
      config: null
    };
  }

  class AudioEngine {
    constructor() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.AudioCtx = AudioCtx || null;
      this.ctx = null;
      this.masterGain = null;
      this.acmpGain = null;
      this.leadGain = null;
      this.drumsGain = null;

      this.compressorNode = null;
      this.acmpEqNode = null;
      this.leadEqNode = null;
      this.drumsEqNode = null;
      this.chorusDelay = null;
      this.chorusLfo = null;
      this.chorusLfoGain = null;
      this.chorusWetGain = null;

      this.masterVolume = 0.85;
      this.tempo = 100;
      this.sf2Loaded = false;
      this.sf2Banks = new Map();
      this.defaultSf2 = null;

      this.channelFx = {};
      this.drumPadVolumes = {};
      // Cada clave `${bank}:${part}` almacena { items: [...], fileName, rootNote, config, nkiInfo }
      this.ncwBanks = new Map();

      this._mediaDest = null;
      this._mediaRecorder = null;
      this._recordedChunks = [];
    }

    ensureContext() {
      if (!this.AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new this.AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.masterVolume;

        this.compressorNode = this.ctx.createDynamicsCompressor();
        this.compressorNode.threshold.value = -18;
        this.compressorNode.knee.value = 18;
        this.compressorNode.ratio.value = 4;
        this.compressorNode.attack.value = 0.005;
        this.compressorNode.release.value = 0.15;

        this.acmpGain = this.ctx.createGain();
        this.acmpGain.gain.value = 0.85;
        this.acmpEqNode = this.ctx.createBiquadFilter();
        this.acmpEqNode.type = "peaking";
        this.acmpEqNode.frequency.value = 650;
        this.acmpEqNode.Q.value = 1.1;
        this.acmpEqNode.gain.value = 0;

        this.leadGain = this.ctx.createGain();
        this.leadGain.gain.value = 0.9;
        this.leadEqNode = this.ctx.createBiquadFilter();
        this.leadEqNode.type = "peaking";
        this.leadEqNode.frequency.value = 1400;
        this.leadEqNode.Q.value = 1.0;
        this.leadEqNode.gain.value = 0;

        this.drumsGain = this.ctx.createGain();
        this.drumsGain.gain.value = 0.95;
        this.drumsEqNode = this.ctx.createBiquadFilter();
        this.drumsEqNode.type = "lowshelf";
        this.drumsEqNode.frequency.value = 120;
        this.drumsEqNode.gain.value = 0;

        this.chorusDelay = this.ctx.createDelay(0.1);
        this.chorusDelay.delayTime.value = 0.018;

        this.chorusLfo = this.ctx.createOscillator();
        this.chorusLfo.type = "sine";
        this.chorusLfo.frequency.value = 1.35;

        this.chorusLfoGain = this.ctx.createGain();
        this.chorusLfoGain.gain.value = 0.004;

        this.chorusWetGain = this.ctx.createGain();
        this.chorusWetGain.gain.value = 0.0;

        this.chorusLfo.connect(this.chorusLfoGain);
        this.chorusLfoGain.connect(this.chorusDelay.delayTime);
        this.chorusLfo.start();

        this.acmpGain.connect(this.acmpEqNode);
        this.acmpEqNode.connect(this.compressorNode);

        this.leadGain.connect(this.leadEqNode);
        this.leadEqNode.connect(this.compressorNode);

        this.drumsGain.connect(this.drumsEqNode);
        this.drumsEqNode.connect(this.compressorNode);

        this.acmpEqNode.connect(this.chorusDelay);
        this.leadEqNode.connect(this.chorusDelay);
        this.chorusDelay.connect(this.chorusWetGain);
        this.chorusWetGain.connect(this.compressorNode);

        this.compressorNode.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      }

      if (this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMasterVolume(val) {
      this.masterVolume = Math.max(0, Math.min(1, Number(val) || 0));
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
      }
    }

    setTempo(bpm) {
      this.tempo = Math.max(40, Math.min(280, Number(bpm) || 100));
    }

    setPitchBend() {}
    setModulation() {}

    setDrumPadVolume(note, vol) {
      const n = Number(note);
      this.drumPadVolumes[n] = Math.max(0, Math.min(1.5, Number(vol)));
    }

    getDrumPadVolume(note) {
      const v = this.drumPadVolumes[Number(note)];
      return Number.isFinite(v) ? v : 1.0;
    }

    setChannelFx(ch, fx = {}) {
      const channel = Number(ch);
      this.channelFx[channel] = {
        ...(this.channelFx[channel] || {}),
        ...fx
      };

      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (fx.comp !== undefined && this.compressorNode) {
        const compAmt = Math.max(0, Math.min(1, Number(fx.comp) || 0));
        const threshold = -6 - compAmt * 24;
        const ratio = 1.5 + compAmt * 6.5;
        this.compressorNode.threshold.setTargetAtTime(threshold, now, 0.02);
        this.compressorNode.ratio.setTargetAtTime(ratio, now, 0.02);
      }

      if (fx.chorus !== undefined && this.chorusWetGain) {
        const chAmt = Math.max(0, Math.min(1, Number(fx.chorus) || 0));
        this.chorusWetGain.gain.setTargetAtTime(chAmt * 0.55, now, 0.02);
      }

      if (fx.eq !== undefined) {
        const eqDb = Math.max(-12, Math.min(12, Number(fx.eq) || 0));
        if (channel === 10 || channel === 9) {
          if (this.drumsEqNode) this.drumsEqNode.gain.setTargetAtTime(eqDb, now, 0.02);
        } else if (channel === 15 || channel === 16) {
          if (this.leadEqNode) this.leadEqNode.gain.setTargetAtTime(eqDb, now, 0.02);
        } else if (this.acmpEqNode) {
          this.acmpEqNode.gain.setTargetAtTime(eqDb, now, 0.02);
        }
      }
    }

    async loadSf2Buffer(arrayBuffer, bank = 0, part = "*", fileName = "") {
      if (!arrayBuffer) return null;
      const ctx = this.ensureContext();
      if (!ctx) return null;

      const parsed = parseSf2SampleBuffers(arrayBuffer, ctx);
      if (!parsed.samples.length) return null;

      const cleanBank = Math.max(0, Number(bank) || 0);
      const cleanPart = String(part || "*").toLowerCase();
      const entry = {
        fileName: fileName || "soundfont.sf2",
        bank: cleanBank,
        part: cleanPart,
        samples: parsed.samples,
        defaultBuffer: parsed.defaultBuffer,
        defaultRootNote: parsed.defaultRootNote
      };

      this.sf2Banks.set(`${cleanBank}:${cleanPart}`, entry);
      this.sf2Banks.set(`${cleanBank}:*`, entry);
      this.defaultSf2 = entry;
      this.sf2Loaded = true;
      return entry;
    }

    async loadSf2File(file, bank = 0, part = "*") {
      if (!file) return null;
      const buf = await file.arrayBuffer();
      return this.loadSf2Buffer(buf, bank, part, file.name);
    }

    _pickSf2SampleForNote(sf2Entry, prog, note) {
      if (!sf2Entry || !Array.isArray(sf2Entry.samples) || !sf2Entry.samples.length) return null;
      const targetNote = Number(note) || 60;
      const valid = sf2Entry.samples.filter((s) => s && s.buffer && s.buffer.duration >= 0.03);
      const pool = valid.length ? valid : sf2Entry.samples;

      let best = pool[0];
      let bestDist = Math.abs((best.rootNote || 60) - targetNote);

      for (const s of pool) {
        const dist = Math.abs((s.rootNote || 60) - targetNote);
        if (dist < bestDist) {
          best = s;
          bestDist = dist;
        }
      }
      return best;
    }

    playChannelSf2Preset(channel, prog, note, durSec = 0.35, velocity = 95, bus = "lead", bank = 0, part = null) {
      if (!this.sf2Loaded) return false;
      const ctx = this.ensureContext();
      if (!ctx) return false;

      const b = Math.max(0, Number(bank) || 0);
      const pKey = part ? String(part).toLowerCase() : null;
      const entry = (pKey && this.sf2Banks.get(`${b}:${pKey}`))
        || this.sf2Banks.get(`${b}:*`)
        || this.defaultSf2;

      const chosen = this._pickSf2SampleForNote(entry, prog, note);
      if (!chosen || !chosen.buffer) return false;

      const dest = bus === "accompaniment"
        ? (this.acmpGain || this.masterGain || ctx.destination)
        : (bus === "drums"
            ? (this.drumsGain || this.masterGain || ctx.destination)
            : (this.leadGain || this.masterGain || ctx.destination));

      const vel = Math.max(0.05, Math.min(1.25, (Number(velocity) || 95) / 127));
      const now = ctx.currentTime;
      const semitoneDiff = Number(note) - (Number(chosen.rootNote) || 60);
      const rate = Math.max(0.25, Math.min(4.0, Math.pow(2, semitoneDiff / 12)));

      try {
        const src = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        src.buffer = chosen.buffer;
        src.playbackRate.setValueAtTime(rate, now);

        filter.type = "lowpass";
        filter.frequency.setValueAtTime(6500, now);

        const fx = channel !== null && this.channelFx[Number(channel)] ? this.channelFx[Number(channel)] : {};
        const cutTail = Boolean(fx.cutTail);
        const effDur = cutTail
          ? Math.min(0.14, Math.max(0.04, Number(durSec) || 0.12))
          : Math.max(0.08, Number(durSec) || 0.35);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.72 * vel, now + 0.01);
        gain.gain.setValueAtTime(0.68 * vel, now + Math.max(0.015, effDur - 0.03));
        gain.gain.exponentialRampToValueAtTime(0.0001, now + effDur);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(dest);
        src.start(now);
        src.stop(now + effDur + 0.02);
        return true;
      } catch (_) {
        return false;
      }
    }

    _storeSampleInBank(bank, part, fileName, audioBuffer, config = null, append = false, explicitRoot = null) {
      const cleanBank = Math.max(0, Number(bank) || 0);
      const cleanPart = String(part || "*").toLowerCase();
      const rootNote = Number.isFinite(Number(explicitRoot))
        ? Number(explicitRoot)
        : (Number.isFinite(Number(config?.rootNote)) ? Number(config.rootNote) : parseNoteFromFilename(fileName));

      const item = {
        fileName: fileName || "sample",
        audioBuffer: audioBuffer || null,
        config: config || null,
        rootNote
      };

      const keys = cleanPart !== "*" ? [`${cleanBank}:${cleanPart}`, `${cleanBank}:*`] : [`${cleanBank}:*`];

      for (const k of keys) {
        const existing = this.ncwBanks.get(k);
        if (append && existing && Array.isArray(existing.items)) {
          existing.items.push(item);
          existing.fileName = existing.items.length > 1
            ? `${existing.items.length} samples (${item.fileName})`
            : item.fileName;
          if (!existing.audioBuffer && item.audioBuffer) existing.audioBuffer = item.audioBuffer;
          if (!existing.config && item.config) existing.config = item.config;
        } else {
          this.ncwBanks.set(k, {
            fileName: item.fileName,
            bank: cleanBank,
            part: cleanPart,
            items: [item],
            audioBuffer: item.audioBuffer,
            config: item.config,
            rootNote: item.rootNote
          });
        }
      }

      return item;
    }

    async loadNcwBuffer(arrayBuffer, bank = 0, part = "*", fileName = "", append = false) {
      if (!arrayBuffer) return null;
      const ctx = this.ensureContext();
      let audioBuffer = null;

      if (ctx && typeof ctx.decodeAudioData === "function") {
        try {
          audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
        } catch (_) {
          audioBuffer = null;
        }
      }

      if (!audioBuffer && ctx) {
        audioBuffer = decodeNcwToAudioBuffer(arrayBuffer, ctx);
      }

      let config = null;
      if (!audioBuffer) {
        try {
          const text = new TextDecoder("utf-8", { fatal: false }).decode(arrayBuffer.slice(0, 8192)).trim();
          if (text.startsWith("{")) config = JSON.parse(text);
        } catch (_) {
          config = null;
        }
      }

      if (!audioBuffer && !config) return null;

      return this._storeSampleInBank(bank, part, fileName || "ncw_asset.ncw", audioBuffer, config, append);
    }

    async loadNcwFile(file, bank = 0, part = "*", append = false) {
      if (!file) return null;
      const buf = await file.arrayBuffer();
      return this.loadNcwBuffer(buf, bank, part, file.name, append);
    }

    async loadNkiBuffer(arrayBuffer, bank = 0, part = "*", fileName = "", append = false) {
      if (!arrayBuffer) return null;
      const ctx = this.ensureContext();
      let audioBuffer = null;

      if (ctx && typeof ctx.decodeAudioData === "function") {
        try {
          audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
        } catch (_) {
          audioBuffer = null;
        }
      }

      if (!audioBuffer && ctx) {
        audioBuffer = decodeNcwToAudioBuffer(arrayBuffer, ctx);
      }

      const info = inspectNkiBinary(arrayBuffer);
      if (!audioBuffer && !info.hasJson) {
        // Es un parche binario de Kontakt sin audio incrustado: devolvemos info para que app.js informe
        return {
          isNkiPatchOnly: true,
          fileName: fileName || "kontakt_patch.nki",
          referencedSamples: info.referencedSamples,
          suggestedRootNote: info.rootNote
        };
      }

      return this._storeSampleInBank(
        bank,
        part,
        fileName || "kontakt_patch.nki",
        audioBuffer,
        info.config,
        append,
        info.rootNote
      );
    }

    async loadNkiFile(file, bank = 0, part = "*", append = false) {
      if (!file) return null;
      const buf = await file.arrayBuffer();
      return this.loadNkiBuffer(buf, bank, part, file.name, append);
    }

    getNcwEntry(bank = 0, part = null) {
      const b = Math.max(0, Number(bank) || 0);
      if (part) {
        const p = String(part).toLowerCase();
        if (this.ncwBanks.has(`${b}:${p}`)) return this.ncwBanks.get(`${b}:${p}`);
      }
      return this.ncwBanks.get(`${b}:*`) || null;
    }

    _pickSampleItemForNote(entry, note) {
      const items = Array.isArray(entry?.items) ? entry.items : [];
      const withAudio = items.filter((it) => it && it.audioBuffer);
      if (!withAudio.length) return null;

      const target = Number(note) || 60;
      let best = withAudio[0];
      let bestDist = Math.abs((Number(best.rootNote) || 60) - target);

      for (const it of withAudio) {
        const dist = Math.abs((Number(it.rootNote) || 60) - target);
        if (dist < bestDist) {
          best = it;
          bestDist = dist;
        }
      }
      return best;
    }

    playNcwNote(note, durSec = 0.35, velocity = 95, bus = "lead", ch = null, bank = 0, part = null) {
      const entry = this.getNcwEntry(bank, part);
      if (!entry) return false;

      const ctx = this.ensureContext();
      if (!ctx) return false;

      const dest = bus === "accompaniment"
        ? (this.acmpGain || this.masterGain || ctx.destination)
        : (bus === "drums"
            ? (this.drumsGain || this.masterGain || ctx.destination)
            : (this.leadGain || this.masterGain || ctx.destination));

      const vel = Math.max(0.05, Math.min(1.25, (Number(velocity) || 95) / 127));
      const now = ctx.currentTime;

      const chosen = this._pickSampleItemForNote(entry, note);
      if (chosen && chosen.audioBuffer) {
        try {
          const src = ctx.createBufferSource();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();
          src.buffer = chosen.audioBuffer;
          const semitoneDiff = Number(note) - (Number(chosen.rootNote) || 60);
          const rate = Math.max(0.25, Math.min(4.0, Math.pow(2, semitoneDiff / 12)));
          src.playbackRate.setValueAtTime(rate, now);

          filter.type = "lowpass";
          filter.frequency.setValueAtTime(6500, now);

          const fx = ch !== null && this.channelFx[Number(ch)] ? this.channelFx[Number(ch)] : {};
          const cutTail = Boolean(fx.cutTail);
          const volScale = Number(chosen.config?.gain ?? 0.85) || 0.85;
          const effDur = cutTail
            ? Math.min(0.14, Math.max(0.04, Number(durSec) || 0.12))
            : Math.max(0.08, Math.min(chosen.audioBuffer.duration / rate, Number(durSec) || 0.45));

          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(Math.max(0.02, volScale * vel), now + 0.01);
          gain.gain.setValueAtTime(Math.max(0.02, volScale * vel), now + Math.max(0.015, effDur - 0.025));
          gain.gain.exponentialRampToValueAtTime(0.0001, now + effDur);

          src.connect(filter);
          filter.connect(gain);
          gain.connect(dest);
          src.start(now);
          src.stop(now + effDur + 0.02);
          return true;
        } catch (_) {
          return false;
        }
      }

      if (entry.config && typeof entry.config === "object") {
        const prog = Number(entry.config.program ?? 0) || 0;
        const n = Number(note) + (Number(entry.config.transpose ?? 0) || 0);
        this.playSynthInstrument(prog, n, durSec, velocity, bus, ch);
        return true;
      }

      return false;
    }

    playDrum(note, velocity = 100) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const n = Number(note);
      const padVol = this.getDrumPadVolume(n);
      if (padVol <= 0.005) return;

      const now = ctx.currentTime;
      const vel = Math.max(0.05, Math.min(1.35, ((Number(velocity) || 100) / 127) * padVol));
      const dest = this.drumsGain || this.masterGain || ctx.destination;

      if (n === 36 || n === 35) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);

        gain.gain.setValueAtTime(0.85 * vel, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + 0.18);
      } else if (n === 38 || n === 40 || n === 37 || n === 39) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = n === 37 ? "square" : "triangle";
        osc.frequency.setValueAtTime(n === 37 ? 420 : 210, now);
        osc.frequency.exponentialRampToValueAtTime(85, now + 0.11);

        gain.gain.setValueAtTime(0.45 * vel, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + 0.13);
      } else {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const isTom = n === 45 || n === 47 || n === 50;
        const isOpen = n === 46 || n === 49 || n === 57;

        if (isTom) {
          osc.type = "sine";
          const startFreq = n === 50 ? 190 : (n === 47 ? 145 : 110);
          osc.frequency.setValueAtTime(startFreq, now);
          osc.frequency.exponentialRampToValueAtTime(55, now + 0.16);
          gain.gain.setValueAtTime(0.55 * vel, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        } else {
          osc.type = "square";
          osc.frequency.setValueAtTime(isOpen ? 6400 : 8800, now);
          gain.gain.setValueAtTime(0.16 * vel, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + (isOpen ? 0.18 : 0.05));
        }

        osc.connect(gain);
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + (isOpen ? 0.2 : 0.19));
      }
    }

    playSynthInstrument(prog, note, durSec = 0.25, velocity = 95, bus = "lead", ch = null) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const fx = ch !== null && this.channelFx[Number(ch)] ? this.channelFx[Number(ch)] : {};
      const attack = Math.max(0.002, Math.min(0.35, Number(fx.attack) || 0.01));
      const cutTail = Boolean(fx.cutTail);
      const releaseTail = cutTail ? 0.02 : Math.max(0.01, Math.min(0.8, Number(fx.release) || 0.08));

      const now = ctx.currentTime;
      const baseDur = cutTail ? Math.min(Number(durSec) || 0.12, 0.12) : Math.max(0.06, Number(durSec) || 0.25);
      const totalDur = Math.max(attack + 0.02, baseDur + releaseTail);
      const vel = Math.max(0.05, Math.min(1.25, (Number(velocity) || 95) / 127));
      const freq = midiToFreq(note);
      const p = Number(prog) || 0;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      if (p >= 24 && p <= 27) {
        osc.type = "triangle";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(2200, now);
      } else if (p === 48 || p === 52 || p === 88 || p === 89) {
        osc.type = "sawtooth";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(1400, now);
      } else if (p === 80 || p === 81) {
        osc.type = p === 80 ? "square" : "sawtooth";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(2800, now);
      } else {
        osc.type = "triangle";
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(3200, now);
      }

      osc.frequency.setValueAtTime(freq, now);

      const peakGain = 0.34 * vel;
      const sustainGain = 0.28 * vel;
      const releaseTime = Math.min(0.08, totalDur * 0.3);
      const sustainEnd = Math.max(now + attack + 0.01, now + totalDur - releaseTime);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + attack);
      gain.gain.linearRampToValueAtTime(sustainGain, now + Math.min(now + totalDur, now + attack + 0.04));
      gain.gain.setValueAtTime(sustainGain, sustainEnd);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      const dest = bus === "accompaniment"
        ? (this.acmpGain || this.masterGain || ctx.destination)
        : (bus === "drums"
            ? (this.drumsGain || this.masterGain || ctx.destination)
            : (this.leadGain || this.masterGain || ctx.destination));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);

      osc.start(now);
      osc.stop(now + totalDur + 0.02);
    }

    startRecording() {
      const ctx = this.ensureContext();
      if (!ctx || !this.masterGain || typeof MediaRecorder === "undefined") return false;
      try {
        if (!this._mediaDest) {
          this._mediaDest = ctx.createMediaStreamDestination();
          this.masterGain.connect(this._mediaDest);
        }
        this._recordedChunks = [];
        this._mediaRecorder = new MediaRecorder(this._mediaDest.stream);
        this._mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) this._recordedChunks.push(e.data);
        };
        this._mediaRecorder.start();
        return true;
      } catch (_) {
        return false;
      }
    }

    stopRecording() {
      return new Promise((resolve) => {
        if (!this._mediaRecorder || this._mediaRecorder.state === "inactive") {
          resolve(null);
          return;
        }
        this._mediaRecorder.onstop = () => {
          const blob = new Blob(this._recordedChunks, { type: "audio/webm" });
          this._recordedChunks = [];
          resolve(blob);
        };
        this._mediaRecorder.stop();
      });
    }
  }

  window.AudioEngine = AudioEngine;
})();
