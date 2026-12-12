/* Overlay autónomo de pantalla completa para Style Creator */
.sc-fullscreen-overlay {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  z-index: 9999;
  background: #060a10;
  color: #f1f5f9;
  display: flex;
  flex-direction: column;
  padding: env(safe-area-inset-top, 4px) 6px env(safe-area-inset-bottom, 6px) 6px;
  overflow: hidden;
  font-family: "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;
}

.sc-fullscreen-overlay[hidden] {
  display: none !important;
}

.daw-creator-app {
  display: flex;
  flex-direction: column;
  gap: 5px;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: linear-gradient(180deg, #0a1019 0%, #060a10 100%);
  border: 1px solid #29384d;
  border-radius: 8px;
  padding: 6px;
  overflow: hidden;
}

.daw-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  background: linear-gradient(90deg, #121c2c 0%, #19263a 100%);
  border: 1px solid #31445e;
  border-radius: 6px;
  flex-shrink: 0;
}

.daw-brand-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.daw-badge {
  padding: 2px 7px;
  border-radius: 4px;
  background: linear-gradient(180deg, #0284c7 0%, #1e3a8a 100%);
  border: 1px solid #22d3ee;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9px;
  font-weight: 800;
  color: #ffffff;
  letter-spacing: 0.06em;
}

.daw-project-meta {
  font-size: 11px;
  color: #94a3b8;
}

.daw-transport-inline {
  display: flex;
  align-items: center;
  gap: 4px;
}

.daw-bpm-readout {
  padding: 3px 7px;
  border-radius: 4px;
  background: #04070c;
  border: 1px solid #2b3a4f;
  color: #22d3ee;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-weight: 800;
}

.daw-switch-main-btn {
  padding: 4px 9px !important;
  font-size: 10px !important;
}

.daw-subbar {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 6px;
  background: #0c131e;
  border: 1px solid #1e2d42;
  border-radius: 6px;
  flex-shrink: 0;
}

.daw-mini-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

.daw-pill-btn {
  padding: 3px 6px;
  border-radius: 4px;
  border: 1px solid #26364c;
  background: #121c2c;
  color: #cbd5e1;
  font-size: 9px;
  font-weight: 700;
  cursor: pointer;
}

.daw-pill-btn.active {
  background: linear-gradient(180deg, #0284c7 0%, #1d4ed8 100%);
  border-color: #22d3ee;
  color: #ffffff;
}

.daw-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 5px 6px;
  background: #0f1724;
  border: 1px solid #223248;
  border-radius: 6px;
  flex-shrink: 0;
}

.daw-bar-pill {
  padding: 3px 7px;
  border-radius: 4px;
  background: #070c14;
  border: 1px solid #2b3c54;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-weight: 800;
  color: #22d3ee;
}

/* Faders verticales compactos con desplazamiento horizontal si hay muchos efectos */
.v-fader-dock {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 8px;
  background: #0e1623;
  border: 1px solid #2a3d57;
  border-radius: 6px;
  flex-shrink: 0;
}

.v-fader-dock-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 10px;
  font-weight: 800;
  color: #22d3ee;
  letter-spacing: 0.04em;
}

.v-fader-bank {
  display: flex;
  flex-wrap: nowrap;
  align-items: flex-end;
  gap: 10px;
  padding: 2px 4px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x;
}

.v-fader-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 38px;
  flex-shrink: 0;
}

.v-fader-val {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9px;
  font-weight: 700;
  color: #e2e8f0;
}

.v-fader-range {
  writing-mode: vertical-lr;
  direction: rtl;
  appearance: slider-vertical;
  -webkit-appearance: slider-vertical;
  width: 18px;
  height: 60px;
  margin: 0;
  padding: 0;
}

.v-fader-lbl {
  font-size: 9px;
  font-weight: 800;
  color: #94a3b8;
  letter-spacing: 0.04em;
}

/* Desplazamiento libre arriba/abajo e izquierda/derecha */
.daw-arranger-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #0a1019;
  border: 1px solid #233349;
  border-radius: 6px;
  overflow: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-x pan-y;
}

.daw-matrix-inner {
  display: flex;
  flex-direction: column;
  min-width: max-content;
  width: 100%;
}

.daw-ruler {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  align-items: stretch;
  background: #121c2c;
  border-bottom: 1px solid #2b3e58;
}

.daw-ruler-track-col {
  position: sticky;
  left: 0;
  z-index: 4;
  width: 88px;
  min-width: 88px;
  padding: 4px 6px;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: #94a3b8;
  background: #121c2c;
  border-right: 1px solid #2b3e58;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.daw-ruler-steps {
  display: flex;
  gap: 2px;
  padding: 3px;
  flex: 1;
}

.daw-ruler-tick {
  width: 30px;
  min-width: 30px;
  flex: 1 0 30px;
  text-align: center;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9px;
  color: #64748b;
  padding: 2px 0;
  border-radius: 3px;
  user-select: none;
}

.daw-ruler-tick.is-beat-tick {
  color: #22d3ee;
  font-weight: 800;
  background: rgba(34, 211, 238, 0.14);
  border: 1px solid rgba(34, 211, 238, 0.28);
}

.daw-grid-scroll {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 4px;
  overflow: visible;
  max-height: none;
  touch-action: pan-x pan-y;
}

.daw-seq-row {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 28px;
}

.daw-lane-btn {
  position: sticky;
  left: 0;
  z-index: 2;
  width: 88px;
  min-width: 88px;
  height: 28px;
  background: #111927;
  border: 1px solid #26364c;
  border-radius: 4px;
  padding: 0 6px;
  text-align: left;
  font-size: 10px;
  font-weight: 700;
  color: #e2e8f0;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 2px 0 6px rgba(0, 0, 0, 0.45);
}

.daw-lane-btn.active {
  background: linear-gradient(90deg, rgba(2, 132, 199, 0.34) 0%, rgba(17, 25, 39, 0.95) 100%);
  border-color: #22d3ee;
  color: #ecfeff;
}

.daw-grid-scroll .seq-cell {
  width: 30px;
  min-width: 30px;
  flex: 1 0 30px;
  height: 28px;
  border-radius: 4px;
  border: 1px solid #243247;
  background: #0e1521;
  color: #e2e8f0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  touch-action: manipulation;
  transition: background-color 0.06s ease, border-color 0.06s ease;
}

.daw-grid-scroll .seq-cell.is-beat {
  border-color: #3b4f6b;
  background: #131d2d;
}

.daw-grid-scroll .seq-cell.has-note {
  background: linear-gradient(180deg, #22d3ee 0%, #0284c7 100%);
  border-color: #a5f3fc;
  color: #04131c;
  box-shadow:
    0 0 8px rgba(34, 211, 238, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.45);
}

.daw-grid-scroll .seq-cell.step-playhead {
  outline: 2px solid #f59e0b;
  outline-offset: -1px;
  box-shadow: 0 0 10px rgba(245, 158, 11, 0.55);
}

@media (max-width: 768px) {
  .daw-ruler-track-col,
  .daw-lane-btn {
    width: 74px;
    min-width: 74px;
    font-size: 9px;
  }

  .daw-ruler-tick,
  .daw-grid-scroll .seq-cell {
    width: 28px;
    min-width: 28px;
    flex: 1 0 28px;
    height: 26px;
  }

  .daw-seq-row {
    height: 26px;
  }
}
