interface Env {
  AI: { run: (model: string, opts: object) => Promise<{ response?: string }> };
  VITE_SUPABASE_URL: string;
  VITE_SUPABASE_ANON_KEY: string;
  STATUS_SECRET?: string;
}

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

const CATEGORIES = [
  "Versículos bíblicos", "Ensinamentos de Jesus", "Reflexões espirituais",
  "Mensagens de bom dia", "Acolhimento", "Encorajamento", "Gratidão",
  "Orações", "Parábolas", "Perguntas reflexivas", "Desafios de fé",
  "Pequenos devocionais", "Curiosidades bíblicas", "Incentivos à prática do bem",
  "Relacionamentos", "Amor", "Perdão", "Esperança", "Propósito", "Fé e confiança",
];

const TEMPLATES = [
  { bg: "#F7F0E5", text: "#5A4A3F", font: "serif", emoji: "🕊️" },
  { bg: "#E8DDD0", text: "#4A3F35", font: "display", emoji: "✨" },
  { bg: "#D4E6D9", text: "#2D4A37", font: "sans", emoji: "🌿" },
  { bg: "#F0E0D0", text: "#6B4A3A", font: "serif", emoji: "🙏" },
  { bg: "#E5D5C5", text: "#5A4535", font: "handwritten", emoji: "🤎" },
  { bg: "#F5EBE0", text: "#8B6E5A", font: "display", emoji: "🐑" },
  { bg: "#E8E0D5", text: "#5A4A3F", font: "sans", emoji: "☀️" },
  { bg: "#F0E5DA", text: "#6B5744", font: "serif", emoji: "📖" },
  { bg: "#DFD5C8", text: "#4A3F35", font: "display", emoji: "💫" },
  { bg: "#E5DBD0", text: "#5A4535", font: "handwritten", emoji: "🌸" },
  { bg: "#D8CFC5", text: "#4A3F35", font: "serif", emoji: "⭐" },
  { bg: "#F2E8DD", text: "#6B5744", font: "sans", emoji: "🤍" },
  { bg: "#E0D8CE", text: "#5A4A3F", font: "display", emoji: "🫶" },
  { bg: "#D6E8D2", text: "#3A5A3A", font: "sans", emoji: "🌱" },
  { bg: "#F5E6E0", text: "#7A4A4A", font: "serif", emoji: "❤️‍🔥" },
  { bg: "#E8E4D8", text: "#6B6050", font: "handwritten", emoji: "🌟" },
];

const CHRISTIAN_HOLIDAYS: Record<string, string> = {
  "12-25": "Natal — nascimento de Jesus Cristo",
  "01-01": "Ano Novo",
  "01-06": "Dia de Reis",
  "03-19": "Dia de São José",
  "11-01": "Dia de Todos os Santos",
  "11-02": "Finados",
  "08-15": "Assunção de Maria",
};

function getTodayBRT(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function getHoliday(): string | null {
  const today = getTodayBRT();
  const md = today.slice(5);
  return CHRISTIAN_HOLIDAYS[md] ?? null;
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { headers: CORS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const secret = context.env.STATUS_SECRET;
    if (secret) {
      const auth = context.request.headers.get("Authorization");
      if (auth !== `Bearer ${secret}`) {
        return new Response(JSON.stringify({ error: "Não autorizado" }), {
          status: 401, headers: CORS,
        });
      }
    }

    const url = context.env.VITE_SUPABASE_URL;
    const key = context.env.VITE_SUPABASE_ANON_KEY;
    const sbH = {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    };

    const todayBRT = getTodayBRT();
    const todayStart = `${todayBRT}T00:00:00-03:00`;
    const todayEnd = `${todayBRT}T23:59:59-03:00`;

    const checkRes = await fetch(
      `${url}/rest/v1/statuses?published_at=gte.${todayStart}&published_at=lte.${todayEnd}&limit=1`,
      { headers: sbH },
    );
    const existing = checkRes.ok ? await checkRes.json() as unknown[] : [];
    if (existing.length > 0) {
      return new Response(JSON.stringify({ message: "Status de hoje já existe", status: existing[0] }), {
        headers: CORS,
      });
    }

    const histRes = await fetch(
      `${url}/rest/v1/statuses?select=category,content&order=published_at.desc&limit=30`,
      { headers: sbH },
    );
    const history: { category: string; content: string }[] = histRes.ok ? await histRes.json() : [];
    const recentCats = new Set(history.slice(0, 7).map(h => h.category));
    const availableCats = CATEGORIES.filter(c => !recentCats.has(c));
    const category = availableCats.length > 0
      ? availableCats[Math.floor(Math.random() * availableCats.length)]
      : CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];

    const holiday = getHoliday();
    const recentContents = history.slice(0, 10).map(h => `- ${h.content.slice(0, 60)}`).join("\n");

    const pillarsRes = await fetch(
      `${url}/rest/v1/brain_pillars?select=id,published&published=not.is.null`,
      { headers: sbH },
    );
    const pillars: { id: string; published: string }[] = pillarsRes.ok ? await pillarsRes.json() : [];
    const pMap = Object.fromEntries(pillars.map(p => [p.id, p.published]));

    let systemPrompt = `Você é o JC, um assistente espiritual cristão do app Ovelha.
Gere UM status curto e inspirador para a categoria "${category}".
O status deve ter no máximo 180 caracteres (ideal: 100-150 caracteres).
Escreva em português brasileiro, tom carinhoso e acolhedor.
Seja autêntico, profundo e tocante para jovens Gen Z.
NÃO use hashtags. NÃO coloque aspas. NÃO comece com "Bom dia" a menos que a categoria peça.
Se citar um versículo, use a referência correta e separe em nova linha.
NÃO apresente interpretações como citações bíblicas literais.
Responda SOMENTE com o texto do status, nada mais.\n\n`;

    if (pMap.identidade) systemPrompt += `IDENTIDADE:\n${pMap.identidade}\n\n`;
    if (pMap.comunicacao) systemPrompt += `COMUNICAÇÃO:\n${pMap.comunicacao}\n\n`;

    if (holiday) {
      systemPrompt += `CONTEXTO: Hoje é ${holiday}. Considere isso no conteúdo.\n\n`;
    }

    if (recentContents) {
      systemPrompt += `STATUS RECENTES (evite repetir temas ou frases parecidas):\n${recentContents}\n`;
    }

    const messages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: `Gere um status para a categoria "${category}".` },
    ];

    let content = "";
    let attempts = 0;
    while (attempts < 3 && !content.trim()) {
      attempts++;
      try {
        const ai = await context.env.AI.run(MODEL, { messages, max_tokens: 200 });
        content = (ai?.response ?? "").trim();
        content = content.replace(/^["']|["']$/g, "").trim();
      } catch (err) {
        console.error(`[generate-status] tentativa ${attempts} falhou:`, err);
        if (attempts >= 3) throw err;
      }
    }

    if (!content) {
      return new Response(JSON.stringify({ error: "Falha ao gerar conteúdo após 3 tentativas" }), {
        status: 500, headers: CORS,
      });
    }

    const bibleRefMatch = content.match(/(?:—\s*)?(\d?\s*\w+\s+\d+[:\d\-,]*)/);
    const bibleRef = bibleRefMatch ? bibleRefMatch[1].trim() : null;

    const template = TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)];
    const publishedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const statusData = {
      content,
      bible_ref: bibleRef,
      category,
      bg_color: template.bg,
      text_color: template.text,
      font_style: template.font,
      emoji: template.emoji,
      published_at: publishedAt,
      expires_at: expiresAt,
      active: true,
    };

    const insertRes = await fetch(`${url}/rest/v1/statuses`, {
      method: "POST",
      headers: sbH,
      body: JSON.stringify(statusData),
    });

    if (!insertRes.ok) {
      const err = await insertRes.text();
      return new Response(JSON.stringify({ error: "Falha ao salvar status", detail: err }), {
        status: 500, headers: CORS,
      });
    }

    const saved = await insertRes.json();
    return new Response(JSON.stringify({ message: "Status gerado com sucesso", status: saved }), {
      headers: CORS,
    });

  } catch (err) {
    console.error("[generate-status] erro:", err);
    return new Response(JSON.stringify({ error: "Erro interno na geração de status" }), {
      status: 500, headers: CORS,
    });
  }
};
