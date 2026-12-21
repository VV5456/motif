#!/usr/bin/env bash
# Generates labelled placeholder media for mock mode in public/mock/.
# Replace any file with a real fal generation of the same name; nothing else changes.
set -euo pipefail
cd "$(dirname "$0")/../public/mock"
FONT="${FONT:-C\\:/Windows/Fonts/arial.ttf}"

img() { # name, label, color1, color2, size
  local size="${5:-1024x1024}"
  ffmpeg -loglevel error -y -f lavfi -i "gradients=s=${size}:c0=$3:c1=$4:x0=0:y0=0:x1=1024:y1=1024:nb_colors=2,format=rgb24" -frames:v 1 \
    -vf "drawtext=fontfile='${FONT}':text='$2':fontcolor=white@0.92:fontsize=46:x=(w-text_w)/2:y=(h-text_h)/2,drawtext=fontfile='${FONT}':text='SAMPLE · demo mode':fontcolor=white@0.6:fontsize=24:x=(w-text_w)/2:y=h-70" \
    -q:v 3 "$1"
}

img mug-1.jpg "Ceramic mug · marble counter" 0x6b5b4b 0xd8cfc4
img mug-2.jpg "Ceramic mug · soft morning light" 0x3d4a5c 0xc9b8a3
img bakery-1.jpg "Bakery · croissant flat-lay" 0x8a4b2a 0xf2c48d
img bakery-2.jpg "Bakery · storefront story" 0x5a2e3a 0xf0a987 1024x1820
img generic-1.jpg "Your image · option A" 0x2b2d6e 0x8f6bd8
img generic-2.jpg "Your image · option B" 0x1d4a4a 0x6fcfb3
img sample-input.jpg "Sample photo · sneaker on desk" 0x444444 0xb0b0b0
img beach-edit.jpg "Background removed · on a beach" 0x1e6f9f 0xf3d9a4

vid() { # name, label, color1, color2
  ffmpeg -loglevel error -y -f lavfi -i "gradients=s=1280x720:c0=$3:c1=$4:speed=0.02:d=5:r=24" \
    -vf "drawtext=fontfile='${FONT}':text='$2':fontcolor=white@0.92:fontsize=44:x=(w-text_w)/2:y=(h-text_h)/2,drawtext=fontfile='${FONT}':text='SAMPLE · demo mode':fontcolor=white@0.6:fontsize=22:x=(w-text_w)/2:y=h-60,format=yuv420p" \
    -c:v libx264 -preset veryfast -crf 28 -movflags +faststart -an "$1"
  ffmpeg -loglevel error -y -i "$1" -frames:v 1 -q:v 4 "${1%.mp4}-poster.jpg"
}

vid waves-sunset.mp4 "Waves at sunset · 5s" 0xff7e5f 0x2b5876
vid animated.mp4 "Your image, animated · 5s" 0x4b2a8a 0xe07bb0
echo "done: $(ls)"
