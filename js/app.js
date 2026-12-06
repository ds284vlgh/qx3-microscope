/** SPDX-License-Identifier: MIT */
import { Qx3Camera } from "./qx3_usb.js";
import { FocusAssist } from "./focus_assist.js";

const $ = (id) => document.getElementById(id);

const canvas = $("view");
const ctx = canvas.getContext("2d", { alpha: false });
const off = document.createElement("canvas");
off.width = 352;
off.height = 288;
const offCtx = off.getContext("2d", { alpha: false });
const imgData = offCtx.createImageData(352, 288);

const cam = new Qx3Camera();
const assist = new FocusAssist();
let mode = "live";
let connected = false;
let lastRgb = null;
let autoBusy = false;

function setStatus(msg) {
  $("status").textContent = msg;
}

function setConnected(on) {
  connected = on;
  $("btn-connect").textContent = on ? "Disconnect" : "Connect QX3";
  $("btn-connect").classList.toggle("active", on);
  $("panel-controls").classList.toggle("disabled", !on);
}

function drawFrame(rgba, w, h) {
  lastRgb = rgba;
  imgData.data.set(rgba);
  offCtx.putImageData(imgData, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

  if (assist.enabled) {
    assist.update(rgba, w, h);
    updateFocusMeter();
  }
}

function updateFocusMeter() {
  const denom = Math.max(assist.displayMax, 0.001);
  const cur = Math.min(1, assist.focus / denom);
  const peak = Math.min(1, assist.peak / denom);
  $("focus-fill").style.width = `${(cur * 100).toFixed(1)}%`;
  $("focus-peak").style.left = `${(peak * 100).toFixed(1)}%`;
  $("focus-label").textContent = `sharpness ${assist.focus.toFixed(1)}  peak ${assist.peak.toFixed(1)}`;
}

function flash() {
  canvas.classList.add("flash");
  setTimeout(() => canvas.classList.remove("flash"), 180);
}

function saveSnapshot() {
  if (!lastRgb) {
    setStatus("No frame yet");
    return;
  }
  flash();
  const link = document.createElement("a");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  link.download = `qx3_${stamp}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
  setStatus(`Saved ${link.download}`);
}

cam.onStatus = setStatus;
cam.onFrame = drawFrame;
cam.onButton = () => {
  if (mode === "snapshot") saveSnapshot();
};

$("btn-connect").addEventListener("click", async () => {
  if (connected) {
    await cam.disconnect();
    setConnected(false);
    setStatus("Disconnected");
    return;
  }
  try {
    setStatus("Pick the QX3 in the browser dialog…");
    await cam.connect();
    setConnected(true);
    await cam.startStream();
    setStatus("Live preview running");
  } catch (err) {
    console.error(err);
    setStatus(String(err.message || err));
    setConnected(false);
  }
});

$("btn-live").addEventListener("click", () => {
  mode = "live";
  $("btn-live").classList.add("active");
  $("btn-snap").classList.remove("active");
  $("btn-capture").classList.remove("active");
  setStatus("Live Video mode");
});

$("btn-snap").addEventListener("click", () => {
  mode = "snapshot";
  $("btn-snap").classList.add("active");
  $("btn-live").classList.remove("active");
  $("btn-capture").classList.add("active");
  setStatus("Snapshot mode — Capture or press the microscope button");
});

$("btn-capture").addEventListener("click", () => {
  if (mode === "snapshot") saveSnapshot();
});

async function applyLights() {
  if (!connected) return;
  await cam.setLights($("tog-top").checked, $("tog-bottom").checked);
}

$("tog-top").addEventListener("change", applyLights);
$("tog-bottom").addEventListener("change", applyLights);

$("tog-assist").addEventListener("change", () => {
  assist.enabled = $("tog-assist").checked;
  $("assist-panel").hidden = !assist.enabled;
  if (!assist.enabled) assist.cancelAuto();
  setStatus(assist.enabled ? "Focus Assist on" : "Focus Assist off");
});

$("btn-auto").addEventListener("click", async () => {
  if (!connected || autoBusy) return;
  if (assist.autoRunning) {
    assist.cancelAuto();
    setStatus("Auto optimize cancelled");
    return;
  }
  autoBusy = true;
  assist.startAuto();
  setStatus("Auto optimizing…");
  try {
    while (assist.autoRunning) {
      const msg = await assist.tick(
        lastRgb || imgData.data,
        352,
        288,
        async (bri, con) => {
          await cam.setColourParams(bri, con, 50);
        }
      );
      if (msg) setStatus(msg);
    }
  } finally {
    autoBusy = false;
  }
});

$("btn-reset-peak").addEventListener("click", () => {
  assist.resetPeak();
  updateFocusMeter();
  setStatus("Focus peak reset — turn dial to find a new peak");
});

if (!navigator.usb) {
  setStatus("WebUSB missing — open this page in Chromium or Chrome.");
} else {
  setStatus("Ready. On Linux, unbind gspca first, then Connect QX3.");
}

// Draw placeholder
ctx.fillStyle = "#0a0a0c";
ctx.fillRect(0, 0, canvas.width, canvas.height);
ctx.fillStyle = "#9a9a9a";
ctx.font = "16px system-ui,sans-serif";
ctx.textAlign = "center";
ctx.fillText("Connect the QX3 to begin", canvas.width / 2, canvas.height / 2);
