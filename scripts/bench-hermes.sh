#!/usr/bin/env bash
# CLI-only benchmark. No Xcode, CocoaPods, simulator or changes to the game.
set -euo pipefail
[[ "$(uname -s)" == Darwin ]] || { echo "Use make bench on non-macOS hosts."; exit 1; }
scratch=$(mktemp -d "${TMPDIR:-/tmp}/unbounded-bench.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
cd "$(dirname "$0")/.."
root=$PWD
version=$(awk -F= '/HERMES_VERSION_NAME/{ print $2 }' node_modules/react-native/sdks/hermes-engine/version.properties)
[[ "$version" == 260318099.0.5 ]] || { echo 'Update the pinned Hermes release digest before running.'; exit 1; }
compiler=$(node -p "require('path').join(require('path').dirname(require('module').createRequire(require.resolve('react-native/package.json')).resolve('hermes-compiler')),'hermesc/osx-bin/hermesc')")
pnpm exec esbuild scripts/bench-scene.ts --bundle --platform=browser --target=es2019 --minify \
  --banner:js='var self=globalThis,performance={now:timer},console={warn:print,error:print,log:print},navigator={userAgent:"react-native"};' \
  --outfile="$scratch/perf.js"
# The very same rider has to take the same path in native release bytecode.
seconds=${QA_SECONDS:-120}
[[ "$seconds" =~ ^[1-9][0-9]{0,3}$ && "$seconds" -le 3600 ]] || { echo 'Set QA_SECONDS to an integer from 1 through 3600.'; exit 1; }
QA_SECONDS="$seconds" pnpm exec tsx scripts/qa-motion.mjs --reference > "$scratch/expected"
pnpm exec esbuild scripts/trajectories.ts --bundle --platform=browser --target=es2019 --minify \
  --global-name=Motion --footer:js='var tracks=Motion.trajectories('"$seconds"');Object.keys(tracks).forEach(function(k){print(k+" "+tracks[k].join(","))});' \
  --outfile="$scratch/verify.js"
cd "$scratch"
"$compiler" -O -w -emit-binary verify.js -out verify.hbc
"$compiler" -O -w -emit-binary perf.js -out perf.hbc
url="https://repo.maven.apache.org/maven2/com/facebook/hermes/hermes-ios/$version/hermes-ios-$version-hermes-ios-release.tar.gz"
curl -fsSL --max-filesize 30000000 "$url" -o release.tar.gz
echo '4e137490ffdf5b145bd629c5cabdfe9aee54573308d7c357bc3300ac78d64507  release.tar.gz' | shasum -a 256 -c
tar -xzf release.tar.gz ./destroot/Library/Frameworks/macosx/ ./destroot/include/
clang++ -O2 -std=c++20 "$root/scripts/bench-host.cpp" -I destroot/include \
  -I "$root/node_modules/react-native/ReactCommon/jsi" \
  -F destroot/Library/Frameworks/macosx -framework hermesvm \
  "-Wl,-rpath,$scratch/destroot/Library/Frameworks/macosx" -o runner
echo "Hermes $version · count / p50 / p95 / p99 / max in ms"
./runner perf.hbc
./runner verify.hbc > actual
cmp expected actual
echo "Hermes and Node agreed on every second of $(wc -l <actual | tr -d ' ') rides of ${seconds}s."
