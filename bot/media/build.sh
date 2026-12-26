#!/bin/sh
# Rebuilds ../media.wasm from media.c. Needed only after a change in media.c or in the letters of the font.
# Needs python3; takes the compiler (zig) and fonttools from PyPI into a temporary folder. Nothing here runs on deploy.
# Sources: minih264 (CC0), stb (public domain), Oswald (SIL OFL 1.1).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=${MEDIA_WORK:-$(mktemp -d)}
cd "$work"
get() {   # url file sha256
  [ -f "$2" ] || curl -fsSL "$1" -o "$2"
  echo "$3  $2" | shasum -a 256 -c - >/dev/null || { echo "unexpected content: $2" >&2; exit 1; }
}
stb=https://raw.githubusercontent.com/nothings/stb/21866938dc8288aec83f31bb02e655a0d3847cd7
get https://raw.githubusercontent.com/lieff/minih264/5d2b0058143ae225a7eb9664bba1f7324ab4a098/minih264e.h minih264e.h 2e1741fd7eebd067d44410d089f7616f7283766fe79304d202a6ee94a4f7d365
get $stb/stb_image.h stb_image.h dfc2aadda6295f67f677587773f25e5bf8c8ad427ed0db7c518525c91e72e020
get $stb/stb_image_write.h stb_image_write.h 5d89edc8bffd848f3e138b2a1dbec67aadbed591894bde16ade7c83dc233af9b
get $stb/stb_truetype.h stb_truetype.h 428cfe93520f2aed5e413a220b0db5bba5b17e2ebe5a64e4a8efa9eeeb67ec5f
[ -f Oswald.ttf ] || curl -fsSL "https://raw.githubusercontent.com/google/fonts/main/ofl/oswald/Oswald%5Bwght%5D.ttf" -o Oswald.ttf
[ -x venv/bin/python ] || { python3 -m venv venv; venv/bin/pip -q install ziglang==0.17.1 fonttools; }
venv/bin/fonttools varLib.instancer Oswald.ttf wght=500 -o font500.ttf -q
venv/bin/pyftsubset font500.ttf --text="0123456789., –кгДОПСЛЕ" --layout-features="" --no-hinting --output-file=font.ttf
venv/bin/python - <<'PY'
d = open("font.ttf", "rb").read()
open("font.h", "w").write("static const unsigned char font_ttf[] = {" + ",".join(map(str, d)) + "};\n")
PY
venv/bin/python -m ziglang cc -target wasm32-wasi -mexec-model=reactor -O3 -msimd128 -DNDEBUG -fno-sanitize=undefined \
  -w -I. -Wl,--strip-all -Wl,--max-memory=67108864 "$here/media.c" -o "$here/../media.wasm"
ls -l "$here/../media.wasm"
