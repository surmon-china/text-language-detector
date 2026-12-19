import { describe, expect, it } from 'vitest';
import { detect } from '../src/node.js';

const MULTILINGUAL_CASES: readonly (readonly [text: string, expected: string])[] = [
  ['How does WebAssembly run inside Cloudflare Workers without network access?', 'en'],
  ['这篇文章介绍了如何在边缘节点上零网络延迟运行语言识别模型。', 'zh'],
  ['今日はとても良い天気ですね。散歩に行きましょう。', 'ja'],
  ['안녕하세요, 오늘 서울 날씨가 정말 좋네요.', 'ko'],
  ['สวัสดีครับ วันนี้อากาศดีมากเลยครับ', 'th'],
  ['សួស្តី តើអ្នកសុខសប្បាយជាទេថ្ងៃនេះ?', 'km'],
  ['ສະບາຍດີ ມື້ນີ້ອາກາດດີຫຼາຍ', 'lo'],
  ['ආයුබෝවන්, අද කාලගුණය ඉතා හොඳයි.', 'si'],
  ['Bonjour, comment fonctionne ce détecteur de langue en WebAssembly ?', 'fr'],
  ['Wie funktioniert die Spracherkennung direkt im Edge-Worker ohne externe API?', 'de'],
  ['¿Cómo funciona la detección de idiomas sin llamadas de red externas?', 'es'],
  ['Como funciona a detecção de idiomas localmente com WebAssembly?', 'pt'],
  ['Come funziona il rilevamento della lingua in questo progetto open source?', 'it'],
  ['Hoe werkt taalherkenning lokaal zonder externe netwerkverzoeken?', 'nl'],
  ['Как работает определение языка текста без внешних сетевых запросов?', 'ru'],
  ['Як працює визначення мови тексту локально без зовнішніх запитів?', 'uk'],
  ['كيف يعمل نظام التعرف على اللغة محلياً بدون طلبات شبكة؟', 'ar'],
  ['איך עובד זיהוי השפה המקומי בלי בקשות רשת חיצוניות?', 'he'],
  ['Πώς λειτουργεί η ανίχνευση γλώσσας τοπικά χωρίς εξωτερικό API;', 'el'],
  ['यह भाषा पहचान प्रणाली बिना नेटवर्क कॉल के कैसे काम करती है?', 'hi'],
  ['Hệ thống nhận diện ngôn ngữ này hoạt động như thế nào?', 'vi'],
  ['Bagaimana cara kerja deteksi bahasa ini secara lokal tanpa API eksternal?', 'id'],
  ['Bu dil algılama sistemi harici ağ isteği olmadan nasıl çalışır?', 'tr'],
  ['Jak działa lokalne wykrywanie języka tekstu bez zewnętrznych zapytań?', 'pl'],
  ['Hur fungerar språkdetektering lokalt utan externa nätverksanrop?', 'sv'],
  ['این سیستم تشخیص زبان بدون درخواست شبکه چگونه کار می‌کند؟', 'fa'],
  ['佢今日去咗邊度食飯呀？我搵咗佢好耐都搵唔到。', 'yue'],
];

describe('@surmon/text-language-detector/node integration (real fastText WASM)', () => {
  it('identifies 27 diverse languages accurately', async () => {
    for (const [text, expected] of MULTILINGUAL_CASES) {
      expect(await detect(text), `failed on: ${text}`).toBe(expected);
    }
  });

  it('abstains on URLs, numbers, and non-linguistic input', async () => {
    expect(await detect('https://github.com/surmon-china/text-language-detector')).toBeNull();
    expect(await detect('2026-12-19 10:30:00')).toBeNull();
    expect(await detect('???')).toBeNull();
  });

  it('supports scriptHint.ignoreTerms on domain-mixed inputs', async () => {
    expect(
      await detect('Kubernetes Ingress 是什么意思', {
        scriptHint: { ignoreTerms: ['Kubernetes', 'Ingress'] },
      }),
    ).toBe('zh');
    expect(
      await detect('Kubernetes Ingress สอนอะไร', {
        scriptHint: { ignoreTerms: ['Kubernetes', 'Ingress'] },
      }),
    ).toBe('th');
  });

  it('handles scriptHint: false end-to-end via fastText', async () => {
    expect(await detect('今日はとても良い天気ですね。', { scriptHint: false })).toBe('ja');
  });
});
