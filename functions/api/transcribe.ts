interface Env {
  AI: { run: (model: string, opts: object) => Promise<{ text?: string }> };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { headers: CORS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const formData = await context.request.formData();
    const audioFile = formData.get("audio");

    if (!audioFile || !(audioFile instanceof File)) {
      return new Response(JSON.stringify({ error: "Nenhum áudio enviado" }), {
        status: 400, headers: CORS,
      });
    }

    const buffer = await audioFile.arrayBuffer();

    const result = await context.env.AI.run("@cf/openai/whisper", {
      audio: [...new Uint8Array(buffer)],
    });

    const text = result?.text?.trim() ?? "";

    return new Response(JSON.stringify({ text }), { headers: CORS });
  } catch (err) {
    console.error("[transcribe] erro:", err);
    return new Response(JSON.stringify({ error: "Erro na transcrição" }), {
      status: 500, headers: CORS,
    });
  }
};
