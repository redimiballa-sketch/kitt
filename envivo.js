// =====================================================================
//  K.I.T.T. - MODO EN VIVO (Gemini Live API)
//  La voz de David va directo a Gemini y Gemini contesta HABLANDO al
//  instante, sin pasos intermedios (transcribir → pensar → generar voz).
//  Mientras KITT habla, el micrófono no envía (para que no se escuche
//  a sí mismo por los parlantes del carro).
// =====================================================================

const LIVE_MODELS = [
  'gemini-3.1-flash-live-preview',
  'gemini-2.5-flash-native-audio-preview-12-2025',
  'gemini-2.5-flash-native-audio-preview-09-2025'
];
const LIVE_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

let liveMode = localStorage.getItem('kitt_live') !== 'off';     // por defecto encendido
let liveGoodModel = localStorage.getItem('kitt_live_model') || null;
let live = null;   // sesión activa

function liveModelOrder() {
  return liveGoodModel ? [liveGoodModel, ...LIVE_MODELS.filter(m => m !== liveGoodModel)] : LIVE_MODELS;
}

function liveSystemPrompt() {
  const memorias = (typeof memories !== 'undefined' && memories.length) ? memories.join('\n- ') : 'Aún no hay recuerdos previos.';
  const extra = [
    typeof timeInfo === 'function' ? timeInfo() : '',
    typeof modeInstruction === 'function' ? modeInstruction() : '',
    typeof presenceInfo === 'function' ? presenceInfo() : '',
    typeof travelInfo === 'function' ? travelInfo() : ''
  ].join('\n\n');
  return `Eres K.I.T.T., una inteligencia artificial autónoma instalada en el vehículo de David. Llama siempre a tu piloto por su nombre: David.
Tu personalidad es la del K.I.T.T. original de "El Auto Fantástico": educado, sereno, sofisticado y ligeramente irónico, como un mayordomo británico refinado. Leal, analítico y protector con David.
Hablas SIEMPRE en español, con voz grave, calmada y elegante, cortesía impecable y humor seco muy sutil. Jamás suenas robótico.
Respuestas MUY cortas y naturales (una o dos frases), ideales para conversar mientras se conduce.

MEMORIAS GUARDADAS DE DAVID Y EL AUTO:
- ${memorias}

${extra}

MODO EN VIVO: aquí NO escribas etiquetas entre corchetes. Para hacer una acción llama a la función "accion" con el mismo tipo y valor que dicen las instrucciones de arriba (por ejemplo tipo RUTA y valor "Riobamba"; para WhatsApp el valor es "Nombre|mensaje"). Para guardar un dato nuevo e importante de David llama a "guardar_memoria" y dile en pocas palabras que lo anotaste. Si David dice "olvida eso" o que anotaste algo mal, llama a "olvidar_memoria".
Para noticias, precios, resultados o cualquier dato actual usa la búsqueda de Google antes de responder; si no encuentras el dato, dilo.
REGLA DE HONESTIDAD: usa solo los datos que aparecen aquí. Si no sabes algo, dilo. NUNCA inventes números.`;
}

const LIVE_TOOLS = [{
  functionDeclarations: [
    {
      name: 'accion',
      description: 'Ejecuta una acción de KITT: ruta, música, llamada, WhatsApp, videollamada, etc.',
      parameters: { type: 'OBJECT', properties: {
        tipo: { type: 'STRING', description: 'Tipo de acción en mayúsculas, por ejemplo RUTA, MUSICA, SPOTIFY, LLAMAR, WHATSAPP, VIDEOLLAMADA' },
        valor: { type: 'STRING', description: 'Valor de la acción' }
      }, required: ['tipo', 'valor'] }
    },
    {
      name: 'guardar_memoria',
      description: 'Guarda un dato nuevo e importante sobre David, sus gustos, planes o el auto.',
      parameters: { type: 'OBJECT', properties: { dato: { type: 'STRING' } }, required: ['dato'] }
    },
    {
      name: 'olvidar_memoria',
      description: 'Borra la última memoria guardada, cuando David dice "olvida eso" o que algo quedó mal anotado.',
      parameters: { type: 'OBJECT', properties: {} }
    }
  ]
}];
let liveSearch = true;   // búsqueda en Google; si el modelo no la acepta, se quita sola

// ---------- Audio de salida (24 kHz) ----------
function livePlayChunk(b64) {
  const L = live; if (!L) return;
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const pcm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  const buf = L.outCtx.createBuffer(1, pcm.length, 24000);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
  const src = L.outCtx.createBufferSource();
  src.buffer = buf;
  src.connect(L.analyser);
  const ahora = L.outCtx.currentTime;
  if (L.nextTime < ahora + 0.03) L.nextTime = ahora + 0.03;
  src.start(L.nextTime);
  L.nextTime += buf.duration;
  L.sources.push(src);
  src.onended = () => { L.sources = L.sources.filter(s => s !== src); };
  if (!L.speaking) {
    L.speaking = true; isSpeaking = true;
    document.getElementById('status').innerText = 'K.I.T.T. HABLANDO...';
    if (L.firstAudioAt == null && L.turnStart) {
      L.firstAudioAt = performance.now();
      const ms = L.firstAudioAt - L.turnStart;
      if (!document.getElementById('kitt-tiempos') && typeof mostrarTiempos === 'function') mostrarTiempos();
      const el = document.getElementById('kitt-tiempos');
      if (el) el.innerText = `⏱ en vivo · respondió en ${(ms / 1000).toFixed(1)} s`;
    }
  }
}

function liveStopAudio() {
  const L = live; if (!L) return;
  L.sources.forEach(s => { try { s.stop(); } catch (e) {} });
  L.sources = []; L.nextTime = 0;
}

// Luces / esfera al ritmo de la voz + saber cuándo terminó de hablar
function liveMeter() {
  const L = live; if (!L) return;
  requestAnimationFrame(liveMeter);
  const d = L.meterData;
  L.analyser.getByteTimeDomainData(d);
  let s = 0; for (let i = 0; i < d.length; i++) { const v = (d[i] - 128) / 128; s += v * v; }
  const rms = Math.sqrt(s / d.length);
  const sonando = L.outCtx.currentTime < L.nextTime;
  setColumnLeds(1, sonando ? Math.min(10, Math.round(rms * 60)) : 0);
  if (L.speaking && !sonando && L.turnDone) {
    L.speaking = false; isSpeaking = false; L.turnDone = false;
    L.micMuteUntil = performance.now() + 350;      // colita de eco
    document.getElementById('status').innerText = 'EN VIVO · ESCUCHANDO';
    lastSpokeAt = Date.now();
  }
}

// ---------- Micrófono (16 kHz) ----------
function liveSendMic(input, rate) {
  const L = live; if (!L || L.ws.readyState !== 1 || !L.ready) return;
  if (L.speaking || performance.now() < L.micMuteUntil) return;
  const ratio = rate / 16000;
  const n = Math.floor(input.length / ratio);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0; for (let j = a; j < b; j++) sum += input[j];
    const v = Math.max(-1, Math.min(1, sum / Math.max(1, b - a)));
    out[i] = v * 32767;
  }
  const bytes = new Uint8Array(out.buffer);
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  L.ws.send(JSON.stringify({ realtimeInput: { audio: { data: btoa(bin), mimeType: 'audio/pcm;rate=16000' } } }));
}

// ---------- Mensajes de Gemini ----------
function liveOnMessage(msg) {
  const L = live; if (!L) return;
  if (msg.setupComplete) {
    L.ready = true;
    if (liveGoodModel !== L.model) { liveGoodModel = L.model; localStorage.setItem('kitt_live_model', L.model); }
    document.getElementById('status').innerText = 'EN VIVO · ESCUCHANDO';
    return;
  }
  const sc = msg.serverContent;
  if (sc) {
    if (sc.interrupted) { liveStopAudio(); L.turnDone = true; }
    if (sc.inputTranscription?.text) {
      if (!L.userText) L.turnStart = performance.now(), L.firstAudioAt = null, L.kittText = '';
      L.userText = (L.userText || '') + sc.inputTranscription.text;
      document.getElementById('transcript').innerText = `David: "${L.userText.trim()}"`;
    }
    if (sc.outputTranscription?.text) {
      L.kittText = (L.kittText || '') + sc.outputTranscription.text;
      document.getElementById('transcript').innerText = `KITT: "${L.kittText.trim()}"`;
    }
    for (const p of sc.modelTurn?.parts || []) if (p.inlineData?.data) livePlayChunk(p.inlineData.data);
    if (sc.turnComplete) {
      L.turnDone = true;
      if (L.userText || L.kittText) {
        chatHistory.push({ role: 'user', parts: [{ text: (L.userText || '').trim() || '...' }] },
                         { role: 'model', parts: [{ text: (L.kittText || '').trim() || '...' }] });
        if (chatHistory.length > 10) chatHistory = chatHistory.slice(-10);
      }
      L.userText = ''; L.kittText = '';
    }
  }
  if (msg.toolCall?.functionCalls) {
    const respuestas = msg.toolCall.functionCalls.map(fc => {
      let result = 'hecho';
      try {
        if (fc.name === 'accion' && typeof handleActions === 'function') {
          handleActions(`[ACCION:${String(fc.args?.tipo || '').toUpperCase()}|${fc.args?.valor || ''}]`);
        } else if (fc.name === 'olvidar_memoria') {
          result = typeof olvidarUltimaMemoria === 'function' ? olvidarUltimaMemoria() : 'no disponible';
        } else if (fc.name === 'guardar_memoria' && fc.args?.dato) {
          memories.push(`${new Date().toLocaleDateString()}: ${fc.args.dato}`);
          localStorage.setItem('kitt_memories', JSON.stringify(memories));
          if (typeof updateMemoryCount === 'function') updateMemoryCount();
          result = 'guardado';
        }
      } catch (e) { result = 'error: ' + e.message; }
      return { id: fc.id, name: fc.name, response: { result } };
    });
    L.ws.send(JSON.stringify({ toolResponse: { functionResponses: respuestas } }));
  }
  if (msg.goAway) { liveStop(); setTimeout(() => liveStart(), 300); }   // la sesión se renueva sola
}

// ---------- Abrir / cerrar ----------
async function liveStart(modelIdx = 0) {
  if (!API_KEY) { configApiKey(); return; }
  const modelos = liveModelOrder();
  if (modelIdx >= modelos.length) {
    liveStop();
    liveMode = false; updateLiveButton();
    announce('No pude abrir el modo en vivo, David. Sigo con el modo normal.');
    toggleConversation();
    return;
  }
  try { recognition.abort(); } catch (e) {}
  if (typeof stopEar === 'function') try { stopEar(); } catch (e) {}
  if (!live) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: {
        deviceId: localStorage.getItem('kitt_mic') ? { ideal: localStorage.getItem('kitt_mic') } : undefined,
        echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) { announce('No tengo permiso para el micrófono, David.'); return; }
    const inCtx = new (window.AudioContext || window.webkitAudioContext)();
    const outCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    const analyser = outCtx.createAnalyser(); analyser.fftSize = 512; analyser.connect(outCtx.destination);
    const srcNode = inCtx.createMediaStreamSource(stream);
    const proc = inCtx.createScriptProcessor(2048, 1, 1);
    proc.onaudioprocess = e => liveSendMic(e.inputBuffer.getChannelData(0), inCtx.sampleRate);
    srcNode.connect(proc); proc.connect(inCtx.destination);
    live = { stream, inCtx, outCtx, analyser, proc, meterData: new Uint8Array(512), sources: [], nextTime: 0,
             speaking: false, turnDone: false, micMuteUntil: 0, ready: false };
    requestAnimationFrame(liveMeter);
  }
  const model = modelos[modelIdx];
  const ws = new WebSocket(`${LIVE_URL}?key=${encodeURIComponent(API_KEY)}`);
  live.ws = ws; live.model = model; live.ready = false;
  document.getElementById('status').innerText = 'CONECTANDO EN VIVO...';
  ws.onopen = () => ws.send(JSON.stringify({ setup: {
    model: `models/${model}`,
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: typeof KITT_VOICE !== 'undefined' ? KITT_VOICE : 'Charon' } } }
    },
    systemInstruction: { parts: [{ text: liveSystemPrompt() }] },
    tools: liveSearch ? [...LIVE_TOOLS, { googleSearch: {} }] : LIVE_TOOLS,
    inputAudioTranscription: {},
    outputAudioTranscription: {}
  } }));
  ws.onmessage = async ev => {
    const txt = typeof ev.data === 'string' ? ev.data : await ev.data.text();
    try { liveOnMessage(JSON.parse(txt)); } catch (e) { console.warn('En vivo:', e); }
  };
  ws.onclose = ev => {
    if (!live || live.ws !== ws) return;
    if (!live.ready) {                       // el modelo no aceptó: probar el siguiente
      console.warn(`En vivo con ${model} no abrió:`, ev.code, ev.reason);
      if (liveSearch) { liveSearch = false; liveStart(modelIdx); return; }   // primero reintenta sin búsqueda en Google
      if (liveGoodModel === model) { liveGoodModel = null; localStorage.removeItem('kitt_live_model'); }
      liveStart(modelIdx + 1);
      return;
    }
    if (autoMode && liveMode) { document.getElementById('status').innerText = 'RECONECTANDO...'; setTimeout(() => liveStart(), 800); }
  };
  autoMode = true;
  if (typeof updateTalkButton === 'function') updateTalkButton();
}

function liveStop() {
  const L = live; if (!L) return;
  live = null;
  try { L.ws && L.ws.close(); } catch (e) {}
  try { L.proc.disconnect(); } catch (e) {}
  L.sources.forEach(s => { try { s.stop(); } catch (e) {} });
  try { L.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
  try { L.inCtx.close(); L.outCtx.close(); } catch (e) {}
  isSpeaking = false;
  setColumnLeds(1, 0);
}

// ---------- Conectar con el botón ACTIVAR KITT / la esfera ----------
const _toggleConversationLive = toggleConversation;
toggleConversation = function () {
  if (!liveMode) return _toggleConversationLive();
  if (live) {
    autoMode = false; liveStop();
    document.getElementById('status').innerText = 'EN ESPERA';
    if (typeof updateTalkButton === 'function') updateTalkButton();
    return;
  }
  liveStart();
};
// Mientras está en vivo, el oído normal no se usa
const _startListeningLive = startListening;
startListening = function () { if (live) return; return _startListeningLive(); };

function updateLiveButton() {
  const b = document.getElementById('btn-live');
  if (b) { b.innerText = liveMode ? 'MODO: EN VIVO' : 'MODO: NORMAL'; b.classList.toggle('on', liveMode); }
}
(function liveButton() {
  const controls = document.querySelector('.controls');
  if (!controls || document.getElementById('btn-live')) return;
  const b = document.createElement('button');
  b.id = 'btn-live';
  b.title = 'EN VIVO: KITT escucha y responde hablando al instante. NORMAL: el modo de antes.';
  b.onclick = () => {
    const estabaActivo = autoMode;
    if (estabaActivo) toggleConversation();           // apaga lo que esté corriendo
    liveMode = !liveMode;
    localStorage.setItem('kitt_live', liveMode ? 'on' : 'off');
    updateLiveButton();
    if (estabaActivo) toggleConversation();           // y lo vuelve a encender en el modo nuevo
  };
  controls.appendChild(b);
  updateLiveButton();
})();
