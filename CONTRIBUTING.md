# Contributing

Issues and pull requests are welcome.

## Dev setup

```bash
./scripts/serve.sh
# open http://127.0.0.1:8765/
```

On Linux, if WebUSB cannot claim the device:

```bash
./scripts/qx3_webusb_unbind.sh
```

## Project layout

| Path | Role |
| --- | --- |
| `index.html` / `styles.css` | UI shell |
| `js/qx3_usb.js` | WebUSB + CPiA camera protocol |
| `js/cpia_decode.js` | CPiA decoder (**LGPL-2.1-or-later**) |
| `js/focus_assist.js` | Optional focus meter / auto exposure search |
| `js/app.js` | UI wiring |
| `udev/` / `scripts/` | Linux helpers (not required on Chrome OS) |

## License notes

- New files should be **MIT** unless they derive from LGPL/GPL sources.
- Changes to `js/cpia_decode.js` remain under **LGPL-2.1-or-later**.
