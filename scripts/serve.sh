#!/bin/bash
# Serve the QX3 WebUSB app on localhost (secure context for WebUSB).
cd "$(dirname "$0")/.."
PORT="${1:-8765}"
echo "QX3 web app: http://127.0.0.1:${PORT}/"
echo "On Linux: ./scripts/qx3_webusb_unbind.sh after plugging the microscope"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
