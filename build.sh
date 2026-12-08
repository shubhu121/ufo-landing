#!/bin/bash
# Assemble the single self-contained file: three.js (minified IIFE) + readable scene code.
set -e
cd "$(dirname "$0")"
OUT=ufo-landing.html
mkdir -p build
cat src/[1-6]*.js > build/scene.js
node --check build/scene.js
{
  cat src/00_head.html
  echo '<script>'
  echo '/*! three.js r187 | MIT License | Copyright 2010-2026 three.js authors | bundled with OrbitControls + BufferGeometryUtils */'
  cat vendor/three.iife.min.js
  echo '</script>'
  echo '<script>'
  echo '(function () {'
  echo "'use strict';"
  cat build/scene.js
  echo '})();'
  echo '</script>'
  cat src/99_tail.html
} > "$OUT"
ls -la "$OUT" | awk '{print $5, $9}'
