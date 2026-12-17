import shutil
import sys
import tarfile
import tempfile
from pathlib import Path

from transformers import AutoModelForSequenceClassification, AutoTokenizer

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUTPUT = ROOT / "services" / "rag" / "data" / "models" / "reranker.tar.gz"
DEFAULT_MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"

if len(sys.argv) > 1:
    model_name = sys.argv[1]
else:
    model_name = DEFAULT_MODEL

with tempfile.TemporaryDirectory() as folder:
    build = Path(folder)
    AutoTokenizer.from_pretrained(model_name).save_pretrained(build)
    AutoModelForSequenceClassification.from_pretrained(model_name).save_pretrained(build)

    (build / "code").mkdir()
    shutil.copy(HERE / "inference.py", build / "code" / "inference.py")

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(OUTPUT, "w:gz") as archive:
        for item in sorted(build.iterdir()):
            archive.add(item, arcname=item.name)

