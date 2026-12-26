#!/usr/bin/env bash
# llama.cpp b13368 needs glibc 2.38, so it runs in an Ubuntu 24.04 container with the host's GPU passed through.
# Part of the model runs on the CPU. -t 5 of 8 cores leaves room for a browser; with all 8, Chrome beside it cut generation from 50 to 10 tokens/s.
set -euo pipefail
cd "${LOCAL_LLM_DIR:-$HOME/local-llm}"
nvidia-smi >/dev/null
[ -e /dev/nvidia-uvm ] || sudo modprobe nvidia-uvm
L=/usr/lib/x86_64-linux-gnu
args=()
for d in /dev/nvidia0 /dev/nvidiactl /dev/nvidia-uvm; do args+=(--device "$d"); done
for f in libcuda.so.1 libnvidia-ml.so.1 libnvidia-ptxjitcompiler.so.1; do args+=(-v "$(readlink -f $L/$f):/drv/$f:ro"); done
docker image inspect local-llm-base >/dev/null 2>&1 || printf "FROM ubuntu:24.04\nRUN apt-get update && apt-get install -y libgomp1 libssl3 libstdc++6 ca-certificates\n" | docker build -t local-llm-base -
docker rm -f local-llm >/dev/null 2>&1 || true
exec docker run --name local-llm "${args[@]}" -v "$PWD:/w:ro" -p 127.0.0.1:8080:8080 \
  -e LD_LIBRARY_PATH=/w/llama/llama-b13368:/w/llama/cudart-llama-b13368-bin-ubuntu-cuda-12.8-x64:/drv \
  local-llm-base /w/llama/llama-b13368/llama-server \
  -m /w/models/gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf --host 0.0.0.0 --port 8080 \
  -c 32768 -np 1 -t 5 --reasoning off --temp 1.0 --top-p 0.95 --top-k 64 "$@"
