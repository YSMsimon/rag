"""Turn a QASPER json file into one markdown file per paper, plus eval questions.

usage: python convert/qasper.py <qasper-json> <docs-folder> <questions-json>
"""

import json
import sys
from pathlib import Path


def section_path(name: str) -> list[str]:
    """'Model ::: Encoder' -> ['Model', 'Encoder']"""
    parts = []
    for part in name.split(":::"):
        part = part.strip()
        if part != "":
            parts.append(part)
    return parts


def safe_paragraph(text: str) -> str:
    """A paragraph starting with # or ``` would look like a heading or a code fence to the chunker"""
    if text.startswith("#") or text.startswith("```"):
        return "\\" + text
    return text


def paper_markdown(paper: dict) -> tuple[str, dict[str, str]]:
    """The paper as markdown, and which section (as 'A > B') each paragraph is in."""
    lines = [f"# {paper['title']}", "", "## Abstract", "", paper["abstract"].strip(), ""]
    where = {paper["abstract"].strip(): "Abstract"}
    previous: list[str] = []
    for section in paper["full_text"]:
        path = previous
        if section["section_name"] is not None:
            named = section_path(section["section_name"])
            if len(named) > 0:
                path = named
        same = 0
        while same < len(path) and same < len(previous) and path[same] == previous[same]:
            same += 1
        for depth in range(same, len(path)):
            level = min(2 + depth, 6)
            lines += ["#" * level + " " + path[depth], ""]
        previous = path
        for text in section["paragraphs"]:
            text = text.strip()
            if text == "":
                continue
            lines += [safe_paragraph(text), ""]
            where[text] = " > ".join(path)
    return "\n".join(lines), where


def evidence_sections(qa: dict, where: dict[str, str]) -> list[str]:
    """The sections that hold the evidence paragraphs, from every annotator's answer."""
    sections = []
    for answer in qa["answers"]:
        for text in answer["answer"]["evidence"]:
            text = text.strip()
            if text.startswith("FLOAT SELECTED"):
                continue
            if text in where and where[text] not in sections:
                sections.append(where[text])
    return sections


def evidence_paragraphs(qa: dict, where: dict[str, str]) -> list[str]:
    """The evidence paragraphs themselves, from every annotator's answer, for training labels."""
    paragraphs = []
    for answer in qa["answers"]:
        for text in answer["answer"]["evidence"]:
            text = text.strip()
            if text.startswith("FLOAT SELECTED"):
                continue
            if text in where and text not in paragraphs:
                paragraphs.append(text)
    return paragraphs


def reference_answer(qa: dict) -> str:
    """The first annotator's answer as plain text, kept for the answer eval later."""
    for answer in qa["answers"]:
        a = answer["answer"]
        if a["unanswerable"]:
            continue
        if a["free_form_answer"] != "":
            return a["free_form_answer"].strip()
        if len(a["extractive_spans"]) > 0:
            return ", ".join(a["extractive_spans"])
        if a["yes_no"] is True:
            return "Yes"
        if a["yes_no"] is False:
            return "No"
    return ""


def main() -> None:
    if len(sys.argv) != 4:
        sys.exit("usage: python convert/qasper.py <qasper-json> <docs-folder> <questions-json>")
    papers = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    docs_dir = Path(sys.argv[2])
    docs_dir.mkdir(parents=True, exist_ok=True)

    questions = []
    no_text_evidence = 0
    for paper_id, paper in papers.items():
        if "/" in paper_id or ".." in paper_id:
            print("skipped paper", paper_id)
            continue
        file = f"{paper_id}.md"
        markdown, where = paper_markdown(paper)
        (docs_dir / file).write_text(markdown, encoding="utf-8")
        for qa in paper["qas"]:
            sections = evidence_sections(qa, where)
            if len(sections) == 0:
                no_text_evidence += 1
                continue
            expected = []
            for section in sections:
                expected.append({"file": file, "heading": section})
            questions.append({
                "id": qa["question_id"],
                "question": f'In the paper "{paper["title"]}": {qa["question"].strip()}',
                "answer": reference_answer(qa),
                "expected": expected,
                "evidence": evidence_paragraphs(qa, where),
            })

    out = Path(sys.argv[3])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(questions, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {len(papers)} papers to {docs_dir}")
    print(f"wrote {len(questions)} questions to {out} ({no_text_evidence} skipped: no text evidence)")


if __name__ == "__main__":
    main()