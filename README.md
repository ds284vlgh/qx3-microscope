# QX3 Microscope

**MIT-licensed** open-source WebUSB app for the Intel Play / Digital Blue **QX3** USB microscope (`0813:0001`).

Runs in **Chrome / Chromium / Chrome OS** — no native driver install on Chromebooks. Talks to the microscope directly over WebUSB, decodes CPiA frames in the browser, and provides Live / Snapshot modes with top & bottom lights.

[![Deploy GitHub Pages](https://github.com/ds284vlgh/qx3-microscope/actions/workflows/pages.yml/badge.svg)](https://github.com/ds284vlgh/qx3-microscope/actions/workflows/pages.yml)

**Live app:** https://ds284vlgh.github.io/qx3-microscope/

> Status: the CPiA protocol/decoder port is implemented and the UI is tested in Chromium, but streaming with real QX3 hardware over WebUSB is still being validated. Issues and reports welcome.

## Features

- Live preview (CPiA decode in JS, smooth canvas upscale)
- Snapshot mode (on-screen Capture; microscope button when the device reports it)
- Top / bottom illuminators (`WriteMCPort`, same polarity as Linux `gspca_cpia1`)
- Optional Focus Assist (off by default): sharpness meter + auto brightness/contrast

## Browser support

| Browser | Works? |
| --- | --- |
| Chrome / Chromium / Edge | Yes (WebUSB) |
| Chrome OS | Yes (recommended target) |
| Firefox / Safari | No WebUSB |

Requires a **secure context**: HTTPS (GitHub Pages) or `http://localhost`.

## Use on a Chromebook

1. Open the GitHub Pages URL in Chrome.
2. Plug in the QX3.
3. Click **Connect QX3** and approve the device.
4. Optional: install as a PWA from the address bar (Add to Shelf / Install).

Chrome OS kernels do **not** ship `gspca_cpia1`, so the device is usually free for WebUSB.

## Local development (Linux / Raspberry Pi)

```bash
# optional once: udev permissions + auto-unbind of gspca
sudo cp udev/99-qx3-webusb.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules && sudo udevadm trigger

bash scripts/serve.sh
# -> http://127.0.0.1:8765/

# if Chromium cannot claim the interface:
bash scripts/qx3_webusb_unbind.sh
```

Replug the microscope to restore the normal Linux V4L2/`gspca` path for other apps.

## Deployment

Pushes to `main` deploy automatically to GitHub Pages via
[`.github/workflows/pages.yml`](.github/workflows/pages.yml).
Requires **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## License

- **Project code:** [MIT](LICENSE)
- **`js/cpia_decode.js`:** [LGPL-2.1-or-later](LICENSES/LGPL-2.1-or-later.txt) (port of FFmpeg’s CPiA decoder) — see [NOTICE](NOTICE)

## Credits

- Linux `gspca` / `cpia1` driver authors (protocol reference)
- FFmpeg `libavcodec/cpia.c` (decoder port)
