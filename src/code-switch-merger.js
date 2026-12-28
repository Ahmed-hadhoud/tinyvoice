// Dual-Model Code-Switching Merger for TinyVoice
// Fuses parallel Arabic (ar-EG) and English (en) TinyASR word streams
// using word-level timestamps + phonetic transliteration alignment + Arabic vocabulary shield.

// Letters that practically never occur in English loanwords transliterated into Arabic
const ARABIC_ONLY_LETTERS = /[عحغضظخ]/;

// Curated high-frequency Egyptian + Standard Arabic words (without Arabic-only letters)
// that must NEVER be accidentally replaced by English homophones (e.g. بص/boss, بس/bus, طيب/type, فات/fat)
const ARABIC_SHIELD = new Set([
  // Function words, pronouns, prepositions, particles
  'انا', 'انت', 'انتي', 'انتو', 'انتم', 'هو', 'هي', 'هما', 'هم', 'نحن',
  'ده', 'دي', 'دول', 'دا', 'هنا', 'هناك', 'فين', 'ايه', 'ليه', 'ازاي', 'امتى', 'مين', 'كم', 'كام',
  'في', 'من', 'الى', 'الي', 'عن', 'مع', 'بين', 'فوق', 'تحت', 'قبل', 'جوه', 'بره', 'جنب', 'ورا', 'قدام',
  'ان', 'انه', 'انها', 'انهم', 'انو', 'لو', 'او', 'بس', 'لكن', 'ولا', 'لا', 'ما', 'مش', 'مفيش', 'لسه', 'لسا',
  'اللي', 'الي', 'الذي', 'التي', 'الذين', 'كل', 'كله', 'كلها', 'كلهم', 'بعض', 'غير', 'سوى', 'نفس', 'نفسه', 'نفسها',
  'يا', 'اه', 'ايوه', 'ايوا', 'طب', 'طيب', 'بص', 'بصي', 'بصوا', 'كده', 'كدا', 'اوي', 'قوي', 'جدا', 'كتير', 'قليل',
  'كمان', 'تاني', 'تانية', 'برضه', 'برضو', 'بردو', 'برده', 'اصلا', 'فعلا', 'اكيد', 'تقريبا', 'مثلا', 'يعني', 'بسرعه',
  'دلوقتي', 'بكره', 'بكرة', 'امبارح', 'النهارده', 'النهاردة', 'الوقت', 'يوم', 'ايام', 'شهر', 'الشهر', 'سنه', 'سنة', 'السنة', 'الاسبوع', 'اسبوع',
  'السبت', 'الاحد', 'الاثنين', 'التلات', 'الثلاثاء', 'الاربع', 'الاربعاء', 'الجمعه', 'الجمعة',
  // Common verbs & adjectives
  'كان', 'كانت', 'كانوا', 'يكون', 'تكون', 'نكون', 'بقى', 'بقي', 'بقيت', 'صار', 'زاد', 'زادت', 'زاك', 'فات', 'فاتت',
  'قل', 'قلت', 'قال', 'قالت', 'قالوا', 'نقول', 'تقول', 'اقول', 'يقول',
  'شوف', 'شاف', 'شافت', 'نشوف', 'تشوف', 'اشوف', 'يشوف', 'بصيت',
  'عمل', 'عملت', 'نعمل', 'تعمل', 'اعمل', 'يعمل', 'جرب', 'نجرب', 'تجرب', 'اجرب', 'يجرب',
  'جيب', 'جاب', 'نجيب', 'تجيب', 'اجيب', 'يجيب', 'ودي', 'نودي', 'ادي', 'ندي', 'اديني',
  'روح', 'راح', 'رايح', 'نروح', 'تروح', 'اروح', 'يروح', 'جاي', 'جه', 'جت', 'نيجي', 'تيجي', 'اجي', 'يجي',
  'بدا', 'بدات', 'نبدا', 'تبدا', 'ابدا', 'يبدا', 'خلص', 'نخلص', 'تخلص', 'اخلص', 'يخلص',
  'ركز', 'نركز', 'تركز', 'اركز', 'يركز', 'نزل', 'ننزل', 'تنزل', 'انزل', 'ينزل', 'نزلته', 'نزلت',
  'رفع', 'نرفع', 'كتب', 'نكتب', 'تكتب', 'اكتب', 'يكتب', 'قرا', 'نقرا', 'سمع', 'نسمع', 'تسمع',
  'كلم', 'نتكلم', 'تتكلم', 'اتكلم', 'يتكلم', 'تكلم', 'فهم', 'نفهم', 'تفهم', 'افهم', 'يفهم',
  'قدر', 'نقدر', 'تقدر', 'اقدر', 'يقدر', 'لازم', 'ممكن', 'ينفع', 'تنفع', 'ينفعش',
  'شغل', 'شغال', 'شغالة', 'نشتغل', 'تشتغل', 'اشتغل', 'يشتغل', 'كمل', 'نكمل', 'تكمل', 'اكمل', 'يكمل',
  'زود', 'نزود', 'تزود', 'ازود', 'يزود', 'قلل', 'نقلل', 'تقلل', 'اقلل', 'يقلل',
  'ظبط', 'نظبط', 'تظبط', 'اظبط', 'يظبط', 'وقف', 'نوقف', 'توقف', 'اوقف', 'يوقف',
  'مسك', 'نمسك', 'فتح', 'نفتح', 'تفتح', 'افتح', 'يفتح', 'قفل', 'نقفل', 'تقفل', 'اقفل', 'يقفل',
  'مشي', 'ماشي', 'ماشية', 'نمشي', 'يمشي', 'استنى', 'نستنى', 'تستنى', 'استني',
  'مهم', 'مهمة', 'مهمين', 'سهل', 'سهلة', 'كبير', 'كبيرة', 'صغير', 'صغيرة', 'جديد', 'جديدة', 'قديم', 'قديمة',
  'سريع', 'سريعة', 'بطيء', 'كويس', 'كويسة', 'كويسين', 'حلو', 'حلوة', 'وحش', 'وحشة', 'تمام', 'جميل', 'جميلة',
  'اول', 'اولى', 'تاني', 'تالت', 'رابع', 'خامس', 'اخر', 'اخير', 'اخيرة', 'باقي', 'باقية',
  'شوية', 'شويه', 'حبة', 'حبه', 'مرتين', 'مرة', 'مره', 'واحد', 'واحدة', 'اتنين', 'تلاتة', 'اربعة', 'خمسة', 'ستة', 'سبعة', 'تمانية', 'تسعة', 'عشرة',
  // Common nouns
  'ناس', 'الناس', 'دنيا', 'الدنيا', 'كلام', 'الكلام', 'كلمة', 'كلمه', 'الكلمة', 'جملة', 'جمله', 'الجملة',
  'فكرة', 'فكره', 'الفكرة', 'مشكلة', 'مشكله', 'المشكلة', 'سؤال', 'السؤال', 'جواب', 'الجواب', 'رد', 'الرد',
  'فلوس', 'الفلوس', 'سعر', 'السعر', 'شركة', 'شركه', 'الشركة', 'شخص', 'الشخص', 'سيدي', 'يا سيدي',
  'بيت', 'البيت', 'باب', 'الباب', 'مكان', 'المكان', 'بلد', 'البلد', 'مصر', 'مصري', 'مصرية', 'عربي', 'عربية', 'انجليزي', 'انجليزية',
  'جهاز', 'الجهاز', 'برنامج', 'البرنامج', 'تطبيق', 'التطبيق', 'ملف', 'الملف', 'صوت', 'الصوت', 'نص', 'النص', 'خط', 'الخط',
  'طريقة', 'طريقه', 'الطريقة', 'نتيجة', 'نتيجه', 'النتيجة', 'ميزة', 'الميزة', 'فرق', 'الفرق', 'سبب', 'السبب',
  'منهم', 'منها', 'منه', 'فيهم', 'فيها', 'فيه', 'ليهم', 'ليها', 'ليه', 'لينا', 'لهم', 'لها', 'لك', 'لي', 'معاه', 'معاها', 'معاهم', 'معانا',
  'الجاي', 'الجاية', 'الماضي', 'الحالي', 'الحالية', 'اللازم', 'المطلوب', 'الاساسي', 'الاساسية'
]);

// Common short English acronyms/tokens allowed even if < 3 letters
const ALLOWED_SHORT_EN = new Set([
  'ai', 'ui', 'ux', 'qa', 'pr', 'hr', 'it', 'ok', 'id', 'ip', 'os', 'db', 'ci', 'cd',
  'q1', 'q2', 'q3', 'q4', 'b2b', 'b2c', 'kpi', 'kpis', 'okr', 'okrs', 'api', 'apis',
  'mvp', 'roi', 'mrr', 'arr', 'crm', 'seo', 'sdk', 'pdf', 'url', 'ceo', 'cto', 'cfo', 'coo',
  'asr', 'tts', 'llm', 'gpu', 'cpu', 'ram', 'mac', 'ios', 'app', 'dev', 'ops', 'sql', 'git'
]);

// English stopwords that should NEVER replace a single Arabic word by themselves
const EN_NOISE_SINGLE = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'or', 'and', 'but', 'is', 'it', 'be',
  'as', 'so', 'no', 'if', 'my', 'me', 'we', 'he', 'up', 'do', 'go', 'us', 'am', 'oh', 'ah', 'uh', 'um', 'hm', 'hmm',
  'i', 'you', 'are', 'was', 'has', 'had', 'not', 'can', 'her', 'his', 'our', 'all', 'one', 'two', 'out', 'now', 'she'
]);

function normalizeArabic(s) {
  return s
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // strip tashkeel & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
}

function stripPunct(s) {
  const lead = (s.match(/^[^\p{L}\p{N}]+/u) || [''])[0];
  const trail = (s.match(/[^\p{L}\p{N}]+$/u) || [''])[0];
  const core = s.slice(lead.length, s.length - trail.length);
  return { lead, core, trail };
}

function extractArabicPrefix(word) {
  const norm = normalizeArabic(word);
  // Longest compound proclitics first
  const prefixes = [
    { match: 'وال', display: 'والـ ' },
    { match: 'بال', display: 'بالـ ' },
    { match: 'فال', display: 'فالـ ' },
    { match: 'كال', display: 'كالـ ' },
    { match: 'لل', display: 'للـ ' },
    { match: 'ال', display: 'الـ ' },
    { match: 'و', display: 'و ' }
  ];
  for (const p of prefixes) {
    if (norm.startsWith(p.match) && norm.length - p.match.length >= 3) {
      return { prefix: p.display, stem: word.slice(p.match.length), normStem: norm.slice(p.match.length) };
    }
  }
  return { prefix: '', stem: word, normStem: norm };
}

function isArabicProtected(rawWord) {
  const { core } = stripPunct(rawWord);
  if (!core) return true;
  // Already Latin/English/numbers -> leave as-is
  if (/^[A-Za-z0-9._\-/+]+$/.test(core)) return true;
  // Arabic-only phonetic letters
  if (ARABIC_ONLY_LETTERS.test(core)) return true;
  const norm = normalizeArabic(core);
  if (ARABIC_SHIELD.has(norm)) return true;
  // Check stem after stripping ال / وال / بال / لل / و
  const { normStem } = extractArabicPrefix(core);
  if (ARABIC_SHIELD.has(normStem)) return true;
  // Also check feminine 'ة' vs 'ه' variant
  if (normStem.endsWith('ه') && ARABIC_SHIELD.has(normStem.slice(0, -1) + 'ة')) return true;
  return false;
}

// Map Arabic letters to coarse consonant skeleton (strips medial و/ي vowel letters to match English vowel stripping)
function arabicToPhonetic(text) {
  let s = normalizeArabic(text).toLowerCase();
  // Spoken standalone English digits in Arabic (word boundaries via spaces/edges)
  s = (' ' + s + ' ')
    .replace(/ (ون|وان) /g, ' 1 ')
    .replace(/ (تو) /g, ' 2 ')
    .replace(/ (ثري|سري) /g, ' 3 ')
    .replace(/ (فور) /g, ' 4 ')
    .replace(/ (فايف) /g, ' 5 ')
    .trim();

  // Multi-char Arabic transliterations of English sounds
  s = s
    .replace(/تش/g, 'X')
    .replace(/نج/g, 'N')
    .replace(/كيو/g, 'K')
    .replace(/كي/g, 'K')
    .replace(/بي/g, 'P')
    .replace(/ايز/g, 'S');

  const map = {
    'ا': '', 'ء': '', 'ئ': '', 'ؤ': '', 'ه': '', 'ة': '',
    'و': '', 'ي': '',
    'ب': 'P', 'پ': 'P',
    'ت': 'T', 'ط': 'T', 'د': 'T', 'ض': 'T',
    'ث': 'S', 'س': 'S', 'ص': 'S', 'ز': 'S', 'ذ': 'S', 'ظ': 'S',
    'ج': 'J', 'چ': 'X', 'ش': 'X',
    'ف': 'F', 'ڤ': 'F',
    'ك': 'K', 'ق': 'K', 'گ': 'K', 'غ': 'K', 'خ': 'K',
    'ل': 'L', 'م': 'M', 'ن': 'N', 'ر': 'R'
  };

  let out = '';
  const words = s.split(/\s+/);
  for (const w of words) {
    for (let idx = 0; idx < w.length; idx++) {
      const ch = w[idx];
      if (/[0-9A-Z]/.test(ch)) out += ch;
      else if (idx === 0 && ch === 'و') out += 'W';
      else if (idx === 0 && ch === 'ي') out += 'Y';
      else if (ch in map) out += map[ch];
    }
  }
  return out.replace(/(.)\1+/g, '$1');
}

// Map English text to the SAME coarse consonant skeleton
function englishToPhonetic(text) {
  let s = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
  // Spoken digits
  s = s
    .replace(/\bone\b/g, '1')
    .replace(/\btwo\b/g, '2')
    .replace(/\bthree\b/g, '3')
    .replace(/\bfour\b/g, '4')
    .replace(/\bfive\b/g, '5');

  // Common English digraphs -> unified phonetic symbols
  s = s
    .replace(/tion|sion|cian/g, 'XN')
    .replace(/ch|sh|tch/g, 'X')
    .replace(/ph/g, 'F')
    .replace(/ck|qu/g, 'K')
    .replace(/ng/g, 'N')
    .replace(/th/g, 'T')
    .replace(/gh/g, '')
    .replace(/kn/g, 'N')
    .replace(/wr/g, 'R');

  const map = {
    'a': '', 'e': '', 'i': '', 'o': '', 'u': '', 'h': '',
    'w': '', 'y': '',
    'b': 'P', 'p': 'P',
    'c': 'K', 'k': 'K', 'q': 'K', 'g': 'K',
    'd': 'T', 't': 'T',
    'f': 'F', 'v': 'F',
    'j': 'J',
    'l': 'L', 'm': 'M', 'n': 'N', 'r': 'R',
    's': 'S', 'z': 'S', 'x': 'KS'
  };

  let out = '';
  const words = s.split(/\s+/);
  for (const w of words) {
    for (let idx = 0; idx < w.length; idx++) {
      const ch = w[idx];
      if (/[0-9A-Z]/.test(ch)) out += ch;
      else if (idx === 0 && ch === 'w') out += 'W';
      else if (idx === 0 && ch === 'y') out += 'Y';
      else if (ch in map) out += map[ch];
    }
  }
  return out.replace(/(.)\1+/g, '$1');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      // Soft cost for J<->K or J<->X (Egyptian ج can sound like g/K or j/X)
      const c1 = a[i - 1];
      const c2 = b[j - 1];
      let cost = c1 === c2 ? 0 : 1;
      if (cost === 1) {
        const pair = c1 + c2;
        if (['JK', 'KJ', 'JX', 'XJ', 'TS', 'ST', 'LT', 'TL', 'WN', 'NW'].includes(pair)) {
          cost = 0.35;
        }
      }
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function phoneticSimilarity(arText, enText) {
  const pa = arabicToPhonetic(arText);
  const pe = englishToPhonetic(enText);
  if (!pa || !pe) return 0;
  // Require at least 2 phonetic consonants unless exact digit/acronym match
  if (Math.min(pa.length, pe.length) < 2) return 0;
  const dist = levenshtein(pa, pe);
  const maxLen = Math.max(pa.length, pe.length);
  return Math.max(0, 1 - dist / maxLen);
}

function isValidEnglishCandidate(enWords) {
  if (!enWords.length) return false;
  const joined = enWords.map((w) => stripPunct(w.text).core).filter(Boolean).join(' ').trim();
  if (!joined) return false;
  if (!/[A-Za-z]/.test(joined)) return false;
  const lower = joined.toLowerCase();
  if (enWords.length === 1) {
    if (EN_NOISE_SINGLE.has(lower)) return false;
    if (lower.length < 3 && !ALLOWED_SHORT_EN.has(lower)) return false;
  } else {
    // Reject if every word in multi-word phrase is a 1-2 letter noise word
    const meaningful = enWords.some((w) => {
      const c = stripPunct(w.text).core.toLowerCase();
      return c.length >= 3 || ALLOWED_SHORT_EN.has(c);
    });
    if (!meaningful) return false;
  }
  return true;
}

function overlapRatio(aStart, aEnd, bStart, bEnd) {
  const inter = Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
  const durA = Math.max(0.05, aEnd - aStart);
  const durB = Math.max(0.05, bEnd - bStart);
  return inter / Math.min(durA, durB);
}

function getOverlappingEnglish(enWords, start, end) {
  const pad = 0.08;
  return enWords.filter((w) => {
    if (!w || !w.text || w.text === '\n' || w.text === '\n\n') return false;
    const wStart = typeof w.start === 'number' ? w.start : 0;
    const wEnd = typeof w.end === 'number' ? w.end : wStart + 0.25;
    return overlapRatio(start - pad, end + pad, wStart, wEnd) >= 0.45;
  });
}

function formatEnglishPhrase(enWords) {
  return enWords
    .map((w) => stripPunct(w.text).core)
    .filter(Boolean)
    .join(' ');
}

function mergeArabicAndEnglish(arWords, enWords) {
  if (!arWords || !arWords.length) return [];
  if (!enWords || !enWords.length) return arWords;

  const out = [];
  let i = 0;

  while (i < arWords.length) {
    const w0 = arWords[i];
    if (!w0 || !w0.text || w0.text === '\n' || w0.text === '\n\n') {
      out.push(w0);
      i++;
      continue;
    }

    // Try 2-word Arabic span first (catches "الامبوردنج فلو" -> "onboarding flow", "كيو 3" -> "Q3", "الكيبي ايز" -> "KPIs", "التشيرن ريت" -> "churn rate")
    let matched = false;
    if (i + 1 < arWords.length) {
      const w1 = arWords[i + 1];
      if (w1 && w1.text && w1.text !== '\n' && w1.text !== '\n\n') {
        const gap = (w1.start || 0) - (w0.end || 0);
        const w1Core = stripPunct(w1.text).core;
        const w1IsDigit = /^[0-9]+$/.test(w1Core);
        if (gap <= 0.35 && !isArabicProtected(w0.text) && (!isArabicProtected(w1.text) || w1IsDigit)) {
          const p0 = stripPunct(w0.text);
          const p1 = stripPunct(w1.text);
          const pref = extractArabicPrefix(p0.core);
          const arSpanText = `${pref.stem} ${p1.core}`;
          const enOverlap = getOverlappingEnglish(enWords, w0.start || 0, w1.end || (w0.start || 0) + 0.5);

          if (isValidEnglishCandidate(enOverlap)) {
            const enPhrase = formatEnglishPhrase(enOverlap);
            const sim = phoneticSimilarity(arSpanText, enPhrase);
            if (sim >= 0.70) {
              out.push({
                ...w0,
                end: w1.end,
                text: `${p0.lead}${pref.prefix}${enPhrase}${p1.trail}`
              });
              i += 2;
              matched = true;
            }
          }
        }
      }
    }

    if (matched) continue;

    // Try single Arabic word (catches "الميتينج" -> "الـ meeting", "الانفستورز" -> "الـ investors", "فيدباك" -> "feedback", "البيتشليك" -> "الـ pitch deck")
    if (!isArabicProtected(w0.text)) {
      const p0 = stripPunct(w0.text);
      const pref = extractArabicPrefix(p0.core);
      const enOverlap = getOverlappingEnglish(enWords, w0.start || 0, w0.end || (w0.start || 0) + 0.3);

      if (isValidEnglishCandidate(enOverlap)) {
        const enPhrase = formatEnglishPhrase(enOverlap);
        const sim = phoneticSimilarity(pref.stem, enPhrase);
        // High threshold prevents false positives while catching exact consonant matches (e.g. team/meeting/roadmap/feedback)
        const minSim = enPhrase.replace(/\s+/g, '').length >= 6 ? 0.72 : 0.78;
        if (sim >= minSim) {
          out.push({
            ...w0,
            text: `${p0.lead}${pref.prefix}${enPhrase}${p0.trail}`
          });
          i += 1;
          continue;
        }
      }
    }

    out.push(w0);
    i += 1;
  }

  return out;
}

function wordsToText(ws) {
  let out = '';
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (!w || !w.text) continue;
    if (w.text === '\n' || w.text === '\n\n') {
      out += w.text;
    } else {
      out += (out.length > 0 && !out.endsWith('\n') && !w.join ? ' ' : '') + w.text;
    }
  }
  return out.trim();
}

module.exports = {
  mergeArabicAndEnglish,
  wordsToText,
  phoneticSimilarity,
  isArabicProtected,
  arabicToPhonetic,
  englishToPhonetic
};
