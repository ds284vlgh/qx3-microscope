#!/bin/bash
# Unbind Linux gspca_cpia1 from the QX3 so Chromium WebUSB can claim it.
# Usage: ./qx3_webusb_unbind.sh
# Safe to re-run. Replug USB (or reboot) to restore the V4L2/pygame path.

set -euo pipefail

VID="0813"
PID="0001"

echo "Looking for QX3 USB device (${VID}:${PID})..."

found=0
for dev in /sys/bus/usb/devices/*; do
  [[ -f "$dev/idVendor" && -f "$dev/idProduct" ]] || continue
  v=$(tr -d '[:space:]' <"$dev/idVendor" | tr 'A-F' 'a-f')
  p=$(tr -d '[:space:]' <"$dev/idProduct" | tr 'A-F' 'a-f')
  [[ "$v" == "$VID" && "$p" == "$PID" ]] || continue
  found=1
  echo "Found device at $dev"

  for iface in "$dev":*; do
    [[ -d "$iface" ]] || continue
    driver_link="$iface/driver"
    if [[ -L "$driver_link" ]]; then
      drv=$(basename "$(readlink -f "$driver_link")")
      name=$(basename "$iface")
      echo "  Interface $name claimed by $drv — unbinding..."
      if echo -n "$name" >"$driver_link/unbind" 2>/dev/null; then
        echo "  Unbound $name from $drv"
      else
        echo "  Need elevated rights; trying sudo..."
        echo -n "$name" | sudo tee "$driver_link/unbind" >/dev/null
        echo "  Unbound $name from $drv (via sudo)"
      fi
    else
      echo "  Interface $(basename "$iface") already unclaimed"
    fi
  done
done

if [[ "$found" -eq 0 ]]; then
  echo "QX3 not plugged in. Plug it in, then run this script again."
  exit 1
fi

# Show video nodes (should no longer list QX3 after unbind)
if command -v v4l2-ctl >/dev/null 2>&1; then
  echo
  echo "Current V4L2 devices:"
  v4l2-ctl --list-devices 2>/dev/null || true
fi

echo
echo "Ready for WebUSB. Open http://127.0.0.1:8765/ in Chromium and click Connect."
echo "To restore Linux V4L2/pygame later: unplug and replug the microscope."
