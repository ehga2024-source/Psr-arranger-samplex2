(function () {
  "use strict";

  const CREATOR_KEY_COUNT = 23;
  const CREATOR_BASE_NOTE = 12; // C0 (12) .. Bb1 (34) -> 23 teclas
  const CHANNELS = [10, 9, 11, 12, 13, 14, 15, 16];
  const CHANNEL_LABELS = {
    10: "CH10 • Drums",
    9: "CH9 • Perc",
    11: "CH11 • Bass (23 keys)",
    12: "CH12 • Guitar",
    13: "CH13 • Chord 1",
    14: "CH14 • Pad",
    15: "CH15 • Phrase 1",
    16: "CH16 • Phrase 2"
  };

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const isBlackKey = (midi) => [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);

  function defaultNoteName(midi) {
    const n = Math.max(0, Math.min(127, Math.round(Number(midi) || 0)));
    return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
  }

  const creatorState = {
    container: null,
    host: null,
    channel: 11,
    bars: 2,
    stepsPerBar: 16,
    activeStep: -1,
    selectedStep: 0,
    clipboardBar: null,
    patterns: {}
  };

  function getHost() {
    return creatorState.host || {};
  }

  function getCurrentSection() {
    try {
      const appState = getHost().getAppState?.();
      return appState?.currentSection || getHost().getSty?.()?.currentSection || "MAIN A";
    } catch (_) {
      return "MAIN A";
    }
  }

  function ensureSectionPatterns(sectionName = getCurrentSection()) {
    if (!creatorState.patterns[sectionName]) {
      creatorState.patterns[sectionName] = {};
    }
    let styPatterns = {};
    try {
      styPatterns = getHost().getSty?.()?.patterns?.[sectionName] || {};
    } catch (_) {
      styPatterns = {};
    }

    const totalSteps = creatorState.bars * creatorState.stepsPerBar;

    CHANNELS.forEach((ch) => {
      if (!Array.isArray(creatorState.patterns[sectionName][ch])) {
        const seeded = Array.isArray(styPatterns[ch]) ? styPatterns[ch] : [];
        creatorState.patterns[sectionName][ch] = Array.from({ length: totalSteps }, (_, idx) => {
          const stepNotes = seeded.length ? seeded[idx % seeded.length] : null;
          return Array.isArray(stepNotes) ? [...stepNotes] : [];
        });
      }
    });

    return creatorState.patterns[sectionName];
  }

  function getTotalSteps() {
    try {
      const hostTotal = getHost().getTotalSectionSteps?.(getCurrentSection());
      const localTotal = creatorState.bars * creatorState.stepsPerBar;
      return Math.max(16, Number(hostTotal) || localTotal);
    } catch (_) {
      return creatorState.bars * creatorState.stepsPerBar;
    }
  }

  function getChannelPattern(sectionName = getCurrentSection(), ch = creatorState.channel) {
    const sec = ensureSectionPatterns(sectionName);
    const total = getTotalSteps();
    if (!Array.isArray(sec[ch])) {
      sec[ch] = Array.from({ length: total }, () => []);
    }
    while (sec[ch].length < total) {
      sec[ch].push([]);
    }
    return sec[ch];
  }

  function syncPatternToSty(sectionName, ch, arr) {
    try {
      const sty = getHost().getSty?.();
      if (!sty) return;
      if (!sty.patterns) sty.patterns = {};
      if (!sty.patterns[sectionName]) sty.patterns[sectionName] = {};
      sty.patterns[sectionName][ch] = arr.map((step) => (Array.isArray(step) ? [...step] : []));
    } catch (_) {}
  }

  function previewCreatorNote(midiNote, velocity = 96) {
    try {
      const audio = getHost().getAudio?.();
      if (!audio) return;
      audio.ensureContext?.();
      const ch = creatorState.channel;
      if (ch === 10 || ch === 9) {
        audio.playDrum?.(midiNote, velocity, ch);
      } else {
        const prog = audio.getChannelProgram?.(ch, getHost().getSty?.()?.channelPrograms?.[ch] ?? 33) ?? 33;
        audio.playSynthInstrument?.(prog, midiNote, 0.25, velocity, "accompaniment", ch);
      }
    } catch (_) {}
  }

  function toggleStepNote(stepIdx, midiNote) {
    const secName = getCurrentSection();
    const arr = getChannelPattern(secName, creatorState.channel);
    const sIdx = ((stepIdx % arr.length) + arr.length) % arr.length;
    if (!Array.isArray(arr[sIdx])) arr[sIdx] = [];

    const pos = arr[sIdx].indexOf(midiNote);
    if (pos >= 0) {
      arr[sIdx].splice(pos, 1);
    } else {
      arr[sIdx].push(midiNote);
      arr[sIdx].sort((a, b) => a - b);
      previewCreatorNote(midiNote, 98);
    }

    creatorState.selectedStep = sIdx;
    syncPatternToSty(secName, creatorState.channel, arr);
    render(creatorState.container);
  }

  function clearCurrentChannel() {
    const secName = getCurrentSection();
    const total = getTotalSteps();
    const cleared = Array.from({ length: total }, () => []);
    creatorState.patterns[secName][creatorState.channel] = cleared;
    syncPatternToSty(secName, creatorState.channel, cleared);
    render(creatorState.container);
  }

  function copyCurrentBar() {
    const arr = getChannelPattern(getCurrentSection(), creatorState.channel);
    const barStart = Math.floor(creatorState.selectedStep / creatorState.stepsPerBar) * creatorState.stepsPerBar;
    creatorState.clipboardBar = arr
      .slice(barStart, barStart + creatorState.stepsPerBar)
      .map((step) => (Array.isArray(step) ? [...step] : []));
  }

  function pasteCurrentBar() {
    if (!Array.isArray(creatorState.clipboardBar) || !creatorState.clipboardBar.length) return;
    const secName = getCurrentSection();
    const arr = getChannelPattern(secName, creatorState.channel);
    const barStart = Math.floor(creatorState.selectedStep / creatorState.stepsPerBar) * creatorState.stepsPerBar;

    for (let i = 0; i < creatorState.stepsPerBar; i++) {
      const targetIdx = barStart + i;
      if (targetIdx < arr.length) {
        const src = creatorState.clipboardBar[i % creatorState.clipboardBar.length] || [];
        arr[targetIdx] = [...src];
      }
    }

    syncPatternToSty(secName, creatorState.channel, arr);
    render(creatorState.container);
  }

  function render(targetContainer = creatorState.container) {
    if (!targetContainer) return;
    creatorState.container = targetContainer;

    try {
      const secName = getCurrentSection();
      const pattern = getChannelPattern(secName, creatorState.channel);
      const totalSteps = pattern.length;
      const fmt = getHost().formatNoteName || defaultNoteName;

      // 23 teclas: de CREATOR_BASE_NOTE (12) a CREATOR_BASE_NOTE + 22 (34), de arriba (34) a abajo (12)
      const keys = Array.from({ length: CREATOR_KEY_COUNT }, (_, idx) => {
        return CREATOR_BASE_NOTE + (CREATOR_KEY_COUNT - 1 - idx);
      });

      targetContainer.innerHTML = `
        <div class="creator-shell">
          <div class="creator-toolbar">
            <span class="tft-tag">${secName} • ${CREATOR_KEY_COUNT} TECLAS (${fmt(CREATOR_BASE_NOTE)}..${fmt(CREATOR_BASE_NOTE + CREATOR_KEY_COUNT - 1)})</span>

            <select id="creatorChannelSelect" class="tft-select-sm">
              ${CHANNELS.map((ch) => `
                <option value="${ch}" ${ch === creatorState.channel ? "selected" : ""}>${CHANNEL_LABELS[ch] || `CH ${ch}`}</option>
              `).join("")}
            </select>

            <select id="creatorBarsSelect" class="tft-select-sm">
              ${[1, 2, 4].map((b) => `
                <option value="${b}" ${b === creatorState.bars ? "selected" : ""}>${b} ${b === 1 ? "Compás" : "Compases"}</option>
              `).join("")}
            </select>

            <button type="button" id="creatorCopyBarBtn" class="hw-btn small">COPIAR COMPÁS</button>
            <button type="button" id="creatorPasteBarBtn" class="hw-btn small">PEGAR COMPÁS</button>
            <button type="button" id="creatorClearChBtn" class="hw-btn small led-red">LIMPIAR</button>
          </div>

          <div class="creator-grid-wrap">
            <div class="creator-matrix" style="grid-template-columns: 68px repeat(${totalSteps}, minmax(22px, 1fr));">
              <div class="creator-corner">NOTA</div>
              ${Array.from({ length: totalSteps }, (_, sIdx) => {
                const isBeatStart = sIdx % 4 === 0;
                const isPlayhead = sIdx === creatorState.activeStep;
                return `
                  <div class="creator-step-hdr ${isBeatStart ? "is-beat" : ""} ${isPlayhead ? "is-playhead" : ""}">
                    ${sIdx + 1}
                  </div>
                `;
              }).join("")}

              ${keys.map((midiNote) => {
                const black = isBlackKey(midiNote);
                return `
                  <button
                    type="button"
                    class="creator-key-label ${black ? "is-black" : "is-white"}"
                    data-preview-note="${midiNote}"
                  >
                    ${fmt(midiNote)} (${midiNote})
                  </button>
                  ${Array.from({ length: totalSteps }, (_, sIdx) => {
                    const active = Array.isArray(pattern[sIdx]) && pattern[sIdx].includes(midiNote);
                    const isBeatStart = sIdx % 4 === 0;
                    const isPlayhead = sIdx === creatorState.activeStep;
                    return `
                      <button
                        type="button"
                        class="creator-cell ${black ? "is-black" : ""} ${active ? "is-active" : ""} ${isBeatStart ? "is-beat" : ""} ${isPlayhead ? "is-playhead" : ""}"
                        data-step="${sIdx}"
                        data-note="${midiNote}"
                        title="${fmt(midiNote)} • Paso ${sIdx + 1}"
                      ></button>
                    `;
                  }).join("")}
                `;
              }).join("")}
            </div>
          </div>
        </div>
      `;

      targetContainer.querySelector("#creatorChannelSelect")?.addEventListener("change", (e) => {
        creatorState.channel = Number(e.target.value);
        render(targetContainer);
      });

      targetContainer.querySelector("#creatorBarsSelect")?.addEventListener("change", (e) => {
        const nextBars = Math.max(1, Math.min(4, Number(e.target.value) || 2));
        const secName = getCurrentSection();
        creatorState.bars = nextBars;
        const newTotal = creatorState.bars * creatorState.stepsPerBar;
        const sec = ensureSectionPatterns(secName);
        CHANNELS.forEach((ch) => {
          const existing = Array.isArray(sec[ch]) ? sec[ch] : [];
          sec[ch] = Array.from({ length: newTotal }, (_, idx) => {
            return Array.isArray(existing[idx]) ? [...existing[idx]] : [];
          });
          syncPatternToSty(secName, ch, sec[ch]);
        });
        render(targetContainer);
      });

      targetContainer.querySelector("#creatorCopyBarBtn")?.addEventListener("click", copyCurrentBar);
      targetContainer.querySelector("#creatorPasteBarBtn")?.addEventListener("click", pasteCurrentBar);
      targetContainer.querySelector("#creatorClearChBtn")?.addEventListener("click", clearCurrentChannel);

      targetContainer.querySelectorAll("[data-preview-note]").forEach((btn) => {
        btn.addEventListener("click", () => {
          previewCreatorNote(Number(btn.dataset.previewNote), 100);
        });
      });

      targetContainer.querySelectorAll(".creator-cell[data-step][data-note]").forEach((cell) => {
        cell.addEventListener("click", () => {
          toggleStepNote(Number(cell.dataset.step), Number(cell.dataset.note));
        });
      });
    } catch (err) {
      targetContainer.innerHTML = `<div style="padding:10px;color:#111;background:#fff3cd;border-radius:6px;font-size:12px;">Creator error: ${err && err.message ? err.message : err}</div>`;
    }
  }

  function updatePlayhead(stepIndex) {
    creatorState.activeStep = Number.isFinite(stepIndex) ? stepIndex : -1;
    if (!creatorState.container) return;
    creatorState.container.querySelectorAll(".creator-step-hdr, .creator-cell").forEach((el) => {
      const s = Number(el.getAttribute("data-step"));
      const isMatch = creatorState.activeStep >= 0 && s === creatorState.activeStep;
      el.classList.toggle("is-playhead", isMatch);
    });
  }

  function handleLiveKeyDown(rawNote, shiftedNote, velocity = 100) {
    const ch = creatorState.channel;
    if (ch !== 11) return false;
    const stepIdx = creatorState.activeStep >= 0 ? creatorState.activeStep : creatorState.selectedStep;
    const clamped23 = Math.max(
      CREATOR_BASE_NOTE,
      Math.min(CREATOR_BASE_NOTE + CREATOR_KEY_COUNT - 1, Number(shiftedNote) || CREATOR_BASE_NOTE)
    );
    toggleStepNote(stepIdx, clamped23);
    previewCreatorNote(clamped23, velocity);
    return true;
  }

  window.StyleCreatorApp = Object.assign(window.StyleCreatorApp || {}, {
    mount(hostApi) {
      try {
        creatorState.host = hostApi || {};
        ensureSectionPatterns(getCurrentSection());
      } catch (_) {}
    },
    enter(targetEl) {
      try {
        creatorState.container = targetEl || creatorState.container;
        ensureSectionPatterns(getCurrentSection());
      } catch (_) {}
    },
    exit() {
      creatorState.activeStep = -1;
    },
    render,
    updatePlayhead,
    handleLiveKeyDown,
    getChannel() {
      return creatorState.channel;
    },
    getBarsCount() {
      return creatorState.bars;
    },
    getBarStepsCount() {
      return creatorState.stepsPerBar;
    },
    getChannelPattern(sectionName, ch) {
      return getChannelPattern(sectionName, ch);
    },
    patterns: creatorState.patterns
  });
})();
