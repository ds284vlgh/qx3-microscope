/**
 * Port of FFmpeg libavcodec/cpia.c — CPiA → YUV420 → RGB.
 *
 * SPDX-License-Identifier: LGPL-2.1-or-later
 * Based on FFmpeg libavcodec/cpia.c (LGPL-2.1-or-later).
 * See /NOTICE and /LICENSES/LGPL-2.1-or-later.txt
 */

const FRAME_HEADER_SIZE = 64;
const MAGIC_0 = 0x19;
const MAGIC_1 = 0x68;
const SUBSAMPLE_420 = 0;
const YUVORDER_YUYV = 0;
const NOT_COMPRESSED = 0;
const COMPRESSED = 1;
const NO_DECIMATION = 0;
const EOL = 0xfd;

export class CpiaDecoder {
  constructor(width = 352, height = 288) {
    this.width = width;
    this.height = height;
    this.y = new Uint8Array(width * height);
    this.u = new Uint8Array((width >> 1) * (height >> 1));
    this.v = new Uint8Array((width >> 1) * (height >> 1));
    this.rgb = new Uint8ClampedArray(width * height * 4);
  }

  /**
   * Decode one CPIA frame into this.rgb (RGBA).
   * @returns {boolean} true if header looked valid enough to draw
   */
  decode(frameBytes) {
    const data = frameBytes instanceof Uint8Array ? frameBytes : new Uint8Array(frameBytes);
    if (data.length < FRAME_HEADER_SIZE + this.height * 3) return false;
    if (data[0] !== MAGIC_0 || data[1] !== MAGIC_1) return false;
    if (data[17] !== SUBSAMPLE_420) return false;
    if (data[18] !== YUVORDER_YUYV) return false;
    if (data[28] !== NOT_COMPRESSED && data[28] !== COMPRESSED) return false;
    if (data[29] !== NO_DECIMATION) return false;

    const compressed = data[28] === COMPRESSED;
    let srcOff = FRAME_HEADER_SIZE;
    const w = this.width;
    const h = this.height;
    const yPlane = this.y;
    const uPlane = this.u;
    const vPlane = this.v;

    for (let i = 0; i < h; i++) {
      if (srcOff + 2 > data.length) break;
      const linelength = data[srcOff] | (data[srcOff + 1] << 8);
      srcOff += 2;
      if (srcOff + linelength > data.length) break;
      if (linelength < 1 || data[srcOff + linelength - 1] !== EOL) break;

      const line = data.subarray(srcOff, srcOff + linelength - 1);
      srcOff += linelength;

      let yPtr = i * w;
      const yEnd = yPtr + w;
      let uPtr = (i >> 1) * (w >> 1);
      let vPtr = uPtr;
      const uEnd = uPtr + (w >> 1);

      if ((i & 1) === 1) {
        for (let j = 0; j < line.length; j++) {
          if (yPtr >= yEnd) break;
          if ((line[j] & 1) && compressed) {
            yPtr += line[j] >> 1;
          } else {
            yPlane[yPtr++] = line[j];
          }
        }
      } else {
        for (let j = 0; j < line.length; ) {
          if (yPtr + 1 >= yEnd || uPtr >= uEnd) break;
          if ((line[j] & 1) && compressed) {
            const skip = line[j] >> 1;
            yPtr += skip;
            uPtr += skip >> 1;
            vPtr += skip >> 1;
            j++;
          } else {
            if (j + 3 >= line.length) break;
            yPlane[yPtr++] = line[j];
            uPlane[uPtr++] = line[j + 1];
            yPlane[yPtr++] = line[j + 2];
            vPlane[vPtr++] = line[j + 3];
            j += 4;
          }
        }
      }
    }

    this._yuvToRgba();
    return true;
  }

  _yuvToRgba() {
    const { width: w, height: h, y, u, v, rgb } = this;
    let o = 0;
    for (let row = 0; row < h; row++) {
      const uvRow = (row >> 1) * (w >> 1);
      for (let col = 0; col < w; col++) {
        const Y = y[row * w + col];
        const U = u[uvRow + (col >> 1)] - 128;
        const V = v[uvRow + (col >> 1)] - 128;
        let r = Y + 1.402 * V;
        let g = Y - 0.344136 * U - 0.714136 * V;
        let b = Y + 1.772 * U;
        rgb[o++] = r < 0 ? 0 : r > 255 ? 255 : r;
        rgb[o++] = g < 0 ? 0 : g > 255 ? 255 : g;
        rgb[o++] = b < 0 ? 0 : b > 255 ? 255 : b;
        rgb[o++] = 255;
      }
    }
  }
}
