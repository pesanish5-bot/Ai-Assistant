# Bakshi beta: Banglish quick start

Nomoshkar bhai! Bakshi ekta personal AI assistant — Windows er jonno. Tumi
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

Puro steps ar troubleshooting [SETUP.md](SETUP.md) e ache. PowerShell e,
clone kora folder theke (Admin na):

1. `npm run bakshi:doctor` (kichhu bodlay na; fresh PC te kichhu FAIL normal)
2. Age preview, tarpor apply:
   ```powershell
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply
   ```
3. `.env.local` kholo ar [SETUP.md](SETUP.md) er step 3 onujayi path ar key set
   koro. Python environment onno jaygay thakle `BAKSHI_VOICE_PYTHON` set koro.
4. Voice model download korte ekta command bechhe nao (koyek GB). Ditiyo
   command ta Hindi speech ar aro English voice er jonno.
   ```powershell
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply -DownloadModels
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply -DownloadModels -MultiLangVoice
   ```
5. `npm run bakshi:doctor` tarpor `npm run bakshi:start`, ar http://localhost:3000 kholo.
6. "open Notepad" er moto app action er jonno `config/computer-allowlist.example.json`
   data folder e copy korte paro. Steps [TOOLS.md](TOOLS.md) e ache.

`.env.local` ba API key kauke dio na — owner ke-o na.

## Shuru korar age ja jana dorkar

- **Voice Python path.** launcher data folder er pashe `python-env\Scripts\python.exe`
  khonje. Onno jaygay rakhle `.env.local` e `BAKSHI_VOICE_PYTHON` oi Python
  executable er path e set koro.
- **Default English voice (Michael).** Hindi speech ar 12 ta English voice
  choice er jonno optional Kokoro v1.0 bundle lage. Setup e `-Apply -DownloadModels`
  er shathe `-MultiLangVoice` dao (pray 350 MB). Bundle chara Hindi uttor
  text e ashe.
- **Speed.** owner er PC te kotha shesh korar pray 3.5 second pore uttor
  shona jay (target 3 s). GPU chara aro deri hote pare.
- **Hindi/Bengali voice commands.** speed bodlate nijer lipi ba English
  letters e type koro: **“तेज़ बोलो” / “tez bolo”**, **“धीरे बोलो” /
  “dheere bolo”**, **“আস্তে বলো” / “aaste bolo”**. Mukhe bolle speech-to-text
  thikmoto shunte hobe. Shomossha hole English commands ba Voice panel use koro.
- **Desktop island (Electron)** optional. Setup Electron er binary download kore na.
  Browser HUD-i main app.
- Kichhu purono docs ([TESTING.md](TESTING.md) er kichhu angsho) code er cheye
  pichhiye ache. Doc ar app alada hole app ke bishash koro ar amader janao.

## Ki try koro (~15 minute)

Voice On koro, ready howa wait koro, tarpor:

1. "Bakshi, what time is it?" — tarpor wake word chara ekta follow-up jiggesh koro.
2. **Stop** ba **Esc** diye lomba uttor thamao.
3. "Set a timer for twenty seconds."
4. "Remind me every weekday at 8 am to stretch", tarpor "list reminders", tarpor "cancel reminder stretch".
5. "Speak faster", tarpor "normal speed".
6. "What's on my screen?" — preview dekho, tarpor white box e **Yes**. Ekbar **No** o try koro.
7. Allowlist set korecho to: "Open Notepad", kichu type koro, tarpor "Read the text in my Notepad window."
8. Quiet Mode on koro, "Bakshi" bolo (chup thaka uchit), tarpor Alt+Space.
9. HUD e **Test checklist** kholo, pass/fail mark koro.

Aro phrase **What can I say?** button ar [USER_GUIDE.md](USER_GUIDE.md) e ache.

## Report kivabe koro

Prottek problem er jonno likho: ki bolecho ba click korecho, ki expect
korechile, screen e ki elo, ar ki shunle. Tarpor
[tester issue forms](https://github.com/pesanish5-bot/Ai-Assistant/issues/new/choose)
diye GitHub Issue kholo ba chat e pathao. `npm run bakshi:beta-report` shudhu
numbers dey. `npm run bakshi:report` diagnostic ZIP dey — **share korar age khule
check koro.**

Ki bhalo laglo, ki confusing laglo, ar roj ki use korbe — bolo. Dhonnobad bhai!
