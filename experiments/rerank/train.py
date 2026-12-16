"""Fine-tune the MiniLM cross-encoder on QASPER train pairs, and keep the epoch that scores best on dev.
usage: python rerank/train.py <train-candidates-folder> <dev-candidates-folder> <output-folder>
"""

import random
import sys
import time
from pathlib import Path

import torch
from torch import nn
from torch.utils.data import DataLoader
from transformers import AutoModelForSequenceClassification, AutoTokenizer

from candidates import evaluate, hybrid_scores, load_chunks, load_questions, print_metrics

MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"
MAX_LENGTH = 512
NEGATIVES_PER_QUESTION = 8
BATCH_SIZE = 16
EPOCHS = 3
PEAK_LR = 2e-5
WARMUP_FRACTION = 0.1
PATIENCE = 1
PRINT_EVERY = 200

def make_pairs(questions: list[dict], chunks: dict[str, dict], rng: random.Random) -> list[tuple[str, str, float]]:
    pairs = []
    for question in questions:
        for chunk_id in question["positives"]:
            pairs.append((question["question"], chunks[chunk_id]["text"], 1.0))
        negatives = []
        for candidate in question["candidates"]:
            if candidate["label"] == 0:
                negatives.append(candidate["chunk_id"])
        count = min(NEGATIVES_PER_QUESTION, len(negatives))
        for chunk_id in rng.sample(negatives, count):
            pairs.append((question["question"], chunks[chunk_id]["text"], 0.0))
    return pairs

def collate(batch: list[tuple[str, str, float]]):
    questions = []
    texts = []
    labels = []
    for question, text, label in batch:
        questions.append(question)
        texts.append(text)
        labels.append(label)
    encoded = tokenizer(questions, texts, truncation="only_second", max_length=MAX_LENGTH, padding=True, return_tensors="pt")
    return encoded, torch.tensor(labels)

def score(questions: list[dict], chunks:dict[str, dict]) -> dict[str, list[float]]:
    model.eval()
    scores = {}
    with torch.no_grad():
        for question in questions:
            texts = []
            for candidate in question["candidates"]:
                texts.append(chunks[candidate["chunk_id"]]["text"])
            repeated = [question["question"]] * len(texts)
            batch = tokenizer(repeated, texts, truncation="only_second", max_length=MAX_LENGTH, padding=True, return_tensors="pt").to(device)
            scores[question["id"]] = model(**batch).logits.squeeze(-1).float().cpu().tolist()
    model.train()
    return scores


def save(folder: Path) -> None:
    model.save_pretrained(folder)
    tokenizer.save_pretrained(folder)

if len(sys.argv) != 4:
    sys.exit("usage: python rerank/train.py <train-candidates-folder> <dev-candidates-folder> <output-folder>")

train_folder = Path(sys.argv[1])
dev_folder = Path(sys.argv[2])
out_dir = Path(sys.argv[3])

random.seed(0)
torch.manual_seed(0)
rng = random.Random(0)

device = torch.device("cpu")
if torch.backends.mps.is_available():
    device = torch.device("mps")

tokenizer = AutoTokenizer.from_pretrained(MODEL)
model = AutoModelForSequenceClassification.from_pretrained(MODEL).to(device)

train_questions = load_questions(train_folder)
train_chunks = load_chunks(train_folder)
dev_questions = load_questions(dev_folder)
dev_chunks = load_chunks(dev_folder)
pairs = make_pairs(train_questions, train_chunks, rng)

positives = 0
for pair in pairs:
    positives += int(pair[2])
loader = DataLoader(pairs, batch_size=BATCH_SIZE, shuffle=True, collate_fn=collate)

loss_fn = nn.BCEWithLogitsLoss()
optimizer = torch.optim.AdamW(model.parameters(), lr=PEAK_LR, weight_decay=0.01)
total_steps = EPOCHS * len(loader)
warmup_steps = int(WARMUP_FRACTION * total_steps)

def lr_factor(step: int) -> float:
    if step < warmup_steps:
        return (step + 1) / warmup_steps
    return max(0.0, (total_steps - step) / (total_steps - warmup_steps))

scheduler = torch.optim.lr_scheduler.LambdaLR(optimizer, lr_factor)

print_metrics("hybrid", evaluate(dev_questions, hybrid_scores(dev_questions)))
start = time.perf_counter()
metrics = evaluate(dev_questions, score(dev_questions, dev_chunks))
print_metrics("epoch 0", metrics)
print(f"dev scoring took {time.perf_counter() - start:.0f} s")
best_mrr = metrics["MRR@10"]
best_epoch=0
save(out_dir)

epochs_without_improvement = 0
for epoch in range(1, EPOCHS + 1):
    model.train()
    start = time.perf_counter()
    running_loss = 0.0
    for step, (batch, labels) in enumerate(loader, start=1):
        batch = batch.to(device)
        labels = labels.to(device)
        logits = model(**batch).logits.squeeze(-1)
        loss = loss_fn(logits, labels)

        optimizer.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
        optimizer.step()
        scheduler.step()

        running_loss += loss.item()
        if step % PRINT_EVERY == 0:
            print(f"epoch {epoch}  step {step}/{len(loader)}  loss {running_loss / PRINT_EVERY:.4f}  "f"lr {scheduler.get_last_lr()[0]:.1e}  {time.perf_counter() - start:.0f} s")
            running_loss = 0.0

    print(f"epoch {epoch} trained in {time.perf_counter() - start:.0f} s")
    metrics = evaluate(dev_questions, score(dev_questions, dev_chunks))
    print_metrics(f"epoch {epoch}", metrics)
    if metrics["MRR@10"] > best_mrr:
        best_mrr = metrics["MRR@10"]
        best_epoch = epoch
        epochs_without_improvement = 0
        save(out_dir)
        print(f"new best: saved to {out_dir}")
    else:
        epochs_without_improvement += 1
        if epochs_without_improvement >= PATIENCE:
            print(f"stopping: dev MRR@10 has not improved for {PATIENCE} epoch")
            break

print(f"best epoch {best_epoch}, dev MRR@10 {best_mrr:.3f}, model in {out_dir}")