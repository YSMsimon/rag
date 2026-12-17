import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

MAX_LENGTH = 512
BATCH_SIZE = 32

def model_fn(model_dir):
    tokenizer = AutoTokenizer.from_pretrained(model_dir)
    model = AutoModelForSequenceClassification.from_pretrained(model_dir)
    model.eval()
    return tokenizer, model

def predict_fn(data, loaded):
    """{"query": "...", "texts": ["...", ...]}"""
    tokenizer,model = loaded
    query = data["query"]
    texts = data["texts"]
    scores = []
    for start in range(0, len(texts), BATCH_SIZE):
        part = texts[start:start + BATCH_SIZE]
        batch = tokenizer(
            [query] * len(part),
            part,
            truncation="only_second",
            max_length=MAX_LENGTH,
            padding=True,
            return_tensors="pt",
        )
        with torch.no_grad():
            logits=model(**batch).logits[:, 0]
        scores.extend(logits.tolist())
    return {"scores": scores}
