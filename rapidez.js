// =====================================================================
//  K.I.T.T. - RESPUESTAS MÁS RÁPIDAS
//  * Le pide a Gemini que "piense" lo mínimo (para conversar no hace falta).
//  * Recuerda qué modelo respondió bien para no perder tiempo probando otros.
//  * Respuestas cortas (límite de largo).
//  * Muestra cuánto tardó cada parte: oído, respuesta y voz.
// =====================================================================

let kittFastCfg = true;                                     // si un modelo no acepta la config, se quita
let kittGoodModel = sessionStorage.getItem('kitt_good_model') || null;
const kittTimes = { oido: null, resp: null, voz: null, t0: 0 };

function modelosEnOrden() {
  return kittGoodModel ? [kittGoodModel, ...KITT_MODELS.filter(m => m !== kittGoodModel)] : KITT_MODELS;
}

let kittSearchOK = true;   // búsqueda en Google en el modo normal; si un modelo no la acepta, se quita
let kittLastError = '';
async function geminiFetch(model, body) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`;
  const enviar = async b => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { response: r, data: await r.json().catch(() => ({})) }; };
  const base = body.generationConfig || {};
  const conPensar = kittFastCfg ? { ...base, thinkingConfig: { thinkingLevel: 'minimal' } } : base;
  const { tools, ...sinTools } = body;
  // 1) con todo (búsqueda + pensar lo mínimo)
  let res = await enviar({ ...body, generationConfig: conPensar });
  // 2) si el pedido no es aceptado (400), sin la búsqueda en Google
  if (res.response.status === 400 && tools) {
    const r2 = await enviar({ ...sinTools, generationConfig: conPensar });
    if (r2.response.ok) { kittSearchOK = false; console.warn('Búsqueda en Google no disponible:', res.data.error?.message); }
    res = r2;
  }
  // 3) si aún falla con 400, sin la opción de pensar lo mínimo
  if (res.response.status === 400 && kittFastCfg) {
    const r3 = await enviar({ ...sinTools, generationConfig: base });
    if (r3.response.ok) { kittFastCfg = false; if (tools) kittSearchOK = false; }
    res = r3;
  }
  if (!res.response.ok) kittLastError = `${model}: ${res.response.status} ${res.data.error?.message || ''}`.slice(0, 200);
  return res;
}

// Reemplaza la consulta normal de KITT
askGemini = async function (systemPrompt) {
  const t = performance.now();
  let lastError = null;
  for (const model of modelosEnOrden()) {
    for (let intento = 1; intento <= 2; intento++) {
      const { response, data } = await geminiFetch(model, {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: chatHistory,
        generationConfig: { maxOutputTokens: 400 },
        ...(kittSearchOK ? { tools: [{ google_search: {} }] } : {})
      });
      if (response.ok && data.candidates) {
        if (kittGoodModel !== model) { kittGoodModel = model; sessionStorage.setItem('kitt_good_model', model); }
        kittTimes.resp = performance.now() - t;
        kittTimes.t0 = performance.now();
        kittTimes.voz = null;
        mostrarTiempos();
        return data;
      }
      console.warn(`Modelo ${model} (intento ${intento}) falló:`, data);
      lastError = new Error(data.error?.message || "Respuesta inválida");
      if (response.status !== 503 && response.status !== 429) break;
      document.getElementById('status').innerText = "RECALIBRANDO ENLACE...";
      await new Promise(r => setTimeout(r, 1200 * intento));
    }
  }
  const el = document.getElementById('kitt-tiempos') || (mostrarTiempos(), document.getElementById('kitt-tiempos'));
  if (el) el.innerText = '⚠ ' + (kittLastError || lastError?.message || 'sin respuesta');
  throw lastError;
};

// Reemplaza la transcripción del OÍDO FUERTE
if (typeof earTranscribe === 'function') {
  earTranscribe = async function (wavB64) {
    const t = performance.now();
    const instr = "Transcribe exactamente lo que dice la persona que habla en este audio (español de Ecuador; el asistente se llama KITT y el conductor David). " +
      "Ignora el ruido del motor, el viento, la música y las voces de la radio. Responde SOLO con el texto, sin comillas ni explicaciones. " +
      "Si no se entiende ninguna frase clara, responde exactamente: [NADA]";
    let lastErr = null;
    for (const model of modelosEnOrden()) {
      try {
        const { response, data } = await geminiFetch(model, {
          contents: [{ role: 'user', parts: [{ text: instr }, { inline_data: { mime_type: 'audio/wav', data: wavB64 } }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 200 }
        });
        if (!response.ok) throw new Error(data.error?.message || response.status);
        kittTimes.oido = performance.now() - t;
        const txt = (data.candidates?.[0]?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
        if (!txt || /\[NADA\]/i.test(txt) || txt.replace(/[^\p{L}]/gu, '').length < 2) return '';
        return txt.replace(/^["“]|["”]$/g, '');
      } catch (e) { lastErr = e; console.warn(`Oído con ${model} falló:`, e.message); }
    }
    throw lastErr;
  };
}

// Medir cuánto tarda en empezar a sonar la voz
function marcarVoz() {
  if (kittTimes.t0 && kittTimes.voz === null) {
    kittTimes.voz = performance.now() - kittTimes.t0;
    mostrarTiempos();
  }
}
const _playBufferRapidez = playBuffer;
playBuffer = function (buffer, rate) { marcarVoz(); return _playBufferRapidez(buffer, rate); };
const _speakBrowserRapidez = speakBrowser;
speakBrowser = function (text, onDone, intento) { marcarVoz(); return _speakBrowserRapidez(text, onDone, intento); };

function mostrarTiempos() {
  let el = document.getElementById('kitt-tiempos');
  if (!el) {
    el = document.createElement('div');
    el.id = 'kitt-tiempos';
    el.title = 'Cuánto tardó KITT: entender tu voz · pensar la respuesta · empezar a hablar';
    el.style.cssText = 'font-size:11px;color:#7a3a36;letter-spacing:1px;text-align:center;min-height:14px;';
    const tr = document.getElementById('transcript');
    tr.parentNode.insertBefore(el, tr.nextSibling);
  }
  const s = ms => (ms / 1000).toFixed(1) + ' s';
  const partes = [];
  if (kittTimes.oido != null) partes.push('oído ' + s(kittTimes.oido));
  if (kittTimes.resp != null) partes.push('respuesta ' + s(kittTimes.resp));
  if (kittTimes.voz != null) partes.push('voz ' + s(kittTimes.voz));
  el.innerText = partes.length ? '⏱ ' + partes.join(' · ') : '';
}
