"""QLoRA continued pretraining for Anguzu on cleaned Lugbara text.

Run on a CUDA Linux host with enough VRAM. The base model and SALT dataset are
gated; accept their terms on Hugging Face and export HF_TOKEN first.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass

import torch
from datasets import load_dataset
from peft import LoraConfig, prepare_model_for_kbit_training
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    BitsAndBytesConfig,
    DataCollatorForLanguageModeling,
    Trainer,
    TrainingArguments,
    set_seed,
)


@dataclass
class Config:
    model: str = "Sunbird/Sunflower-14B"
    train_file: str = "data/training/train-balanced.jsonl"
    eval_file: str = "data/processed/eval.jsonl"
    output_dir: str = "artifacts/anguzu-lugbara-lora"
    max_length: int = 1024
    epochs: float = 2.0
    learning_rate: float = 2e-5
    seed: int = 42


def parse_args() -> Config:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default=Config.model)
    parser.add_argument("--train-file", default=Config.train_file)
    parser.add_argument("--eval-file", default=Config.eval_file)
    parser.add_argument("--output-dir", default=Config.output_dir)
    parser.add_argument("--max-length", type=int, default=Config.max_length)
    parser.add_argument("--epochs", type=float, default=Config.epochs)
    parser.add_argument("--learning-rate", type=float, default=Config.learning_rate)
    parser.add_argument("--seed", type=int, default=Config.seed)
    return Config(**vars(parser.parse_args()))


def main() -> None:
    cfg = parse_args()
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is required for Sunflower-14B QLoRA training.")
    set_seed(cfg.seed)

    tokenizer = AutoTokenizer.from_pretrained(cfg.model, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    quantization = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16,
        bnb_4bit_use_double_quant=True,
    )
    model = AutoModelForCausalLM.from_pretrained(
        cfg.model,
        device_map="auto",
        torch_dtype=torch.bfloat16,
        quantization_config=quantization,
        trust_remote_code=True,
    )
    model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    model.add_adapter(
        LoraConfig(
            r=16,
            lora_alpha=32,
            lora_dropout=0.05,
            bias="none",
            task_type="CAUSAL_LM",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        )
    )

    dataset = load_dataset("json", data_files={"train": cfg.train_file, "validation": cfg.eval_file})

    def tokenize(batch: dict[str, list[str]]) -> dict[str, list[list[int]]]:
        return tokenizer(batch["text"], truncation=True, max_length=cfg.max_length, add_special_tokens=True)

    tokenized = dataset.map(tokenize, batched=True, remove_columns=dataset["train"].column_names)
    arguments = TrainingArguments(
        output_dir=cfg.output_dir,
        num_train_epochs=cfg.epochs,
        learning_rate=cfg.learning_rate,
        per_device_train_batch_size=1,
        per_device_eval_batch_size=1,
        gradient_accumulation_steps=32,
        warmup_ratio=0.05,
        weight_decay=0.01,
        lr_scheduler_type="cosine",
        bf16=True,
        gradient_checkpointing=True,
        logging_steps=10,
        eval_strategy="steps",
        eval_steps=200,
        save_steps=200,
        save_total_limit=2,
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        greater_is_better=False,
        report_to="none",
        seed=cfg.seed,
    )
    trainer = Trainer(
        model=model,
        args=arguments,
        train_dataset=tokenized["train"],
        eval_dataset=tokenized["validation"],
        data_collator=DataCollatorForLanguageModeling(tokenizer=tokenizer, mlm=False),
    )
    trainer.train()
    trainer.save_model(cfg.output_dir)
    tokenizer.save_pretrained(cfg.output_dir)
    metrics = trainer.evaluate()
    print({"eval_loss": metrics["eval_loss"], "perplexity": torch.exp(torch.tensor(metrics["eval_loss"])).item()})


if __name__ == "__main__":
    main()
