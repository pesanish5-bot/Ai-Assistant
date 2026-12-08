# Troubleshooting

## Expansion drive missing

Symptom: launcher throws that data/models/Python are missing.  
Fix: check that `D:\bakshi\data`, `D:\bakshi\models` and `D:\bakshi\python-env` exist, or correct `BAKSHI_DATA_DIR` / `BAKSHI_VOICE_MODEL_DIR` / `BAKSHI_VOICE_PYTHON`.

## Voice host will not start

```powershell
npm run voice:doctor -- --devices
```

Common fixes: empty Whisper `base` cache (delete the zero-byte folder and re-download), CUDA wheels missing (doctor warns; set `BAKSHI_VOICE_STT_DEVICE=cpu` temporarily), wrong mic index.

## Bakshi does not hear "Bakshi"

- Quiet mode off; Voice switch on in the HUD
- Speak closer; laptop array is quiet (~0.008 RMS speech floor)
- Hotwords default includes `Bakshi`

## Talking over Bakshi does nothing / cuts itself off

```powershell
npm run voice:barge-in-check
```

Bluetooth Echo Dot delay is the usual culprit. Prefer headphones or laptop speakers, raise `BAKSHI_VOICE_BARGE_IN_MARGIN`, or set `BAKSHI_VOICE_BARGE_IN=off` (STOP / Esc still work).

## Brain errors

| Message class | Likely cause |
| --- | --- |
| authentication | Bad or missing API key |
| rate_limit | Provider quota |
| timeout | Network or overloaded model |
| unavailable | Provider outage; configure a fallback |

Check HUD **BRAIN / MODEL / LATENCY** or `GET /api/diagnostics`.

## Project tools fail

Ensure `D:\bakshi\data\config\computer-allowlist.json` exists and lists the project/commands. `build` may be omitted on purpose while the HUD server is running.

## Port 3000 busy

```powershell
.\scripts\stop-bakshi.ps1
.\scripts\start-bakshi.ps1
```
