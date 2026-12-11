# Local embeddings with llama.cpp

Runs an embedding model on this Mac behind an OpenAI-style HTTP API,
so the RAG can embed chunks and queries without a hosted API.

## Setup

1. `brew install llama.cpp`
2. Download the model into `models/` (gitignored):
   `curl -L -o models/Qwen3-Embedding-0.6B-Q8_0.gguf https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/main/Qwen3-Embedding-0.6B-Q8_0.gguf`
3. `./embed.sh` (model, port and batch sizes are set at the top of the script)

## How it works

- GGUF: one file with the weights, the tokenizer and the model settings.
- Q8_0: weights stored in 8 bits, about half the size of f16 with almost the same quality.
- An embedding is a single forward pass (prefill only, no generation).
- Pooling `last`: the vector of the last token becomes the embedding of the whole text.
- The whole input must fit in one physical batch (`--ubatch-size`), or the server rejects it.
- Queries get an instruction prefix, documents do not:
  `Instruct: Given a question, retrieve passages from research papers that answer it\nQuery: <question>`

## Check it works

    curl -s http://127.0.0.1:8081/health
    curl -s http://127.0.0.1:8081/v1/embeddings -H "Content-Type: application/json" \
      -d '{"input": ["first text", "second text"]}' \
      | python3 -c 'import json,sys; d=json.load(sys.stdin)["data"]; print(len(d), "vectors of", len(d[0]["embedding"]), "dims")'