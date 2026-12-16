import json
from pathlib import Path

def load_questions(folder: Path) -> list[dict]:
    questions = []
    with open(folder / "candidates.jsonl", encoding="utf-8") as file:
        for line in file:
            questions.append(json.loads(line))
    return questions

def load_chunks(folder: Path) -> dict[str, dict]:
    chunks = {}
    with open(folder / "chunks.jsonl", encoding="utf-8") as file:
        for line in file:
            chunk = json.loads(line)
            chunks[chunk["chunk_id"]] = chunk
    return chunks

def evaluate(questions: list[dict], scores: dict[str, list[float]]) -> dict[str, float]:
    found_at = {1: 0, 5: 0, 10: 0, 50: 0}
    reciprocal_sum = 0.0
    for question in questions:
        candidate_scores = scores[question["id"]]
        order = sorted(range(len(question["candidates"])), key=lambda i: candidate_scores[i], reverse=True)
        first_hit = 0
        for position, index in enumerate(order, start=1):
            if question["candidates"][index]["hit"]:
                first_hit = position
                break
        for k in found_at:
            if first_hit > 0 and first_hit <= k:
                found_at[k] += 1
        if first_hit > 0 and first_hit <= 10:
            reciprocal_sum += 1 / first_hit
    total = len(questions)
    metrics = {}
    for k, count in found_at.items():
        metrics[f"recall@{k}"] = count / total
    metrics["MRR@10"] = reciprocal_sum / total
    return metrics

def hybrid_scores(questions: list[dict]) -> dict[str, list[float]]:
    scores = {}
    for question in questions:
        scores[question["id"]] = [-candidate["rank"] for candidate in question["candidates"]]
    return scores

def print_metrics(name: str, metrics: dict[str, float]) -> None:
    parts = []
    for key, value in metrics.items():
        parts.append(f"{key} {value:.3f}")
    print(f"{name:<12} " + "  ".join(parts))