"""Import the licensed Lugbara text split from Sunbird SALT.

The dataset is gated and CC BY-SA 4.0. Accept its access conditions at
https://huggingface.co/datasets/Sunbird/salt and set HF_TOKEN before running.
Imported records remain separately attributed and are never mixed silently
with user-owned source data.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

from datasets import load_dataset


def find_lugbara(value: object) -> str | None:
    if isinstance(value, dict):
        for key in ("lgg", "lugbara", "Lugbara"):
            if isinstance(value.get(key), str):
                return value[key].strip()
        for child in value.values():
            found = find_lugbara(child)
            if found:
                return found
    return None


def main() -> None:
    token = os.environ.get("HF_TOKEN")
    if not token:
        raise RuntimeError("HF_TOKEN is required after accepting the SALT dataset terms.")
    dataset = load_dataset("Sunbird/salt", "text-all", token=token)
    target = Path("data/external/salt-lugbara.jsonl")
    target.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with target.open("w", encoding="utf-8") as output:
        for split, rows in dataset.items():
            for row in rows:
                text = find_lugbara(row)
                if text:
                    output.write(json.dumps({"text": text, "source": "Sunbird/SALT", "split": split}, ensure_ascii=False) + "\n")
                    count += 1
    print(f"Imported {count} attributed Lugbara records into {target}")


if __name__ == "__main__":
    main()
