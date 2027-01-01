#!/bin/sh
# Makes server/chessEngine.ts from chal.c and glue.c. Needs clang and wasm-ld (LLVM); only when the C code changes.
cd "$(dirname "$0")" || exit 1
clang --target=wasm32 -O3 -msimd128 -mbulk-memory -std=gnu99 -ffreestanding -nostdlib -Iwasm -w -Wl,--no-entry -Wl,-z,stack-size=4194304 -Wl,--strip-all -o chal.wasm glue.c || exit 1
{ printf '/*! The chess engine Chal (https://github.com/namanthanki/chal) as WebAssembly. Made by chess-engine/build.sh: do not change by hand.\n\n'; cat LICENSE; printf '*/\nexport const ENGINE = "'; base64 -w0 chal.wasm; printf '";\n'; } > ../server/chessEngine.ts
ls -l chal.wasm; rm chal.wasm
