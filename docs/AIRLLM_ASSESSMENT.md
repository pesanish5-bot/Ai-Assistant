# AirLLM: relevance to Ultron

Checked 2026-11-20. Documentation/source review only; no model was installed or benchmarked on the Dell.

## Verdict

The memory-saving technique is real. The video overgeneralizes compatibility and turns memory claims into a laptop-performance promise. **Do not replace Ultron's conversational provider with a giant disk-streamed model based on this video.**

## Verified distinctions

- AirLLM loads model modules from disk before execution and frees them afterward, with prefetching. This reduces resident GPU weights; it does not make the checkpoint disappear or improve the underlying model's intelligence. [Implementation](https://raw.githubusercontent.com/lyogavin/airllm/main/air_llm/airllm/airllm_base.py)
- The project advertises 70B at roughly 4 GB VRAM, but Llama 3.1 405B at roughly 8 GB and DeepSeek-V3 at roughly 12 GB. Its Kimi K3 figure is 3.72 GB measured on an RTX 6000 Ada, not a low-end laptop. These are project claims, not our independent measurements. [Official README](https://github.com/lyogavin/airllm#supported-models)
- The README identifies disk loading as a bottleneck and warns that splitting checkpoints needs substantial storage. Its macOS section currently limits support to Llama/Mistral-style architectures, not every advertised model. [Configuration and macOS documentation](https://github.com/lyogavin/airllm#configurations)
- AirLLM is Apache-2.0 licensed. Model licenses remain separate: Meta's 405B model uses the Llama 3.1 Community License and gated access. Free software does not mean zero electricity, storage, download or maintenance cost. [AirLLM license](https://github.com/lyogavin/airllm/blob/main/LICENSE), [Meta model/license](https://huggingface.co/meta-llama/Llama-3.1-405B-Instruct)

## Claims not established

- “Beat Claude” needs an exact model, Claude version, benchmark and evaluation conditions. AirLLM is an execution framework, not evidence of superior model quality.
- “One to three minutes per response” is not a portable benchmark. Prompt/output length, disk throughput, RAM, precision and GPU matter; it could take considerably longer. No Dell measurement was performed.
- Offline inference is possible after compatible dependencies and weights are available locally. “100% private” requires auditing the whole application, downloads/remote model code and telemetry; a local inference library alone cannot guarantee it.

## Ultron decision

Keep the current working voice path. A future offline fallback should first benchmark a smaller, appropriately licensed quantized model within the laptop's actual free RAM/VRAM, while STT and TTS are also loaded. AirLLM belongs in an isolated experiment for latency-tolerant work, not the live voice loop until measured.

No model downloads, provider changes, installs, uploads or purchases were performed for this assessment.
