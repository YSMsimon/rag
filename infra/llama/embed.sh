set -euo pipefail
cd "$(dirname "$0")"

MODEL="models/Qwen3-Embedding-0.6B-Q8_0.gguf"
PORT=8081

TOKENS=8192

exec llama-server \
  --model "$MODEL" \
  --embedding \
  --pooling last \
  --ctx-size "$TOKENS" \
  --batch-size "$TOKENS" \
  --ubatch-size "$TOKENS" \
  --parallel 1 \
  --host 127.0.0.1 \
  --port "$PORT"