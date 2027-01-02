/* Ruta: js/style-validator.js */
(function () {
  "use strict";

  const MX1_SECTIONS = ["INTRO A", "MAIN A", "MAIN B", "FILL A", "FILL B", "BREAK", "ENDING A"];
  const MX1_CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const MX1_SF2_CHANNELS = [11, 12, 13, 14, 15, 16];

  const DEFAULT_SECTION_BARS = Object.freeze({
    "INTRO A": 2,
    "MAIN A": 2,
    "MAIN B": 2,
    "FILL A": 1,
    "FILL B": 1,
    "BREAK": 1,
    "ENDING A": 2
  });

  const DEFAULT_PROGRAMS = Object.freeze({
    10: 0, 9: 0, 11: 33, 12: 27, 13: 21, 14: 0, 15: 56, 16: 65
  });

  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  }

  function safeClone(val) {
    if (!val || typeof val !== "object") return null;
    try {
      return JSON.parse(JSON.stringify(val));
    } catch (_) {
      return null;
    }
  }

  function normalizeStepEvent(raw) {
    if (raw && typeof raw === "object") {
      const note = Number(raw.note);
      if (!Number.isFinite(note)) return null;
      return {
        note: clampNum(Math.round(note), 0, 127, 60),
        vel: clampNum(Math.round(Number(raw.vel ?? raw.velocity ?? 100)), 1, 127, 100),
        gateSteps: clampNum(Number(raw.gateSteps ?? raw.gate ?? 1), 0.25, 32, 1)
      };
    }
    const note = Number(raw);
    if (!Number.isFinite(note)) return null;
    return { note: clampNum(Math.round(note), 0, 127, 60), vel: 100, gateSteps: 1 };
  }

  function normalizePatterns(rawPatterns, sectionBars) {
    const src = rawPatterns && typeof rawPatterns === "object" ? rawPatterns : {};
    const out = {};

    MX1_SECTIONS.forEach((sec) => {
      const bars = clampNum(sectionBars[sec], 1, 8, DEFAULT_SECTION_BARS[sec]);
      const totalSteps = bars * 16;
      const srcSec = src[sec] && typeof src[sec] === "object" ? src[sec] : {};
      const secObj = {};

      MX1_CHANNELS.forEach((ch) => {
        const rawArr = Array.isArray(srcSec[ch] ?? srcSec[String(ch)])
          ? (srcSec[ch] ?? srcSec[String(ch)])
          : [];
        secObj[ch] = Array.from({ length: totalSteps }, (_, idx) => {
          const cell = rawArr[idx];
          if (!Array.isArray(cell)) return [];
          return cell.map(normalizeStepEvent).filter(Boolean);
        });
      });

      out[sec] = secObj;
    });

    return out;
  }

  function normalizeChannelMap(rawMap, fallbackFn) {
    const src = rawMap && typeof rawMap === "object" ? rawMap : {};
    const out = {};
    MX1_CHANNELS.forEach((ch) => {
      const val = src[ch] !== undefined ? src[ch] : src[String(ch)];
      out[ch] = fallbackFn(ch, val);
    });
    return out;
  }

  function normalizeSf2Map(rawMap) {
    const src = rawMap && typeof rawMap === "object" ? rawMap : {};
    const out = {};
    MX1_SF2_CHANNELS.forEach((ch) => {
      const raw = src[ch] !== undefined ? src[ch] : src[String(ch)];
      if (!raw || typeof raw !== "object") {
        out[ch] = null;
        return;
      }
      const name = String(raw.name || "").trim();
      if (!name && !raw.hash) {
        out[ch] = null;
        return;
      }
      out[ch] = {
        name: name || `ch${ch}.sf2`,
        mime: raw.mime ? String(raw.mime) : "application/x-soundfont",
        hash: raw.hash ? String(raw.hash) : null,
        size: clampNum(raw.size, 0, Number.MAX_SAFE_INTEGER, 0),
        scope: raw.scope ? String(raw.scope) : null,
        loadedAt: typeof raw.loadedAt === "string" ? raw.loadedAt : null,
        ...(raw.meta && typeof raw.meta === "object" ? { meta: safeClone(raw.meta) } : {}),
        ...(raw.params && typeof raw.params === "object" ? { params: safeClone(raw.params) } : {})
      };
    });
    return out;
  }

  function validateAndMigrateStyle(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, error: "El estilo debe ser un objeto JSON válido." };
    }

    const isBundle = data.format === "mx1-bundle-v1";
    const stylePayload =
      isBundle && data.style && typeof data.style === "object"
        ? data.style
        : data;

    const rawFormat = String(stylePayload.format || "");
    const isMx1 = rawFormat === "mx1-style-v1";
    const isPsr = rawFormat === "psr-style-v1";
    const isLegacyFlat = !rawFormat && (stylePayload.patterns || stylePayload.styleName || stylePayload.meta);

    if (!isMx1 && !isPsr && !isLegacyFlat) {
      return {
        ok: false,
        error: `Formato no soportado: "${rawFormat || "desconocido"}". Se esperaba "mx1-style-v1".`
      };
    }

    const metaSrc = stylePayload.meta && typeof stylePayload.meta === "object" ? stylePayload.meta : stylePayload;
    const arrSrc = stylePayload.arrangement && typeof stylePayload.arrangement === "object" ? stylePayload.arrangement : stylePayload;
    const mixerSrc = stylePayload.mixer && typeof stylePayload.mixer === "object" ? stylePayload.mixer : stylePayload;

    const sectionBars = {};
    MX1_SECTIONS.forEach((sec) => {
      const rawBars = arrSrc.sectionBars?.[sec] ?? stylePayload.sectionBars?.[sec];
      sectionBars[sec] = clampNum(rawBars, 1, 8, DEFAULT_SECTION_BARS[sec]);
    });

    const channelPrograms = normalizeChannelMap(
      mixerSrc.channelPrograms ?? stylePayload.channelPrograms,
      (ch, v) => clampNum(Math.round(Number(v)), 0, 127, DEFAULT_PROGRAMS[ch])
    );

    const channelBanks = normalizeChannelMap(
      mixerSrc.channelBanks ?? stylePayload.channelBanks,
      (_ch, v) => clampNum(Math.round(Number(v)), 0, 16383, 0)
    );

    const channelEditConfig = normalizeChannelMap(
      mixerSrc.channelEditConfig ?? stylePayload.channelEditConfig,
      (_ch, cfg) => ({
        volume: clampNum(cfg?.volume, 0, 1.5, 0.95),
        pan: clampNum(cfg?.pan, -1, 1, 0),
        octaveShift: clampNum(Math.round(Number(cfg?.octaveShift ?? 0)), -2, 2, 0)
      })
    );

    const channelRules = normalizeChannelMap(
      mixerSrc.channelRules ?? stylePayload.channelRules,
      (ch, r) => ({
        ntr: ["root", "melody", "fixed"].includes(r?.ntr) ? r.ntr : (ch >= 15 ? "melody" : "root"),
        ntt: ["chord", "melody", "bypass"].includes(r?.ntt) ? r.ntt : (ch >= 15 ? "melody" : "chord"),
        followSlashBass: r?.followSlashBass !== undefined ? Boolean(r.followSlashBass) : ch === 11,
        keepOctaveWindow: r?.keepOctaveWindow !== undefined ? Boolean(r.keepOctaveWindow) : true
      })
    );

    const channelFx = normalizeChannelMap(
      mixerSrc.channelFx ?? stylePayload.channelFx,
      (_ch, fx) => ({
        volume: clampNum(fx?.volume, 0, 1.5, 1.0),
        attack: clampNum(fx?.attack, 0, 0.5, 0.005),
        release: clampNum(fx?.release, 0.01, 1.5, 0.14),
        cutTail: Boolean(fx?.cutTail),
        chorus: clampNum(fx?.chorus, 0, 1, 0.0),
        comp: clampNum(fx?.comp, 0, 1, 0.45),
        eq: clampNum(fx?.eq, -12, 12, 0),
        delay: clampNum(fx?.delay, 0, 1, 0.0),
        delayTime: clampNum(fx?.delayTime, 0.05, 0.9, 0.28),
        delayFeedback: clampNum(fx?.delayFeedback, 0, 0.85, 0.35),
        echo: clampNum(fx?.echo, 0, 1, 0.0),
        reverb: clampNum(fx?.reverb, 0, 1, 0.0)
      })
    );

    const channelSf2 = normalizeSf2Map(mixerSrc.channelSf2 ?? stylePayload.channelSf2);

    if (isBundle && Array.isArray(data.sf2Mappings)) {
      for (const map of data.sf2Mappings) {
        const ch = Number(map?.channel);
        if (MX1_SF2_CHANNELS.includes(ch) && !channelSf2[ch] && map?.hash) {
          channelSf2[ch] = {
            name: map.name || `ch${ch}.sf2`,
            mime: "application/x-soundfont",
            hash: String(map.hash),
            size: clampNum(map.size, 0, Number.MAX_SAFE_INTEGER, 0),
            scope: data.pack?.packId || null,
            loadedAt: null,
            ...(map.meta && typeof map.meta === "object" ? { meta: safeClone(map.meta) } : {}),
            ...(map.params && typeof map.params === "object" ? { params: safeClone(map.params) } : {})
          };
        }
      }
    }

    const sxFromBundle = isBundle
      ? (data.creatorState?.samplingPadSX || data.samplingPadSX || null)
      : null;
    const rawSamplingPadSX =
      mixerSrc.samplingPadSX ?? stylePayload.samplingPadSX ?? sxFromBundle ?? null;
    const samplingPadSX = safeClone(rawSamplingPadSX);

    const rawDrumVols = mixerSrc.drumNoteVolumes ?? stylePayload.drumNoteVolumes ?? {};
    const drumNoteVolumes = {};
    if (rawDrumVols && typeof rawDrumVols === "object") {
      Object.entries(rawDrumVols).forEach(([note, vol]) => {
        const n = Number(note);
        if (Number.isFinite(n)) drumNoteVolumes[n] = clampNum(vol, 0, 1.5, 1.0);
      });
    }

    const toChannelIdSet = (arr) =>
      Array.from(new Set((Array.isArray(arr) ? arr : []).map(Number).filter((n) => MX1_CHANNELS.includes(n))));

    const currentSection = MX1_SECTIONS.includes(metaSrc.currentSection)
      ? metaSrc.currentSection
      : "MAIN A";

    const style = {
      format: "mx1-style-v1",
      exportedAt: typeof stylePayload.exportedAt === "string"
        ? stylePayload.exportedAt
        : (typeof data.exportedAt === "string" ? data.exportedAt : new Date().toISOString()),
      meta: {
        ...(typeof stylePayload.meta === "object" ? stylePayload.meta : {}),
        styleId: metaSrc.styleId || stylePayload.styleId || null,
        styleName: String(metaSrc.styleName || data.pack?.title || stylePayload.styleName || "Untitled MX1 Style").trim() || "Untitled MX1 Style",
        tempo: clampNum(metaSrc.tempo, 40, 280, 120),
        timeSignature: String(metaSrc.timeSignature || "4/4"),
        currentSection,
        currentChord: String(metaSrc.currentChord || "C").trim() || "C",
        activePresetId: metaSrc.activePresetId ?? null,
        activePackId: metaSrc.activePackId || data.pack?.packId || null
      },
      arrangement: { sectionBars },
      mixer: {
        channelPrograms,
        channelBanks,
        channelEditConfig,
        channelRules,
        channelFx,
        channelSf2,
        drumNoteVolumes,
        mutedChannels: toChannelIdSet(mixerSrc.mutedChannels ?? stylePayload.mutedChannels),
        soloChannels: toChannelIdSet(mixerSrc.soloChannels ?? stylePayload.soloChannels),
        ...(samplingPadSX ? { samplingPadSX } : {})
      },
      patterns: normalizePatterns(stylePayload.patterns, sectionBars)
    };

    return {
      ok: true,
      style,
      migratedFrom: isPsr ? "psr-style-v1" : (isLegacyFlat ? "legacy-snapshot" : null),
      sxKitMappings: isBundle && Array.isArray(data.sxKitMappings) ? safeClone(data.sxKitMappings) || [] : [],
      samplingPadSX
    };
  }

  window.validateAndMigrateStyle = validateAndMigrateStyle;
})();
