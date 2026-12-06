/**
 * WebUSB driver for Intel Play / Digital Blue QX3 (0813:0001).
 * Protocol reimplemented from Linux gspca/cpia1 behavior (independent code).
 *
 * SPDX-License-Identifier: MIT
 */

import { CpiaDecoder } from "./cpia_decode.js";

export const QX3_VID = 0x0813;
export const QX3_PID = 0x0001;

const DATA_IN = 0xc0;
const DATA_OUT = 0x40;
const MODULE_CPIA = 0 << 5;
const MODULE_SYSTEM = 1 << 5;
const MODULE_VP = 5 << 5;
const MODULE_CAPTURE = 6 << 5;
const INPUT = DATA_IN << 8;
const OUTPUT = DATA_OUT << 8;

const CMD = {
  GetCPIAVersion: INPUT | MODULE_CPIA | 1,
  GetPnPID: INPUT | MODULE_CPIA | 2,
  GetCameraStatus: INPUT | MODULE_CPIA | 3,
  GotoHiPower: OUTPUT | MODULE_CPIA | 4,
  GotoLoPower: OUTPUT | MODULE_CPIA | 5,
  ModifyCameraStatus: OUTPUT | MODULE_CPIA | 10,
  WriteVCReg: OUTPUT | MODULE_SYSTEM | 2,
  ReadMCPorts: INPUT | MODULE_SYSTEM | 3,
  WriteMCPort: OUTPUT | MODULE_SYSTEM | 4,
  SetECPTiming: OUTPUT | MODULE_SYSTEM | 6,
  GetVPVersion: INPUT | MODULE_VP | 1,
  SetColourParams: OUTPUT | MODULE_VP | 3,
  SetExposure: OUTPUT | MODULE_VP | 4,
  SetColourBalance: OUTPUT | MODULE_VP | 6,
  SetSensorFPS: OUTPUT | MODULE_VP | 7,
  SetApcor: OUTPUT | MODULE_VP | 9,
  SetFlickerCtrl: OUTPUT | MODULE_VP | 10,
  SetVLOffset: OUTPUT | MODULE_VP | 11,
  SetGrabMode: OUTPUT | MODULE_CAPTURE | 3,
  InitStreamCap: OUTPUT | MODULE_CAPTURE | 4,
  EndStreamCap: OUTPUT | MODULE_CAPTURE | 7,
  SetFormat: OUTPUT | MODULE_CAPTURE | 8,
  SetROI: OUTPUT | MODULE_CAPTURE | 9,
  SetCompression: OUTPUT | MODULE_CAPTURE | 10,
  SetCompressionTarget: OUTPUT | MODULE_CAPTURE | 11,
  SetYUVThresh: OUTPUT | MODULE_CAPTURE | 12,
  SetCompressionParams: OUTPUT | MODULE_CAPTURE | 13,
  DiscardFrame: OUTPUT | MODULE_CAPTURE | 14,
};

const STREAMSTATE = 2;
const STREAM_NOT_READY = 0;
const LO_POWER_STATE = 2;
const HI_POWER_STATE = 3;
const WARM_BOOT_STATE = 4;
const VIDEOSIZE_CIF = 1;
const SUBSAMPLE_420 = 0;
const YUVORDER_YUYV = 0;
const CPIA_GRAB_CONTINEOUS = 1;
const CPIA_COMPRESSION_NONE = 0;
const CPIA_COMPRESSION_AUTO = 1;
const NO_DECIMATION = 0;
const MAGIC_0 = 0x19;
const MAGIC_1 = 0x68;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function datasizeFor(command) {
  switch (command) {
    case CMD.GetCPIAVersion:
    case CMD.GetPnPID:
    case CMD.GetCameraStatus:
    case CMD.GetVPVersion:
      return 8;
    case CMD.ReadMCPorts:
      return 4;
    default:
      return 0;
  }
}

export class Qx3Camera {
  constructor() {
    this.device = null;
    this.iface = 0;
    this.alt = 0;
    this.endpointNumber = 1;
    this.packetSize = 1023;
    this.width = 352;
    this.height = 288;
    this.topLight = true;
    this.bottomLight = true;
    this.streaming = false;
    this._abort = null;
    this._frameBuf = new Uint8Array(200000);
    this._frameLen = 0;
    this.decoder = new CpiaDecoder(352, 288);
    this.onFrame = null;
    this.onStatus = null;
    this.onButton = null;
    this._firstFrames = 0;
    this._params = this._defaultParams();
  }

  _defaultParams() {
    return {
      brightness: 50,
      contrast: 48,
      saturation: 50,
      videoSize: VIDEOSIZE_CIF,
      subSample: SUBSAMPLE_420,
      yuvOrder: YUVORDER_YUYV,
      colStart: 0,
      colEnd: 44, // 352/8
      rowStart: 0,
      rowEnd: 72, // 288/4
      streamStartLine: 120,
      compressionMode: CPIA_COMPRESSION_AUTO,
    };
  }

  _log(msg) {
    if (this.onStatus) this.onStatus(msg);
  }

  static async requestDevice() {
    if (!navigator.usb) {
      throw new Error("WebUSB is not available in this browser. Use Chromium/Chrome.");
    }
    return navigator.usb.requestDevice({
      filters: [{ vendorId: QX3_VID, productId: QX3_PID }],
    });
  }

  async connect(device) {
    this.device = device || (await Qx3Camera.requestDevice());
    if (!this.device.opened) await this.device.open();
    if (this.device.configuration === null) {
      await this.device.selectConfiguration(1);
    }

    // Pick first interface (QX3 is a single vendor interface)
    const conf = this.device.configuration;
    if (!conf || !conf.interfaces.length) {
      throw new Error("No USB interfaces on device");
    }
    this.iface = conf.interfaces[0].interfaceNumber;

    try {
      await this.device.claimInterface(this.iface);
    } catch (err) {
      const hint =
        "Unable to claim interface. On Linux, run scripts/qx3_webusb_unbind.sh " +
        "so gspca_cpia1 releases the device, then try Connect again.";
      throw new Error(`${err.message || err}. ${hint}`);
    }

    this._log("USB claimed — initializing CPiA…");
    await this._startCamera();
    await this.setLights(this.topLight, this.bottomLight);
    this._log("Camera ready");
  }

  async disconnect() {
    await this.stopStream();
    if (this.device && this.device.opened) {
      try {
        await this._cmd(CMD.EndStreamCap, 0, 0, 0, 0);
      } catch (_) {}
      try {
        await this._cmd(CMD.GotoLoPower, 0, 0, 0, 0);
      } catch (_) {}
      try {
        await this.device.releaseInterface(this.iface);
      } catch (_) {}
      try {
        await this.device.close();
      } catch (_) {}
    }
    this.device = null;
  }

  async _transfer(command, a, b, c, d, outData) {
    const dir = command >> 8;
    const request = command & 0xff;
    const value = a | (b << 8);
    const index = c | (d << 8);
    const setup = {
      requestType: "vendor",
      recipient: "device",
      request,
      value,
      index,
    };

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (dir === DATA_IN) {
          const len = datasizeFor(command);
          const result = await this.device.controlTransferIn(setup, len || 8);
          if (result.status !== "ok") throw new Error(`controlTransferIn status ${result.status}`);
          return new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength);
        }
        const payload = outData || new Uint8Array(0);
        const result = await this.device.controlTransferOut(setup, payload);
        if (result.status !== "ok") throw new Error(`controlTransferOut status ${result.status}`);
        return null;
      } catch (err) {
        if (attempt === 2) throw err;
        await sleep(20);
      }
    }
    return null;
  }

  async _cmd(command, a = 0, b = 0, c = 0, d = 0) {
    return this._transfer(command, a, b, c, d, null);
  }

  async _cmdExt(command, a, b, c, d, bytes8) {
    return this._transfer(command, a, b, c, d, Uint8Array.from(bytes8));
  }

  async _startCamera() {
    // Mirror sd_start() from cpia1.c (CIF 352x288 path)
    try {
      await this._cmd(CMD.GotoLoPower, 0, 0, 0, 0);
      const st = await this._cmd(CMD.GetCameraStatus, 0, 0, 0, 0);
      if (st && st[0] === WARM_BOOT_STATE) {
        await this._cmd(CMD.GotoHiPower, 0, 0, 0, 0);
        await sleep(40);
        await this._cmd(CMD.DiscardFrame, 0, 0, 0, 0);
        await this._cmd(CMD.GotoLoPower, 0, 0, 0, 0);
      }
    } catch (_) {
      /* continue — some units already mid-state */
    }

    await this._cmd(CMD.GetCPIAVersion, 0, 0, 0, 0);
    await this._cmd(CMD.GetPnPID, 0, 0, 0, 0);

    await this._cmd(CMD.ModifyCameraStatus, STREAMSTATE, 0, STREAM_NOT_READY, 0);
    await this._cmd(CMD.GotoHiPower, 0, 0, 0, 0);
    await sleep(40);
    await this._cmd(CMD.GetCameraStatus, 0, 0, 0, 0);
    await this._cmd(CMD.GetVPVersion, 0, 0, 0, 0);

    const p = this._params;
    await this._cmd(CMD.SetGrabMode, CPIA_GRAB_CONTINEOUS, 0, 0, 0);
    await this._cmd(CMD.SetCompression, CPIA_COMPRESSION_NONE, NO_DECIMATION, 0, 0);
    await this._cmd(CMD.SetCompressionTarget, 0, 15, 5, 0);
    await this._cmd(CMD.SetColourParams, p.brightness, p.contrast, p.saturation, 0);
    await this._cmd(CMD.SetFormat, p.videoSize, p.subSample, p.yuvOrder, 0);
    await this._cmd(CMD.SetROI, p.colStart, p.colEnd, p.rowStart, p.rowEnd);
    await this._cmd(CMD.SetYUVThresh, 6, 6, 0, 0);
    await this._cmd(CMD.SetECPTiming, 0, 0, 0, 0);
    await this._cmdExt(CMD.SetCompressionParams, 0, 0, 0, 0, [3, 11, 1, 3, 2, 5, 3, 2]);
    // exposure: gainMode=4 (or 2 on old fw), expMode settle via AEC
    await this._cmdExt(CMD.SetExposure, 2, 1, 1, 1, [0, 0, 185, 0, 220, 214, 214, 230]);
    await this._cmdExt(CMD.SetExposure, 0, 2, 0, 0, [0, 0, 185, 0, 0, 0, 0, 0]);
    await this._cmd(CMD.SetColourBalance, 2, 0, 0, 0);
    await this._cmd(CMD.SetSensorFPS, 1, 1, 0, 0); // ~15fps
    await this._cmd(CMD.SetApcor, 0x18, 0x16, 0x24, 0x34);
    await this._cmd(CMD.SetFlickerCtrl, 0, 0, 0, 0);
    await this._cmd(CMD.SetVLOffset, 20, 24, 26, 26);

    // InitStreamCap starts continuous upload (command_resume)
    await this._cmd(CMD.InitStreamCap, 0, p.streamStartLine, 0, 0);
    this._firstFrames = 6;
  }

  async setLights(topOn, bottomOn) {
    this.topLight = !!topOn;
    this.bottomLight = !!bottomOn;
    if (!this.device) return;
    // From command_setlights: bit set means lamp OFF in GPIO
    const p1 = (this.bottomLight ? 0 : 1) << 1;
    const p2 = (this.topLight ? 0 : 1) << 3;
    await this._cmd(CMD.WriteVCReg, 0x90, 0x8f, 0x50, 0);
    await this._cmd(CMD.WriteMCPort, 2, 0, p1 | p2 | 0xe0, 0);
  }

  async setColourParams(brightness, contrast, saturation = 50) {
    this._params.brightness = brightness;
    this._params.contrast = contrast;
    this._params.saturation = saturation;
    if (!this.device) return;
    await this._cmd(CMD.SetColourParams, brightness, contrast, saturation, 0);
  }

  _pickIsocAlternate() {
    const conf = this.device.configuration;
    const iface = conf.interfaces.find((i) => i.interfaceNumber === this.iface);
    let best = null;
    for (const alt of iface.alternates) {
      for (const ep of alt.endpoints) {
        if (ep.direction === "in" && ep.type === "isochronous") {
          if (!best || ep.packetSize > best.packetSize) {
            best = {
              alternateSetting: alt.alternateSetting,
              endpointNumber: ep.endpointNumber,
              packetSize: ep.packetSize,
            };
          }
        }
      }
    }
    if (!best) {
      // Fall back: any IN endpoint
      for (const alt of iface.alternates) {
        for (const ep of alt.endpoints) {
          if (ep.direction === "in") {
            best = {
              alternateSetting: alt.alternateSetting,
              endpointNumber: ep.endpointNumber,
              packetSize: ep.packetSize || 1023,
            };
            break;
          }
        }
        if (best) break;
      }
    }
    if (!best) throw new Error("No isochronous IN endpoint found on QX3");
    return best;
  }

  async startStream() {
    if (this.streaming) return;
    const pick = this._pickIsocAlternate();
    this.alt = pick.alternateSetting;
    this.endpointNumber = pick.endpointNumber;
    this.packetSize = pick.packetSize;
    await this.device.selectAlternateInterface(this.iface, this.alt);
    this._log(`Streaming alt=${this.alt} ep=${this.endpointNumber} pkt=${this.packetSize}`);

    this.streaming = true;
    this._abort = new AbortController();
    this._frameLen = 0;
    this._pump(this._abort.signal).catch((err) => {
      if (this.streaming) this._log(`Stream error: ${err.message || err}`);
    });
  }

  async stopStream() {
    this.streaming = false;
    if (this._abort) {
      this._abort.abort();
      this._abort = null;
    }
    if (this.device && this.device.opened) {
      try {
        await this.device.selectAlternateInterface(this.iface, 0);
      } catch (_) {}
    }
  }

  async _pump(signal) {
    const lengths = new Array(32).fill(this.packetSize);
    const QUEUE = 3;
    const transfer = () => this.device.isochronousTransferIn(this.endpointNumber, lengths);
    const queue = [];
    for (let i = 0; i < QUEUE; i++) queue.push(transfer());

    while (!signal.aborted && this.streaming) {
      const result = await queue.shift();
      if (!signal.aborted) queue.push(transfer());
      for (const pkt of result.packets) {
        if (pkt.status !== "ok" || !pkt.data || pkt.data.byteLength === 0) continue;
        this._ingest(
          new Uint8Array(pkt.data.buffer, pkt.data.byteOffset, pkt.data.byteLength)
        );
      }
    }
  }

  _ingest(chunk) {
    // SOF detection (sd_pkt_scan)
    if (
      chunk.length >= 64 &&
      chunk[0] === MAGIC_0 &&
      chunk[1] === MAGIC_1 &&
      chunk[16] === this._params.videoSize &&
      chunk[17] === this._params.subSample &&
      chunk[18] === this._params.yuvOrder
    ) {
      // Finish previous frame if EOF markers present
      if (this._frameLen > 4) {
        const f = this._frameBuf.subarray(0, this._frameLen);
        if (
          f[f.length - 4] === 0xff &&
          f[f.length - 3] === 0xff &&
          f[f.length - 2] === 0xff &&
          f[f.length - 1] === 0xff
        ) {
          this._emitFrame(f);
        }
      }
      this._frameLen = 0;
    }

    if (this._frameLen + chunk.length > this._frameBuf.length) {
      // Overflow — reset
      this._frameLen = 0;
      return;
    }
    this._frameBuf.set(chunk, this._frameLen);
    this._frameLen += chunk.length;

    // Also emit on EOI pattern without waiting for next SOF
    if (this._frameLen > 68) {
      const f = this._frameBuf.subarray(0, this._frameLen);
      if (
        f[f.length - 4] === 0xff &&
        f[f.length - 3] === 0xff &&
        f[f.length - 2] === 0xff &&
        f[f.length - 1] === 0xff
      ) {
        this._emitFrame(f);
        this._frameLen = 0;
      }
    }
  }

  _emitFrame(frame) {
    if (this._firstFrames > 0) {
      this._firstFrames--;
      if (this._firstFrames === 0) {
        this._cmd(CMD.SetCompression, CPIA_COMPRESSION_AUTO, NO_DECIMATION, 0, 0).catch(() => {});
      }
    }
    const copy = frame.slice();
    if (this.decoder.decode(copy) && this.onFrame) {
      this.onFrame(this.decoder.rgb, this.width, this.height);
    }
    // Poll button occasionally via ReadMCPorts (cheap)
    if ((this._firstFrames & 3) === 0) {
      this._pollButton().catch(() => {});
    }
  }

  async _pollButton() {
    const buf = await this._cmd(CMD.ReadMCPorts, 0, 0, 0, 0);
    if (!buf || buf.length < 2) return;
    const pressed = (buf[1] & 0x02) === 0;
    if (pressed) {
      await this._cmd(CMD.WriteMCPort, 3, 0xdf, 0xdf, 0);
      await this._cmd(CMD.WriteMCPort, 3, 0xff, 0xff, 0);
      if (this.onButton) this.onButton();
    }
  }
}
