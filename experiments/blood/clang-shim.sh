#!/bin/sh
# Blood 0.0.19 writes `getelementptr nuw` for WebAssembly, which Clang 18 can't read. The marker is an optimizer hint,
# so dropping it changes no answer. Use as BLOOD_CC; a newer Clang needs no shim.
for a in "$@"; do
  case "$a" in *.ll) sed -i -E 's/getelementptr (inbounds )?(nusw )?nuw /getelementptr \1/g' "$a" ;; esac
done
exec "${REAL_CC:-clang}" "$@"
