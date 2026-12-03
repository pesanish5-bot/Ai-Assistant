# Ultron beta: Hinglish quick start

Namaste bhai! Ultron ek personal AI assistant hai Windows ke liye — aap bolte
ho, wo sunta hai aur jawab deta hai. Sab aapke apne PC pe chalta hai (wake
word, speech, voice — sab local). Conversation Google Gemini pe jaati hai,
**aapke apne** API key se. Timer, reminder, approved apps — sab hota hai.
Screen, window, click/type, clipboard — sirf tab, jab aap white Windows box me
**Yes** karte ho.

Aap pehle tester ho jo owner ke PC ke alawa install kar raha hai. Install toot
bhi sakta hai — wahi sabse useful cheez hai jo aap dhoond sakte ho.

## Kya chahiye

- Windows 10 ya 11
- [Node.js 24](https://nodejs.org/en/download) aur
  [Python 3.12](https://www.python.org/downloads/windows/) (khud install karo)
- ~20 GB disk, mic aur speakers
- Apna Gemini API key — [Google AI Studio](https://aistudio.google.com/)
- NVIDIA GPU faster hai, zaroori nahi
- 30–60 minute pehli baar ke liye

## Install (chhota version)

Poore steps aur troubleshooting [SETUP.md](SETUP.md) me hain. PowerShell me,
clone kiye folder se (Admin nahi):

1. `npm run ultron:doctor` (kuch nahi badalta; fresh PC pe kuch FAIL normal hai)
2. Pehle preview, phir apply:
   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply
   ```
3. `.env.local` kholo aur [SETUP.md](SETUP.md) ke step 3 ke hisaab se paths aur
   key set karo. Python environment alag jagah hai to `ULTRON_VOICE_PYTHON` set karo.
4. Voice models download karne ke liye ek command chuno (several GB). Doosri
   command Hindi speech aur zyada English voices ke liye hai.
   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply -DownloadModels
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply -DownloadModels -MultiLangVoice
   ```
5. `npm run ultron:doctor` phir `npm run ultron:start`, aur http://localhost:3000 kholo.
6. "open Notepad" jaise app actions ke liye `config/computer-allowlist.example.json`
   data folder me copy kar sakte ho. Steps [TOOLS.md](TOOLS.md) me hain.

`.env.local` ya API key kabhi share mat karo — owner ke saath bhi nahi.

## Shuru karne se pehle ki dikkatein

- **Voice Python path.** launcher data folder ke bagal me `python-env\Scripts\python.exe`
  dhoondhta hai. Agar doosri jagah rakha hai, `.env.local` me
  `ULTRON_VOICE_PYTHON` us Python executable par set karo.
- **Default English voice (Michael).** Hindi speech aur 12 English voice
  choices ke liye optional Kokoro v1.0 bundle chahiye. Setup me
  `-Apply -DownloadModels` ke saath `-MultiLangVoice` lagao (lagbhag 350 MB).
  Bundle ke bina Hindi jawab text me aata hai.
- **Speed.** owner ke PC par aapke bolna band karne ke lagbhag 3.5 second baad
  jawab sunai deta hai (target 3 s). GPU ke bina aur samay lag sakta hai.
- **Hindi/Bengali voice commands.** speed badalne ke liye inhe apni script ya
  English letters me type karo: **“तेज़ बोलो” / “tez bolo”**, **“धीरे बोलो” /
  “dheere bolo”**, **“আস্তে বলো” / “aaste bolo”**. Bolne par speech-to-text ko
  sahi sunna hoga. Dikkat aaye to English commands ya Voice panel use karo.
- **Desktop island (Electron)** optional hai. Setup iska binary download nahi
  karta. Browser HUD hi main app hai.
- Kuch purane docs ([TESTING.md](TESTING.md) ke kuch hisse) code se peeche hain.
  Doc aur app alag hon to app par bharosa karo aur hamein batao.

## Kya try karo (~15 minute)

Voice On karo, ready hone ka wait karo, phir:

1. "Ultron, what time is it?" — phir bina wake word ke ek follow-up pucho.
2. **Stop** ya **Esc** se lamba jawab rok do.
3. "Set a timer for twenty seconds."
4. "Remind me every weekday at 8 am to stretch", phir "list reminders", phir "cancel reminder stretch".
5. "Speak faster", phir "normal speed".
6. "What's on my screen?" — preview dekho, phir white box me **Yes**. Ek baar **No** bhi try karo.
7. Allowlist set kiya hai to: "Open Notepad", kuch type karo, phir "Read the text in my Notepad window."
8. Quiet Mode on karo, "Ultron" bolo (chup rehna chahiye), phir Alt+Space.
9. HUD me **Test checklist** kholo, pass/fail mark karo.

Aur phrases **What can I say?** button aur [USER_GUIDE.md](USER_GUIDE.md) me hain.

## Report kaise karo

Har problem ke liye likho: kya pucha ya click kiya, kya expect kiya, screen pe
kya aaya, aur kya suna. Phir
[tester issue forms](https://github.com/pesanish5-bot/Ai-Assistant/issues/new/choose)
se GitHub Issue kholo ya chat pe bhejo.
`npm run ultron:beta-report` sirf numbers deta hai.
`npm run ultron:report` se diagnostic ZIP milega — **share se pehle khol ke
check karo.**

Kya accha laga, kya confusing tha, aur roz kya use karoge — bata do. Shukriya bhai!
