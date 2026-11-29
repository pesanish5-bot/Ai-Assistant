# Ultron beta: Banglish quick start

Nomoshkar bhai! Ultron ekta personal AI assistant — Windows er jonno. Tumi
bolo, se shune ar uttor dey. Shob tomar nijer PC te chole (wake word, speech,
voice — shob local). Kotha Google Gemini te jaay, **tomar nijer** API key diye.
Timer, reminder, approved app — shob hobe. Screen, window, click/type,
clipboard — shudhu jokhon tumi white Windows box e **Yes** koro.

Tumi prothom tester. Install bhenge jeteo pare — eta-i shobcheye useful jinish
ja tumi khuje paabe.

## Ki lagbe

- Windows 10 ba 11
- [Node.js 24](https://nodejs.org/en/download) ar
  [Python 3.12](https://www.python.org/downloads/windows/) (nije install koro)
- ~20 GB disk, mic ar speaker
- Nijer Gemini API key — [Google AI Studio](https://aistudio.google.com/)
- NVIDIA GPU fast kore, kintu lagbe na
- 30–60 minute prothom bar

## Install (chhoto version)

PowerShell e, clone kora folder theke (Admin na):

1. `npm run ultron:doctor` (kichhu bodlay na; fresh PC te kichhu FAIL normal)
2. Age preview, tarpor apply:
   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply
   ```
3. `.env.local` kholo, path ar key set koro. **`ULTRON_VOICE_PYTHON` obosshoi set koro.**
4. Voice model download koro:
   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply -DownloadModels
   ```
5. `npm run ultron:doctor` tarpor `npm run ultron:start`, ar http://localhost:3000 kholo.

`.env.local` ba API key kauke dio na — owner ke-o na.

## 3 boro problem (age theke jana)

- **Voice Python path:** launcher er ek fallback path shudhu owner er PC te
  ache. `.env.local` e `ULTRON_VOICE_PYTHON` nije set koro.
- **English voice only:** setup English Kokoro model download kore (voice
  Michael). 12 voice ar Hindi er jonno boro Kokoro v1.0 model lagbe. Hindi
  uttor text e ashe.
- **Speed:** uttor ~3.5 second pore bole; GPU chara aro slow hote pare.

## Ki try koro (~15 minute)

Voice On koro, ready howa wait koro, tarpor:

1. "Ultron, what time is it?" — tarpor wake word chara ekta follow-up jiggesh koro.
2. **Stop** ba **Esc** diye lomba uttor thamao.
3. "Set a timer for twenty seconds."
4. "Remind me every weekday at 8 am to stretch", tarpor "list reminders", tarpor "cancel reminder stretch".
5. "Speak faster", tarpor "normal speed".
6. "What's on my screen?" — preview dekho, tarpor white box e **Yes**. Ekbar **No** o try koro.
7. Allowlist set korecho to: "Open Notepad", kichu type koro, tarpor "Read the text in my Notepad window."
8. Quiet Mode on koro, "Ultron" bolo (chup thaka uchit), tarpor Alt+Space.
9. HUD e **Test checklist** kholo, pass/fail mark koro.

## Report kivabe koro

Prottek problem er jonno likho: ki bolecho ba click korecho, ki expect
korechile, screen e ki elo, ar ki shunle. Tarpor GitHub Issue kholo ba chat e
pathao. `npm run ultron:report` diagnostic ZIP dey — **share korar age khule
check koro.**

Ki bhalo laglo, ki confusing laglo, ar roj ki use korbe — bolo. Dhonnobad bhai!
