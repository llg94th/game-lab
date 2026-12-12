#!/usr/bin/env bash
# Shots at given sim times, tiled side by side: sheet.sh <game-dir> <seed> <name> t1 t2 ...  -> <game>/out/sheet-<name>.png
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; G="$(cd "$1" && pwd)"; SEED=$2; NAME=$3; shift 3
FF="$HERE/../../../../tools/ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe"
ins=(); n=0
for t in "$@"; do node "$HERE/rec.mjs" "$G" shot --seed "$SEED" --at "$t" --name "$NAME-$t" >/dev/null; ins+=(-i "$G/out/shot-$NAME-$t.png"); n=$((n+1)); done
"$FF" -y -loglevel error "${ins[@]}" -filter_complex "hstack=$n,scale=$((300*n)):-1" "$G/out/sheet-$NAME.png"
echo "$G/out/sheet-$NAME.png"
