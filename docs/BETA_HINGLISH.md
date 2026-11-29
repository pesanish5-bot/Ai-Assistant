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

PowerShell me, clone kiye folder se (Admin nahi):

1. `npm run ultron:doctor` (kuch nahi badalta; fresh PC pe kuch FAIL normal hai)
2. Pehle preview, phir apply:
   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply
   ```
3. `.env.local` kholo, paths aur key set karo. **`ULTRON_VOICE_PYTHON` zaroor set karo.**
4. Voice models download karo:
   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply -DownloadModels
   ```
5. `npm run ultron:doctor` phir `npm run ultron:start`, aur http://localhost:3000 kholo.

`.env.local` ya API key kabhi share mat karo — owner ke saath bhi nahi.

## 3 badi problems (pehle se pata hai)

- **Voice Python path:** launcher ka ek fallback path sirf owner ke PC pe hai.
  `.env.local` me `ULTRON_VOICE_PYTHON` khud set karo.
- **English voice only:** setup English Kokoro model download karta hai (voice
  Michael). 12 voices aur Hindi ke liye bada Kokoro v1.0 model chahiye. Hindi
  jawab text me aata hai.
- **Speed:** spoken jawab ~3.5 second baad bolta hai; GPU ke bina aur slow ho
  sakta hai.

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

## Report kaise karo

Har problem ke liye likho: kya pucha ya click kiya, kya expect kiya, screen pe
kya aaya, aur kya suna. Phir GitHub Issue kholo ya chat pe bhejo.
`npm run ultron:report` se diagnostic ZIP milega — **share se pehle khol ke
check karo.**

Kya accha laga, kya confusing tha, aur roz kya use karoge — bata do. Shukriya bhai!
