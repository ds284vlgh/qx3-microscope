/**
 * Optional focus assist — sharpness meter + brightness/contrast search.
 * SPDX-License-Identifier: MIT
 */

export class FocusAssist {
  constructor() {
    this.enabled = false;
    this.focus = 0;
    this.peak = 0;
    this.displayMax = 8;
    this.autoRunning = false;
    this._last = 0;
    this._candidates = [];
    this._index = 0;
    this._bestScore = -1;
    this._bestBri = 50;
    this._bestCon = 48;
  }

  resetPeak() {
    this.peak = this.focus;
  }

  scoreRgba(rgba, width, height) {
    // Subsample gradient energy
    let sum = 0;
    let n = 0;
    const step = 4;
    for (let y = 0; y < height - step; y += step) {
      for (let x = 0; x < width - step; x += step) {
        const i = (y * width + x) * 4;
        const j = (y * width + x + step) * 4;
        const k = ((y + step) * width + x) * 4;
        const g0 = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
        const g1 = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
        const g2 = 0.299 * rgba[k] + 0.587 * rgba[k + 1] + 0.114 * rgba[k + 2];
        sum += Math.abs(g1 - g0) + Math.abs(g2 - g0);
        n++;
      }
    }
    return n ? sum / n : 0;
  }

  update(rgba, width, height) {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this._last < 80) return;
    this._last = now;
    const s = this.scoreRgba(rgba, width, height);
    this.focus = this.focus * 0.55 + s * 0.45;
    if (this.focus > this.peak) this.peak = this.focus;
    this.displayMax = Math.max(this.displayMax * 0.998, this.peak, 4);
  }

  startAuto(briMin = 10, briMax = 90, contrasts = [32, 48, 64, 80]) {
    this._candidates = [];
    for (const c of contrasts) {
      for (let b = briMin; b <= briMax; b += 8) this._candidates.push([b, c]);
    }
    this._index = 0;
    this._bestScore = -1;
    this._bestBri = 50;
    this._bestCon = 48;
    this.autoRunning = true;
  }

  cancelAuto() {
    this.autoRunning = false;
  }

  /**
   * Advance one auto step. Returns status string or null.
   * applyFn(bri, con) must set camera colour params.
   */
  async tick(rgba, width, height, applyFn) {
    if (!this.autoRunning) return null;
    if (this._index >= this._candidates.length) {
      this.autoRunning = false;
      await applyFn(this._bestBri, this._bestCon);
      return `Auto done — brightness ${this._bestBri}, contrast ${this._bestCon}. Turn the focus dial.`;
    }
    const [bri, con] = this._candidates[this._index];
    await applyFn(bri, con);
    await new Promise((r) => setTimeout(r, 280));
    // sample a few frames worth via latest rgba
    let sum = 0;
    for (let i = 0; i < 3; i++) {
      sum += this.scoreRgba(rgba, width, height);
      await new Promise((r) => setTimeout(r, 40));
    }
    const avg = sum / 3;
    if (avg > this._bestScore) {
      this._bestScore = avg;
      this._bestBri = bri;
      this._bestCon = con;
    }
    this._index++;
    return `Auto optimizing… ${this._index}/${this._candidates.length}`;
  }
}
