# Local wake-word spotting for Ultron

Research only, 2026-11-28. No models were downloaded, no packages were installed,
and no detection, latency, or CPU figures were measured on the owner's PC.
**Recommendation:** keep the existing wake path as the default. If the owner
approves a 16.8 MB download, evaluate the English sherpa-onnx GigaSpeech KWS
model in shadow mode before letting it reject any Whisper candidate.

## Candidates

The voice environment already pins `sherpa-onnx==1.13.5`. Its
[Python keyword spotter](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.5/sherpa-onnx/python/sherpa_onnx/keyword_spotter.py)
accepts local transducer files, a token list, and a keyword list, with a CPU
provider and configurable thread count. This needs no cloud service and no GPU.
Sizes below are for the standard model archives as shown on the
[official release asset list](https://github.com/k2-fsa/sherpa-onnx/releases/expanded_assets/kws-models),
not working memory or installed disk usage. The
[upstream model guide](https://k2-fsa.github.io/sherpa/onnx/kws/pretrained_models/index.html)
lists model components, supported languages, and token formats.

| Official release asset | Approach and size | Fit for Ultron |
| --- | --- | --- |
| `sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01` | 16.8 MB download; English BPE, about 5.0 MiB total for the documented INT8 encoder, decoder and joiner (`ls -lh` source sizes, not measured memory). FP32 also included. | First candidate: simplest token setup for the English trigger, including trials in Bengali-accented or mixed-language speech. No accuracy evidence for the owner's pronunciation yet. |
| `sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20` | 31.4 MB download; English phone and Mandarin partial-pinyin units, with matching 8- and 16-chunk exports. One quantized encoder/joiner plus FP32 decoder totals about 5.2 MiB in ONNX files, excluding the setup lexicon. | Second candidate if English BPE misses the owner's pronunciation. Try a verified English phone entry and compare 8 vs. 16. It is not a Bengali acoustic model. |
| `sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01` | 31.1 MB download; Mandarin-only partial pinyin. | Not a candidate for the English name. Do not transliterate the trigger in order to force it into this model. |

**Licensing.** The runtime code is [Apache-2.0](https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE),
but upstream [separates code from model licensing](https://k2-fsa.github.io/sherpa/onnx/kws/apk.html).
A sherpa-onnx collaborator explicitly stated that the English GigaSpeech and
zh/en checkpoints named in [issue #3802](https://github.com/k2-fsa/sherpa-onnx/issues/3802)
use Apache 2.0; the collaborator points to the publishers' ModelScope cards
in that discussion. The author also confirmed updating the bilingual card.
The [Apache terms](https://www.apache.org/licenses/LICENSE-2.0) do not prohibit
commercial use of material actually covered by the license; distribution
has license and notice requirements. The [GigaSpeech dataset card](https://huggingface.co/datasets/speechcolab/gigaspeech/blob/main/README.md#licensing-information)
distinguishes non-commercial access to source recordings from conditional
commercial eligibility of trained models. That is not a blanket prohibition on
the weights or blanket permission for all assets in the archive. The bilingual
guide does not name its complete training provenance. The public material
reviewed does not establish the license of every ancillary item (including
`en.phone` or sample recordings) or confirm the WenetSpeech ONNX package's
model-specific license; [WenetSpeech's own data page](https://wenet-e2e.github.io/WenetSpeech/)
describes non-commercial dataset access. Before bundling, redistributing, or
presenting commercial use as cleared, review the exact chosen files, notices,
and relevant rights. Do not redistribute sample audio as part of Ultron.

## Can it spot “Ultron” without training?

Yes in principle: these are open-vocabulary spotters, not classifiers with a
fixed set of trigger words. The [English instructions](https://k2-fsa.github.io/sherpa/onnx/kws/pretrained_models/index.html#sherpa-onnx-kws-zipformer-gigaspeech-3-3m-2024-01-01-english)
use the model's `bpe.model` and `tokens.txt` to turn text into a keyword token
sequence. Use the official [tokenizer tool](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.5/scripts/text2token.py)
for `ULTRON` and `HEY ULTRON`, verify every emitted token against the model
vocabulary and reject unknown tokens. Start with just `ULTRON`; test whether
also listing `HEY ULTRON` helps instead of producing duplicate overlapping
triggers. Do not guess the BPE segmentation. For the bilingual model use its
documented `phone+ppinyin` path with `en.phone`; if `ULTRON` is absent, test a
reviewed local pronunciation using only supported phones rather than assuming
a spelling or adding training. Lexicon presence, correct tokenization, and
recognition of the owner's pronunciation have not been verified for either
model. Upstream documents a [trigger threshold, token score and trailing blanks](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.5/sherpa-onnx/python/sherpa_onnx/keyword_spotter.py);
tune these on a calibration set, then freeze them for held-out tests.

**CPU and latency.** Start with one CPU thread and INT8, and keep an FP32
comparison if needed. Upstream reports 160 ms for its bilingual 8-chunk export
and 320 ms for 16, with the usual accuracy trade-off; these are published
model chunk latencies, not Ultron activation delay or CPU time. Smaller files
do not prove a lower overall CPU cost: Whisper only runs on VAD candidates
today, whereas running KWS continuously adds steady compute. Measure idle and
active CPU, first-load and resident memory, decode real-time factor (compute
seconds per audio second), and missed capture frames with the actual Windows
input before deciding if INT8 or streaming is worth it.

## Integration and rollout (proposal only)

Today [the host](../voice/run_background.py) sends one mono 16 kHz mic stream
through [the composite detector](../voice/wake_word.py). Silero ends a
candidate, a bounded worker invokes Whisper with hotword bias, and the wake
parser checks the opening words. The worker can also hand the inline command
to [the listening session](../voice/conversation.py). The existing
[`OpenWakeWordSpotter`](../voice/openwakeword_spotter.py) is not wired into
that host and defaults to a different trigger; keep it separate from this
proposal.

1. **Baseline/default (`whisper`).** Keep the current behavior and do not
   access new model files. Record baseline counts and end-to-end latency.
2. **Opt-in `shadow`.** In the wake branch of `CompositeActivationDetector`,
   run the spotter on the same VAD-completed segment in an independently
   bounded worker. Log numeric agreement and timing; only Whisper emits
   the live wake event. Avoid native decode on the capture thread or opening
   a second mic. Model setup must use local files only, with no automatic
   download or failure that disables claps. The pinned
   [Python example](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.5/python-api-examples/keyword-spotter.py)
   demonstrates stream input, decoding ready chunks, flushing/padding a finite
   utterance, and resetting after detection; do not accidentally truncate the
   keyword at an utterance boundary by dropping that final processing.
3. **Opt-in `prefilter` only if shadow passes.** A high-recall KWS result
   can skip clearly negative VAD candidates; send positive or inconclusive
   candidates to the existing Whisper path with the *entire* segment and the
   same generation/timestamp. Missing, invalid, errored, or overdue KWS
   falls back to Whisper. Keep its opening-word check and the one-shot inline
   transcript handoff. This can reduce Whisper work and false wakes but need
   not reduce activation latency, because it still awaits VAD and Whisper.
4. **Consider direct streaming only later.** `KeywordSpotter` returns a
   keyword, not the command transcript. A direct trigger must preserve a
   bounded audio pre-roll and the post-keyword command tail across the mic
   handoff, or “Ultron, what time is it?” can lose words that work today. No
   default change until direct streaming beats the tested prefilter.

Use an explicit proposed setting, e.g. `ULTRON_VOICE_WAKE_KWS_MODE=whisper|shadow|prefilter`,
with rollback to `whisper`. Keep queue size bounded; invalidate old results
after suppression, an activation, a reset, or a listening generation/state
change. Preserve the existing TTS suppression, double-clap priority and
single-clap speech veto; the KWS result must not delay the clap path. Preserve
`listen_enabled` (Voice On, models ready, not Quiet) for passive wake/claps,
the separate manual Voice On gate for Alt+Space, and the existing
[locked-session routing](../voice/windows_activation.py) and tool approvals.
A keyword is not an identity or an authorization. Keep raw audio, keyword
text, and transcripts out of new logs; check both real mic and replay fixtures
locally only.

## Compare before changing the default

[`attempt=no_wake` logging](../voice/wake_word.py) already records `clip_ms`,
`peak_dbfs`, `gain_db`, `stt_ms`, `nearest_edits` and `words` (leave opt-in
transcript debugging off). These describe Whisper rejections, not metrics of
ground truth: a `no_wake` in everyday conversation is generally correct, and
a `wake` in a TV clip can be false. Use labeled trials and time in which
*passive listening is enabled*; count empty/errored/dropped attempts separately.

| Metric | How to compare on the same local input |
| --- | --- |
| Miss rate | Missed intentional triggers within a fixed window ÷ intentional trials. Include quiet/loud, near/far, the owner's normal and Bengali-accented/mixed-language speech, bare wake, `Hey Ultron`, and wake-plus-command without a pause. |
| False wakes per enabled hour | Unintended activations ÷ eligible negative hours. Include near-homophones, incidental name mentions within a sentence, unrelated speech, TV/media, fan noise, claps, and Ultron's own playback. Also report candidate-stage versus emitted false wakes in shadow mode. |
| Speed and resource use | Compare p50/p95 from the end of the spoken wake word (and from end of utterance for inline commands) to the actual emitted activation. Compare p50/p95 decode time, Whisper submissions/drops, process CPU and peak memory, and startup cost; `stt_ms` alone excludes VAD wait and action routing. |
| Regression gates | Verify inline command success, both clap modes, Alt+Space in and out of Quiet Mode, Voice Off, TTS suppression, locked-session refusal, missing/corrupt models, and queue overflow. Track duplicate events separately. |

Start with at least 100 labeled positives and 10 enabled negative hours across
quiet and noisy conditions; report numerators, denominators and uncertainty,
not “zero risk” after a short run. Evaluate on held-out trials; keep the filter
off unless missed wakes and inline-command success do not regress, false wakes
or Whisper load improve, and no alternative activation or safety gate breaks.
Do not claim better accuracy or savings before this comparison.
