# Bengali speech for Ultron on Windows

**Recommendation:** Ask the owner to approve an offline evaluation of
Sherpa's Mimic 3 Bengali pack (79,886,227 bytes, 76.2 MiB). Keep the current
Bengali-on-screen notice until pronunciation, latency and the pack's
redistribution notices have been checked. This is a documentation review:
no model, sample audio or binary was downloaded or run.

## Candidates for the pinned Sherpa runtime

Ultron already pins `sherpa-onnx==1.13.5` in
[the voice requirements](../voice/requirements-stage3.txt).
The [v1.13.5 Python VITS configuration](https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v1.13.5/sherpa-onnx/python/csrc/offline-tts-vits-model-config.cc)
and [VITS usage guide](https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/vits.html)
provide the integration path; having an ONNX file alone is not enough.
Archive byte counts below are from the [official Sherpa release metadata](https://api.github.com/repos/k2-fsa/sherpa-onnx/releases/tags/tts-models);
compressed archives and extracted footprints are not interchangeable.

| Candidate | Exact package/source and download size | Model rights and commercial use | Quality and expected Windows CPU cost |
| --- | --- | --- | --- |
| **Mimic 3 Bengali multi_low (VITS)** | [Sherpa archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-mimic3-bn-multi_low.tar.bz2): 79,886,227 bytes (76.2 MiB). [Pack contents](https://huggingface.co/csukuangfj/vits-mimic3-bn-multi_low/tree/main) show the ONNX, tokens and eSpeak data. | [Mycroft voice repo license](https://github.com/MycroftAI/mimic3-voices/blob/master/LICENSE) includes CC BY-SA 4.0. [Voice-specific sources](https://raw.githubusercontent.com/MycroftAI/mimic3-voices/master/voices/bn/multi_low/README.md) point to [Google CC BY-SA 4.0](https://raw.githubusercontent.com/MycroftAI/mimic3-voices/master/voices/bn/multi_low/google/LICENSE) and [CMU's permissive notice](https://raw.githubusercontent.com/MycroftAI/mimic3-voices/master/voices/bn/multi_low/cmu-indic/LICENSE). [BY-SA allows commercial use](https://creativecommons.org/licenses/by-sa/4.0/), with attribution and share-alike for shared adaptations. Verify the exact bundle's notices before distributing it and retain them; the separate Mimic 3 application is not required to run the Sherpa pack. | [16 speakers, 22,050 Hz and Bengali eSpeak frontend](https://raw.githubusercontent.com/MycroftAI/mimic3-voices/master/voices/bn/multi_low/config.json). Mycroft's [model family sample page](https://mycroftai.github.io/mimic3-voices/) calls it low quality and reports ~0.5 average real-time factor across its low-quality voices on 64-bit Raspberry Pi 4, not for this Bengali pack on Windows. Sub-real-time is a reasonable test hypothesis, not a Windows measurement. |
| **Coqui Bangla custom female (VITS)** | [Sherpa archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-coqui-bn-custom_female.tar.bz2): 108,053,596 bytes (103.1 MiB). This is not the much larger [original Coqui training archive](https://github.com/coqui-ai/TTS/releases/expanded_assets/v0.13.3_models). | [Coqui's model inventory](https://raw.githubusercontent.com/coqui-ai/TTS/dev/TTS/.models.json) specifically lists this checkpoint's license as [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0), which permits commercial use subject to its terms. The [model author's project](https://github.com/mobassir94/comprehensive-bangla-tts) names IITM training data. I did not verify the terms of the exact data used or the Sherpa pack's bundled notices: keep commercial redistribution pending that check. The license of the Coqui TTS software is not the model license. | Single speaker per Coqui; no shortcut for dialect/voice selection. The author prefers its VITS results to the project's GlowTTS versions; not an independent listening result. CPU execution is plausible given the released VITS pack, but no Windows RTF or first-audio result was verified; a larger pack alone does not establish slower inference. |
| **Piper Bengali Google medium (VITS)** | [Rhasspy voice files](https://huggingface.co/rhasspy/piper-voices/tree/main/bn/bn_BD/google/medium), [official manifest](https://huggingface.co/rhasspy/piper-voices/blob/main/voices.json): ONNX 76,782,515 bytes, companion JSON 6,556 bytes, card 2,551 bytes; together 76,791,622 bytes (~73.2 MiB), before any additional Sherpa phoneme assets. No matching Bengali Piper archive found in the official Sherpa release list checked. | Rhasspy marks its collection MIT. The [voice card](https://huggingface.co/rhasspy/piper-voices/blob/main/bn/bn_BD/google/medium/MODEL_CARD) separately lists [OpenSLR Bengali CC BY-SA 4.0](https://www.openslr.org/37/), CMU terms, and a Hi-Fi TTS base. Neither listed dataset license is noncommercial, but the collection tag does not settle downstream obligations; preserve credits and check the base/voice and converted package notices before distribution. | Medium quality label, 16 speakers, 22,050 Hz, both Bangladeshi and Indian Bengali per the card. The card requires Piper 1.5+; do not assume the raw Piper files work unchanged in Sherpa 1.13.5. Medium-quality local CPU inference is plausible after metadata/token/front-end validation; no verified speed or claim that it beats Mimic 3. |
| **Meta MMS Bengali (VITS)** | [Official Bengali model and files](https://huggingface.co/facebook/mms-tts-ben/tree/main): about 145 MB per weights format, plus small config/tokenizer files (not both 145 MB weights files). Sherpa lists MMS releases for other languages; no official Bengali `vits-mms-ben` archive was verified. The Meta checkpoint is not a ready-to-use Sherpa ONNX pack; a verified Bengali export/tokenizer would be needed. | Meta explicitly labels this checkpoint [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). No commercial use under that license; conversion/quantization does not remove the restriction. Do not choose it for a sponsored, commercial or ambiguous public demo without permission. | [Single speaker, 16 kHz](https://huggingface.co/facebook/mms-tts-ben/blob/main/config.json). No evidence it handles product names, dialects or code-switching better. Local CPU plausibility is not a pinned Sherpa speed result, and its eventual ONNX size/CPU performance are unknown. |

The license of [Sherpa itself](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.5/LICENSE)
does not replace the voices' licenses. Before a public hackathon demo or
bundling, keep an attribution and license record for the chosen artifact and
check the organizer's terms. A public event's terms do not waive upstream
license conditions.

## Minimal integration after approval

1. Keep Bengali synthesis opt-in and local. Add an optional, versioned
   directory for the Sherpa assets, validate the model, tokens and the
   applicable frontend files on demand, and use `OfflineTtsVitsModelConfig`
   in `OfflineTtsModelConfig` with the CPU provider. Use the packaged
   token/frontend settings, not the Kokoro Hindi rules. Start with one
   selected speaker ID, derived from the candidate pack's speaker map if it
   has one; do not reuse a Kokoro voice ID.
2. In [`local_conversation_audio.py`](../voice/local_conversation_audio.py),
   add a distinct Bengali engine under the existing load lock, like the
   Hindi engine. Extend `language_for` to detect Bengali **letters** per
   unit (not just a digit or punctuation point in the script block); route
   `bn` through `_engine_for` with a dedicated generation config retaining
   speed and silence controls. Keep English/Hindi routing intact.
   In [`speech_text.py`](../voice/speech_text.py) and
   [`conversation.py`](../voice/conversation.py), preserve Bengali text
   only if the engine is enabled and usable: both whole replies and streamed
   units currently replace it with the English notice *before* engine
   selection. Keep that one-notice fallback if the pack is missing or fails
   and include the post-approval speech path in tests.
3. Handle sample rates before enabling mixed-language playback.
   `_play_units_with_lookahead` opens one stream using the initial engine's
   sample rate, whereas a Bengali engine may have a different rate: resample
   each Bengali unit to the shared stream rate or reopen the output only at a
   deliberate rate boundary. Use the selected engine's rate in the plain
   `speak` path. Test Bengali-to-English/Hindi transitions, pacing, cancel,
   Voice Off, and no audio when the output device is unavailable.
4. Measure on the owner's Windows CPU: cold engine initialization, warm
   first-audio p50/p95, real-time factor (synthesis seconds / generated audio
   seconds), added memory and pronunciation checks with the owner. Use the
   same thread settings, device and Bengali test phrases for all candidates,
   including names, dates, numbers, both accents and mixed English. Seek
   warm RTF below 1 and compare first audio against existing Kokoro on that
   PC rather than predicting seconds from archive sizes. Don't assume int8
   would help: Ultron's [Kokoro measurements](VOICE_PIPELINE.md) found it slower
   on this CPU.

## Ranked next steps

1. **Mimic 3**: first offline evaluation, after owner approval for
   **79,886,227 bytes (76.2 MiB)** plus extracted disk space. Use one known
   archive and record its provenance, hash and notices before enabling.
2. **Coqui custom female**: second if the owner dislikes Mimic 3 pronunciation
   or wants a comparison, after separate approval for **108,053,596 bytes
   (103.1 MiB)** plus extracted space. Confirm the exact upstream notices.
3. **Piper Bengali**: medium-quality alternative if a compatible Sherpa
   1.13.5 frontend/package can be verified; approve **~73.2 MiB plus assets**
   only then. **Meta MMS** comes last for a private, noncommercial comparison
   only; do not download it for the hackathon path.
