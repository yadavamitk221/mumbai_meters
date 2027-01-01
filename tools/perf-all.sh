#!/bin/bash
# Runs the six benchmark scenarios one after another for the given quality tiers.  tools/perf-all.sh "medium high" [extra url params]
cd "$(dirname "$0")/.."
for q in ${1:-medium high}; do
  x="q=$q${2:+&$2}"
  node tools/perf.mjs --label "$q a-marine"  --q "$x" --hold KeyW --advance 6
  node tools/perf.mjs --label "$q b-fort"    --q "$x&spawn=560,-150,180"
  node tools/perf.mjs --label "$q c-colaba"  --q "$x&spawn=440,800,0"
  node tools/perf.mjs --label "$q d-night"   --q "$x&time=21.5&rain=0.9"
  node tools/perf.mjs --label "$q e-gateway" --q "$x&spawn=640,940,270"
  node tools/perf.mjs --label "$q f-csmt"    --q "$x&spawn=780,-1000,90"
done
