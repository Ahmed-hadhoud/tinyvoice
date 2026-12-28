# TinyVoice 🎙️

تطبيق إملاء صوتي خفيف جداً وشغّال **أوفلاين 100%** على **Windows و macOS و Linux**، مبني على محرك **[TinyASR](https://github.com/dkaraush/tinyasr)** من تليجرام، مع دعم مباشر للهجة المصرية (**`ar-EG`**) والعربية الفصحى واللهجات العربية والإنجليزية ولغات أخرى.

An ultra-lightweight, **100% offline** desktop voice dictation app for **Windows, macOS, and Linux**, powered by Telegram's **[TinyASR](https://github.com/dkaraush/tinyasr)** (~31 MB models, ~46 MB RAM), with native Egyptian Arabic (`ar-EG`) support and a floating FluidVoice-style recording overlay.

---

## المميزات (Features)

* **اختصار سريع في أي مكان (Global Hotkey):**
  * **Windows:** اضغط `Ctrl + Win` لبدء التسجيل، و`Ctrl + Win` مرة تانية للإيقاف والكتابة التلقائية.
  * **macOS:** اضغط `Ctrl + Cmd` للبدء والإيقاف.
  * **Linux:** اضغط `Ctrl + Super` للبدء والإيقاف.
  * *(اضغط `Esc` أثناء التسجيل للإلغاء).*
* **شريط عائم أنيق (Floating Status Pill):** يظهر أسفل الشاشة أثناء التسجيل (`بيسجّل...` مع موجات الصوت + معاينة حية للكلام) وأثناء التحويل (`جاري التحويل...`) وعند الانتهاء (`Done • تم اللصق ✓`).
* **وضع الدمج الذكي (عربي مصري + English — Dual-Model Mode):** يشغّل موديل العربي المصري (`ar-EG`) وموديل الإنجليزي (`en`) معاً في نفس الوقت على نفس الصوت، ويدمج الكلمات الإنجليزي اللي قلتها وسط كلامك العربي تلقائياً بحروف إنجليزي سليمة (مثل `الـ meeting` و`الـ roadmap` و`feedback` و`KPIs`) مع الحفاظ على العامية المصرية!
* **أوفلاين 100% بعد أول تشغيل:** عند أول فتح للبرنامج يحمّل الموديل المصري (~31 ميجا) والموديل الإنجليزي (~33 ميجا) تلقائياً ويحفظهم على جهازك — بعدها لا يحتاج إنترنت نهائياً ولا يرسل صوتك لأي سيرفر.
* **تغيير اللغة واللهجة من الأيقونة جنب الساعة (System Tray):** مصري (`ar-EG`)، فصحى (`ar`)، خليجي (`ar-Gulf`)، شامي (`ar-Levantine`)، إنجليزي (`en`)، فرنسي، ألماني، إسباني، تركي.
* **خفيف جداً على الجهاز:** يعمل على البروسيسور مباشرة بدون الحاجة لكارت شاشة منفصل أو بايثون.

---

## التحميل والتثبيت (Download & Install)

ادخل على صفحة **[Releases](../../releases/latest)** وحمّل النسخة المناسبة لجهازك:

| النظام | الملف | طريقة التشغيل |
|---|---|---|
| **Windows** | `TinyVoice Setup *.exe` أو `TinyVoice *.exe` (Portable) | شغّل الملف مباشرة وهيفتح جنب الساعة. |
| **macOS** | `TinyVoice-*.dmg` | اسحب TinyVoice لمجلد Applications وامنحه صلاحية المايك وAccessibility. |
| **Linux** | `TinyVoice-*.AppImage` أو `*.deb` | فعّل صلاحية التشغيل (`chmod +x`) وشغّله. *(للصق التلقائي على X11 ثبّت `xdotool`، وعلى Wayland ثبّت `wtype`)*. |

> **ملاحظة لمستخدمي macOS:** لتفعيل الاختصار العالمي `Ctrl + Cmd` واللصق التلقائي، فعّل TinyVoice في `System Settings → Privacy & Security → Accessibility`.

---

## التشغيل من الكود للمطورين (Run from Source)

```bash
git clone https://github.com/Ahmed-hadhoud/tinyvoice.git
cd tinyvoice
npm install
npm start
```

لبناء ملفات التثبيت يدوياً:
```bash
npm run dist:win    # Windows (.exe)
npm run dist:mac    # macOS (.dmg)
npm run dist:linux  # Linux (.AppImage & .deb)
```

---

## الحقوق والترخيص (Credits & License)

* يعتمد التطبيق على محرك **[dkaraush/tinyasr](https://github.com/dkaraush/tinyasr)** وموديلات **[TelegramMessenger/TinyASR](https://huggingface.co/TelegramMessenger/TinyASR)**.
* مرخّص بموجب **[GPL-3.0-or-later](./LICENSE)**.
