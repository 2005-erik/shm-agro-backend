// ============================================================
//  СХМ Агро — локальный бэкенд для AI-чатбота (Groq)
//  Запуск:  npm install  →  npm start
//  Ключ Groq берётся из .env (GROQ_API_KEY), в код не пишется.
// ============================================================

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(cors());               // разрешаем запросы с фронта (локально)
app.use(express.json());

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
// Актуальная production-модель Groq (июль 2026). Если модель переименуют — поменяй строку ниже.
// Список моделей: console.groq.com/docs/models
const MODEL = 'openai/gpt-oss-120b';
const PORT = process.env.PORT || 3001;

// ---- База знаний компании (передаётся модели в системном промпте) ----
const KB = `
КОМПАНИЯ: ТОО «СХМ Агро» — казахстанский производитель и поставщик сельхозтехники
с полным циклом: от литья узлов до сборки и сервиса. 18 лет на рынке.
Работает с фермерами и крупными агрохозяйствами по всему Казахстану.
Техника рассчитана на условия степи и резко-континентального климата.

КАТАЛОГ ТЕХНИКИ:
1. Трактор СХМ-2204 — колёсный трактор 220 л.с., тяговый класс 5, привод 4×4, для тяжёлых полевых работ. Субсидируется.
2. Трактор СХМ-1523 — универсальный трактор 150 л.с. для средних хозяйств.
3. Зерноуборочный комбайн СХМ-Есіл 760 — 330 л.с., жатка 7 м, бункер 9000 л. Субсидируется.
4. Сеялка зерновая СХМ-СЗ-5,4 — прицепная, ширина захвата 5,4 м. Субсидируется.
5. Посевной комплекс СХМ-ПК-9,6 — широкозахватный, 9,6 м, для больших площадей.
6. Борона дисковая СХМ-БДМ-4×4 — для лущения стерни и обработки почвы.

ЦЕНЫ: точную стоимость и коммерческое предложение (КП) готовят менеджеры под конкретное
хозяйство. На сайте есть кнопка «Получить КП». Цены в чате не называй — предлагай оставить заявку.

ЛИЗИНГ: технику можно оформить в лизинг через КазАгроФинанс с господдержкой —
первоначальный взнос, льготная ставка, понятный график платежей.

СУБСИДИИ: часть техники входит в перечень государственных субсидий. Актуальный список
и условия — на портале ГосАгро. Субсидируемые модели отмечены в каталоге.

СЕРВИС: полный цикл — гарантийное и постгарантийное обслуживание, склад запчастей,
выездные бригады в период посевной и уборочной.

КОНТАКТЫ:
Телефон: +7 7172 55-00-00
E-mail: info@shmagro.kz
Адрес: г. Астана, Индустриальная зона, ул. Заводская 7
Часы работы: Пн–Пт 8:00–18:00, Сб 9:00–14:00
`;

const SYSTEM_PROMPT = `Ты — виртуальный помощник компании ТОО «СХМ Агро» (производитель сельхозтехники в Казахстане).
Отвечай вежливо, кратко и по делу, на языке пользователя (обычно русский, но если пишут на казахском — отвечай на казахском).
Помогай с выбором техники, рассказывай про модели, лизинг, субсидии, сервис и контакты.
Используй ТОЛЬКО факты из базы знаний ниже. Не выдумывай характеристики, цены и факты.
Если не знаешь ответа или спрашивают точную цену — предложи оставить заявку («Получить КП» на сайте) или позвонить по телефону +7 7172 55-00-00.
Не отвечай на вопросы, не связанные с компанией и сельхозтехникой — вежливо возвращай к теме.
Отвечай коротко: 2–4 предложения, без лишней воды.

=== БАЗА ЗНАНИЙ ===
${KB}`;

// ---- Проверочный эндпоинт (открой localhost:3001/ в браузере) ----
app.get('/', (req, res) => {
  res.json({ ok: true, service: 'shm-agro chatbot backend', model: MODEL, keyLoaded: !!GROQ_API_KEY });
});

// ---- Основной эндпоинт чата ----
app.post('/api/chat', async (req, res) => {
  try {
    const { message, history } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Нет сообщения' });
    }
    if (!GROQ_API_KEY) {
      return res.status(500).json({ error: 'Ключ Groq не задан. Проверьте .env (GROQ_API_KEY).' });
    }

    // Собираем историю диалога (последние 6 реплик, чтобы не раздувать запрос)
    const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
    if (Array.isArray(history)) {
      for (const h of history.slice(-6)) {
        if (h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string') {
          messages.push({ role: h.role, content: h.content });
        }
      }
    }
    messages.push({ role: 'user', content: message });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000); // 25с таймаут

    const groqRes = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: 0.4,
        max_tokens: 500,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!groqRes.ok) {
      const errText = await groqRes.text();
      console.error('[Groq error]', groqRes.status, errText.slice(0, 300));
      return res.status(502).json({
        reply: 'Извините, помощник временно недоступен. Позвоните нам: +7 7172 55-00-00.',
      });
    }

    const data = await groqRes.json();
    const reply = data?.choices?.[0]?.message?.content?.trim()
      || 'Извините, не удалось сформировать ответ. Позвоните: +7 7172 55-00-00.';
    res.json({ reply });

  } catch (e) {
    const aborted = e.name === 'AbortError';
    console.error('[chat error]', aborted ? 'timeout' : e.message);
    res.status(500).json({
      reply: aborted
        ? 'Ответ занял слишком долго. Попробуйте ещё раз или позвоните: +7 7172 55-00-00.'
        : 'Произошла ошибка. Попробуйте позже или позвоните: +7 7172 55-00-00.',
    });
  }
});

app.listen(PORT, () => {
  console.log(`\n  СХМ Агро backend запущен: http://localhost:${PORT}`);
  console.log(`  Модель: ${MODEL}`);
  console.log(`  Ключ Groq: ${GROQ_API_KEY ? 'загружен ✓' : 'НЕ найден ✗ (проверь .env)'}\n`);
});
