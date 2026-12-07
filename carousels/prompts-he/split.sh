#!/usr/bin/env bash
# Splits renders/full.mp4 into one MP4 per slide (Instagram carousel items) plus a PNG of each final frame.
set -euo pipefail
cd "$(dirname "$0")"
OUT=renders/slides
mkdir -p "$OUT"
# start:duration per slide, matching DUR in build.py
SLIDES=("0:6" "6:12" "18:11" "29:12" "41:12" "53:12" "65:8" "73:8")
i=1
for s in "${SLIDES[@]}"; do
  start=${s%%:*}; dur=${s##*:}
  ffmpeg -loglevel error -y -ss "$start" -i renders/full.mp4 -t "$dur" \
    -c:v libx264 -crf 16 -preset slow -pix_fmt yuv420p -movflags +faststart -an "$OUT/slide$i.mp4"
  ffmpeg -loglevel error -y -sseof -0.1 -i "$OUT/slide$i.mp4" -frames:v 1 "$OUT/slide$i.png"
  i=$((i+1))
done
ls -la "$OUT"
