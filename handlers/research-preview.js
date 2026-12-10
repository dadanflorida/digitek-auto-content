import { createClient } from '@supabase/supabase-js';

function decode(value = '') {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function tag(xml, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(new RegExp('<' + escaped + '\\b[^>]*>([\\s\\S]*?)<\\/' + escaped + '\\s*>', 'i'));
  return match ? decode(match[1]) : '';
}

function readTrendItems(xml) {
  return (xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [])
    .map(item => ({
      title: tag(item, 'title'),
      traffic: tag(item, 'ht:approx_traffic')
    }))
    .filter(item => item.title)
    .slice(0, 25);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method tidak diizinkan.' });
  }

  const auth = req.headers.authorization;
  if (!process.env.MANUAL_GENERATE_SECRET || auth !== `Bearer ${process.env.MANUAL_GENERATE_SECRET}`) {
    return res.status(401).json({ success: false, message: 'Akses ditolak.' });
  }

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.GEMINI_API_KEY) {
    return res.status(500).json({ success: false, message: 'Konfigurasi server belum lengkap.' });
  }

  try {
    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

    const [trendResponse, keywordResult, articleResult] = await Promise.all([
      fetch('https://trends.google.com/trending/rss?geo=ID', {
        headers: {
          'User-Agent': 'Mozilla/5.0 DigitekContentEngine/1.0',
          'Accept': 'application/rss+xml, application/xml, text/xml'
        },
        signal: AbortSignal.timeout(12000)
      }),
      supabase.from('keyword_pool').select('keyword').limit(200),
      supabase.from('articles').select('title').order('created_at', { ascending: false }).limit(100)
    ]);

    if (!trendResponse.ok) throw new Error(`Google Trends HTTP ${trendResponse.status}`);
    if (keywordResult.error) throw keywordResult.error;
    if (articleResult.error) throw articleResult.error;

    const rawTrends = readTrendItems(await trendResponse.text());
    if (!rawTrends.length) throw new Error('RSS Google Trends tidak berisi topik.');

    const history = {
      keywords: (keywordResult.data || []).map(row => row.keyword).filter(Boolean),
      article_titles: (articleResult.data || []).map(row => row.title).filter(Boolean)
    };

    const prompt = `
Anda adalah editor riset konten untuk media informasi digital Indonesia yang memiliki toko layanan PPOB.
Nilai tren secara editorial, jangan memaksakan promosi toko pada setiap topik.

Daftar tren Google Indonesia:
${JSON.stringify(rawTrends)}

Riwayat keyword yang pernah masuk katalog (anggap sebagai jejak topik, jangan ulangi):
${JSON.stringify(history.keywords)}

Judul artikel yang sudah pernah dibuat (hindari topik dan sudut bahasan yang sama):
${JSON.stringify(history.article_titles)}

Tugas:
- Nilai relevansi langsung atau tidak langsung untuk pembaca Indonesia.
- Topik tidak relevan harus ditolak.
- Untuk tren olahraga/hiburan/peristiwa umum, boleh diterima jika ada jembatan editorial yang alami, misalnya kebutuhan internet untuk menonton pertandingan lewat ponsel. Jangan mengada-adakan hubungan.
- Buat sudut artikel yang spesifik dan berbeda dari riwayat.
- Layanan PPOB hanya dicantumkan jika benar-benar alami: Pulsa, Paket Data, Token PLN, E-Wallet, Voucher Game, Pembayaran Tagihan. Jika tidak cocok, isi null.
- Tandai duplikat jika topik atau sudutnya terlalu dekat dengan riwayat.
- Jangan mengarang fakta, angka, tren, atau klaim.

Kembalikan JSON saja dengan bentuk:
{
 "candidates": [
  {
   "trend": "judul tren asli",
   "accepted": true,
   "relevance": "langsung atau tidak langsung atau tidak relevan",
   "score": 0,
   "reason": "alasan singkat",
   "article_angle": "sudut artikel baru",
   "suggested_keyword": "keyword artikel",
   "service_mapping": "nama layanan atau null",
   "duplicate": false
  }
 ]
}
Masukkan semua tren yang diberikan. Score 0-100.`;

    // Gemini dapat sesekali menolak permintaan saat beban tinggi.
    // Ulangi maksimal 2 kali hanya untuk gangguan sementara; tidak ada penulisan data.
    const aiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent';
    const aiPayload = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 5000
      }
    };

    let aiJson = null;
    let lastAiError = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      let aiResponse;
      try {
        aiResponse = await fetch(aiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': process.env.GEMINI_API_KEY
          },
          body: JSON.stringify(aiPayload),
          signal: AbortSignal.timeout(45000)
        });
      } catch (error) {
        lastAiError = error;
        if (attempt === 3) break;
        await new Promise(resolve => setTimeout(resolve, attempt * 1500));
        continue;
      }

      const aiRaw = await aiResponse.text();
      try {
        aiJson = JSON.parse(aiRaw);
      } catch {
        throw new Error('Respons Gemini bukan JSON yang valid.');
      }

      if (aiResponse.ok) {
        lastAiError = null;
        break;
      }

      const providerMessage = aiJson.error?.message || `Gemini HTTP ${aiResponse.status}`;
      const temporary = [429, 500, 502, 503, 504].includes(aiResponse.status) ||
        /high demand|temporar|overload|resource exhausted|try again later/i.test(providerMessage);

      lastAiError = new Error(providerMessage);
      if (!temporary || attempt === 3) break;

      console.warn(`Gemini sementara sibuk (percobaan ${attempt}/3); mencoba ulang.`);
      await new Promise(resolve => setTimeout(resolve, attempt * 2000));
    }

    // Fallback hanya untuk endpoint DRY_RUN ini: gunakan model Flash-Lite GA
    // jika model utama sedang padat. Tidak mengubah model generator artikel utama.
    let modelUsed = 'gemini-3.1-flash-lite';

    if (lastAiError) {
      console.warn('Model utama belum tersedia; mencoba fallback Gemini 3.5 Flash-Lite.');
      try {
        const fallbackResponse = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': process.env.GEMINI_API_KEY
            },
            body: JSON.stringify(aiPayload),
            signal: AbortSignal.timeout(45000)
          }
        );

        const fallbackRaw = await fallbackResponse.text();
        let fallbackJson;
        try {
          fallbackJson = JSON.parse(fallbackRaw);
        } catch {
          throw new Error('Respons model fallback bukan JSON yang valid.');
        }

        if (!fallbackResponse.ok) {
          throw new Error(fallbackJson.error?.message || `Gemini fallback HTTP ${fallbackResponse.status}`);
        }

        aiJson = fallbackJson;
        lastAiError = null;
        modelUsed = 'gemini-3.5-flash-lite';
      } catch (fallbackError) {
        throw new Error(
          `Model utama dan fallback belum tersedia. Utama: ${lastAiError.message}. Fallback: ${fallbackError.message}`
        );
      }
    }

    const text = aiJson?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('');
    if (!text) throw new Error('Gemini tidak mengembalikan hasil penilaian.');
    const parsed = JSON.parse(text);
    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];

    return res.status(200).json({
      success: true,
      mode: 'DRY_RUN',
      saved_to_database: false,
      article_created: false,
      published: false,
      country: 'Indonesia',
      model_used: modelUsed,
      trends_checked: rawTrends.length,
      history_checked: {
        keywords: history.keywords.length,
        article_titles: history.article_titles.length
      },
      accepted_count: candidates.filter(item => item.accepted === true && item.duplicate !== true).length,
      candidates
    });
  } catch (error) {
    console.error('RESEARCH PREVIEW ERROR:', error);
    return res.status(502).json({
      success: false,
      mode: 'DRY_RUN',
      saved_to_database: false,
      message: 'Gagal menjalankan riset percobaan.',
      detail: error.message
    });
  }
}
