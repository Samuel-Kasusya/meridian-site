#!/bin/bash
# Slice a Seedance master video into named scroll-scrub frame sequences.
#
# Usage:
#   slice_frames.sh <master.mp4> <name:start:end> [name:start:end ...]
# Use the literal word "end" for the final cut to run to the video's duration.
#
# Example (three sequences from one master):
#   slice_frames.sh assets/video/master.mp4 hero:0:3.29 orchestration:3.29:6.2 scale:6.2:end
#
# Output: assets/frames/<name>/f_0001.jpg ...  plus assets/frames/manifest.json
set -euo pipefail

SRC="$1"; shift
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FRAMES="$ROOT/assets/frames"
FPS="${FPS:-24}"          # override with FPS=30 slice_frames.sh ...
WIDTH="${WIDTH:-1600}"    # frame width; height auto (keeps aspect)
QUALITY="${QUALITY:-3}"   # ffmpeg -q:v, lower = better/larger

DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SRC")

for spec in "$@"; do
  name="${spec%%:*}"
  rm -rf "$FRAMES/$name"
  mkdir -p "$FRAMES/$name"
done

slice () { # name start end
  local name="$1" start="$2" end="$3"
  [ "$end" = "end" ] && end="$DUR"
  ffmpeg -v error -ss "$start" -to "$end" -i "$SRC" \
    -vf "fps=$FPS,scale=$WIDTH:-2" -q:v "$QUALITY" \
    "$FRAMES/$name/f_%04d.jpg"
  echo "  $name: $start -> $end"
}

echo "Slicing $SRC (duration ${DUR}s) @ ${FPS}fps ${WIDTH}px:"
NAMES=()
for spec in "$@"; do
  IFS=':' read -r name start end <<< "$spec"
  slice "$name" "$start" "$end"
  NAMES+=("$name")
done

python3 - "$FRAMES" "${NAMES[@]}" <<'PY'
import json, os, sys
frames = sys.argv[1]
names = sys.argv[2:]
manifest = {"sequences": {}}
for name in names:
    d = os.path.join(frames, name)
    count = len([f for f in os.listdir(d) if f.endswith(".jpg")])
    manifest["sequences"][name] = {"path": f"assets/frames/{name}/", "count": count}
with open(os.path.join(frames, "manifest.json"), "w") as f:
    json.dump(manifest, f, indent=2)
print(json.dumps(manifest, indent=2))
PY
