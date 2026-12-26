# Local model fallback (development only)

Plays LiteDnD's text turns on a 16 GB NVIDIA GPU when Gemini is unavailable. Images, speech and music do not work.
Tested on a Tesla T4: Gemma 4 26B A4B (4-bit), llama.cpp b13368, about 50 to 65 seconds per turn.

First-time setup (about 15 GB of downloads):

```bash
# 1. NVIDIA driver, on a Devin machine
git clone https://github.com/CognitionAI/actions.git ~/cognition-actions
env INPUT_VERSION= INPUT_TIMEOUT-SECONDS=600 node ~/cognition-actions/setup-nvidia-driver/dist/index.js
nvidia-smi

# 2. Engine and model
mkdir -p ~/local-llm/llama ~/local-llm/models && cd ~/local-llm
R=https://github.com/ggml-org/llama.cpp/releases/download/b13368
curl -L $R/llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz | tar xz -C llama
curl -L $R/cudart-llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz | tar xz -C llama
curl -L -o models/gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf https://huggingface.co/unsloth/gemma-4-26B-A4B-it-qat-GGUF/resolve/main/gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf
```

Every start, from the repository, in two terminals:

```bash
scripts/local-llm/serve.sh   # loads for 2 to 5 minutes; ready when curl localhost:8080/health says ok
NEXT_PUBLIC_LOCAL_LLM_URL=http://127.0.0.1:8080/v1 npm run dev
```

Open http://localhost:3000/play and enter any text as the API key. Turn off automatic portraits and scene images in Settings.
`checks.ts` plays the thief, knockout and death checks; `conversation-save.ts` writes a save to import for the violent conversation.
