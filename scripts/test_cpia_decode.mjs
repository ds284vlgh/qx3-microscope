/**
 * Offline sanity check for the CPIA decoder (run with chromium --headless or deno/node).
 * Generates a tiny uncompressed-like buffer and verifies decode() accepts the header.
 * Full line payload generation is heavy; this checks the module loads and rejects garbage.
 */
import { CpiaDecoder } from "../js/cpia_decode.js";

const d = new CpiaDecoder(352, 288);
const bad = new Uint8Array(100);
if (d.decode(bad)) throw new Error("should reject garbage");

const frame = new Uint8Array(64 + 288 * 400);
frame[0] = 0x19;
frame[1] = 0x68;
frame[17] = 0; // 420
frame[18] = 0; // YUYV
frame[28] = 0; // uncompressed
frame[29] = 0; // no decimation

// Fill each line with: len LE, Y/U/Y/V pattern, EOL
let o = 64;
for (let row = 0; row < 288; row++) {
  const isOdd = row & 1;
  const payload = isOdd ? 352 : 352 * 2; // odd: Y only; even: YUYV pairs ~ 704 but we use 352*2
  const linelen = payload + 1;
  frame[o++] = linelen & 0xff;
  frame[o++] = (linelen >> 8) & 0xff;
  for (let i = 0; i < payload; i++) frame[o++] = isOdd ? 128 : (i % 2 === 0 ? 120 : 128);
  frame[o++] = 0xfd;
}
const ok = d.decode(frame.subarray(0, o));
if (!ok) throw new Error("valid header frame failed to decode");
if (d.rgb[3] !== 255) throw new Error("RGBA alpha missing");
console.log("CPIA_DECODE_OK");
