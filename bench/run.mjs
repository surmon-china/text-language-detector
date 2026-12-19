import { performance } from 'node:perf_hooks';
import { detect } from '../dist/node.js';

const CORPUS = [
  // Major & European languages
  ['How does WebAssembly run inside Cloudflare Workers without network access?', 'en'],
  ['Where can I find the API documentation for this package?', 'en'],
  ['Bonjour, comment fonctionne ce détecteur de langue en WebAssembly ?', 'fr'],
  ['Wie funktioniert die Spracherkennung direkt im Edge-Worker ohne externe API?', 'de'],
  ['¿Cómo funciona la detección de idiomas sin llamadas de red externas?', 'es'],
  ['Como funciona a detecção de idiomas localmente com WebAssembly?', 'pt'],
  ['Come funziona il rilevamento della lingua in questo progetto open source?', 'it'],
  ['Hoe werkt taalherkenning lokaal zonder externe netwerkverzoeken?', 'nl'],
  ['Jak działa lokalne wykrywanie języka tekstu bez zewnętrznych zapytań?', 'pl'],
  ['Hur fungerar språkdetektering lokalt utan externa nätverksanrop?', 'sv'],
  ['Bu dil algılama sistemi harici ağ isteği olmadan nasıl çalışır?', 'tr'],
  ['Πώς λειτουργεί η ανίχνευση γλώσσας τοπικά χωρίς εξωτερικό API;', 'el'],
  // Slavic
  ['Как работает определение языка текста без внешних сетевых запросов?', 'ru'],
  ['Як працює визначення мови тексту локально без зовнішніх запитів?', 'uk'],
  // East Asian
  ['这篇文章介绍了如何在边缘节点上零网络延迟运行语言识别模型。', 'zh'],
  ['請幫我把這段文字翻譯成英文並保留原本的語氣。', 'zh'],
  ['佢今日去咗邊度食飯呀？我搵咗佢好耐都搵唔到。', 'yue'],
  ['今日はとても良い天気ですね。散歩に行きましょう。', 'ja'],
  ['クラウドフレアワーカーズで高速に言語判定を行います。', 'ja'],
  ['안녕하세요, 오늘 서울 날씨가 정말 좋네요.', 'ko'],
  ['웹어셈블리를 사용하여 네트워크 요청 없이 언어를 감지합니다.', 'ko'],
  // Southeast & South Asian
  ['สวัสดีครับ วันนี้อากาศดีมากเลยครับ', 'th'],
  ['ระบบตรวจจับภาษานี้ทำงานได้รวดเร็วมาก', 'th'],
  ['សួស្តី តើអ្នកសុខសប្បាយជាទេថ្ងៃនេះ?', 'km'],
  ['ສະບາຍດີ ມື້ນີ້ອາກາດດີຫຼາຍ', 'lo'],
  ['ආයුබෝවන්, අද කාලගුණය ඉතා හොඳයි.', 'si'],
  ['Hệ thống nhận diện ngôn ngữ này hoạt động như thế nào?', 'vi'],
  ['Bagaimana cara kerja deteksi bahasa ini secara lokal tanpa API eksternal?', 'id'],
  ['यह भाषा पहचान प्रणाली बिना नेटवर्क कॉल के कैसे काम करती है?', 'hi'],
  // Middle Eastern
  ['كيف يعمل نظام التعرف على اللغة محلياً بدون طلبات شبكة؟', 'ar'],
  ['איך עובד זיהוי השפה המקומי בלי בקשות רשת חיצוניות?', 'he'],
  ['این سیستم تشخیص زبان بدون درخواست شبکه چگونه کار می‌کند؟', 'fa'],
  // Short & quoted inputs
  ['Good morning, how are you?', 'en'],
  ['早上好，今天过得怎么样？', 'zh'],
  ['「Hello world」是什么意思？', 'zh'],
  ['What does "こんにちは" mean in English?', 'en'],
  // Abstention (non-linguistic / noise)
  ['https://github.com/surmon-china/text-language-detector', null],
  ['www.example.com/docs', null],
  ['1234567890', null],
  ['   ', null],
  ['???!!!', null],
];

// 1. Measure cold-start initialization on the first model-path call.
const coldStart = performance.now();
await detect('Cold start warmup sentence in English.');
const coldMs = performance.now() - coldStart;

// 2. Evaluate accuracy and abstention.
let correct = 0;
let abstentionTotal = 0;
let abstentionCorrect = 0;
const misses = [];

for (const [text, expected] of CORPUS) {
  const actual = await detect(text);
  if (expected === null) abstentionTotal += 1;
  if (actual === expected) {
    correct += 1;
    if (expected === null) abstentionCorrect += 1;
  } else {
    misses.push({ text, expected, actual });
  }
}

// 3. Measure warm latency across 2000 iterations (full corpus looped).
const ITERATIONS = 2000;
const timings = [];
for (let i = 0; i < ITERATIONS; i++) {
  const [text] = CORPUS[i % CORPUS.length];
  const t0 = performance.now();
  await detect(text);
  timings.push(performance.now() - t0);
}
timings.sort((a, b) => a - b);
const meanMs = timings.reduce((acc, v) => acc + v, 0) / timings.length;
const p50Ms = timings[Math.floor(timings.length * 0.5)];
const p95Ms = timings[Math.floor(timings.length * 0.95)];

console.log(
  JSON.stringify(
    {
      nodeVersion: process.version,
      corpusSize: CORPUS.length,
      accuracy: `${correct}/${CORPUS.length} (${((correct / CORPUS.length) * 100).toFixed(1)}%)`,
      abstention: `${abstentionCorrect}/${abstentionTotal}`,
      coldInitMs: Number(coldMs.toFixed(2)),
      warmIterations: ITERATIONS,
      warmMeanMs: Number(meanMs.toFixed(4)),
      warmP50Ms: Number(p50Ms.toFixed(4)),
      warmP95Ms: Number(p95Ms.toFixed(4)),
      misses,
    },
    null,
    2,
  ),
);

if (misses.length > 0) {
  process.exitCode = 1;
}
