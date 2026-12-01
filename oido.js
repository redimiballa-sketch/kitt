// =====================================================================
//  K.I.T.T. - OÍDO FUERTE (para el carro, con ruido de motor y música)
//  En vez del reconocimiento del navegador (que necesita que grites),
//  KITT graba con el micrófono amplificado y con supresión de ruido,
//  detecta cuándo hablas y manda el audio a Gemini para entenderlo.
// =====================================================================

let earMode = localStorage.getItem('kitt_ear') === 'on';
let earMicId = localStorage.getItem('kitt_mic') || '';
let earGainValue = parseFloat(localStorage.getItem('kitt_ear_gain') || '3');
let earSens = parseFloat(localStorage.getItem('kitt_ear_sens') || '2.4');   // menor = más sensible

let ear = null;            // { stream, ctx, gain, proc }
let earState = 'off';      // off | idle | speech | sending
let earChunks = [], earPreRoll = [];
let earNoise = 0.01, earSpeechMs = 0, earSilenceMs = 0, earRecMs = 0, earVoicedMs = 0;
let earLevel = 0, earThreshold = 0;

const EAR = { minLevel: 0.010, startMs: 160, endMs: 950, maxMs: 15000, minVoicedMs: 350, preRollMs: 500 };

function earStatus(t) { const el = document.getElementById('status'); if (el) el.innerText = t; }

async function startEar() {
  isListening = true;
  listenStartedAt = Date.now();
  if (ear) {
    if (earState === 'off') earState = 'idle';
    earStatus("ESCUCHANDO · OÍDO FUERTE");
    return;
  }
  try {
    const opts = id => ({ audio: {
      deviceId: id ? { exact: id } : undefined,
      echoCancellation: true,      // quita la voz de KITT y la música que salen del parlante
      noiseSuppression: true,      // quita el ruido del motor y del viento
      autoGainControl: true,       // sube el volumen si hablas bajito
      channelCount: 1
    } });
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia(opts(earMicId)); }
    catch (e) { if (!earMicId) throw e; console.warn("El micrófono elegido no está, uso el principal"); stream = await navigator.mediaDevices.getUserMedia(opts('')); }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(stream);
    const gain = ctx.createGain(); gain.gain.value = earGainValue;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 140;   // fuera el retumbe del motor
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    const mute = ctx.createGain(); mute.gain.value = 0;
    src.connect(hp); hp.connect(lp); lp.connect(gain); gain.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    proc.onaudioprocess = e => earFrame(e.inputBuffer.getChannelData(0), ctx.sampleRate);
    ear = { stream, ctx, gain, proc };
    earState = 'idle';
    earStatus("ESCUCHANDO · OÍDO FUERTE");
    fillMicList();
  } catch (e) {
    console.warn("Oído fuerte:", e);
    isListening = false;
    earStatus("NO PUDE ABRIR EL MICRÓFONO");
  }
}

function stopEar() {
  if (!ear) { earState = 'off'; return; }
  try { ear.proc.disconnect(); ear.stream.getTracks().forEach(t => t.stop()); ear.ctx.close(); } catch (e) {}
  ear = null; earState = 'off'; isListening = false;
  earChunks = []; earPreRoll = [];
  drawEarMeter();
}

function earReset() {
  earChunks = []; earSpeechMs = 0; earSilenceMs = 0; earRecMs = 0; earVoicedMs = 0;
}

function earFrame(input, sr) {
  const data = new Float32Array(input);
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  const rms = Math.sqrt(sum / data.length);
  const dt = data.length / sr * 1000;
  earLevel = rms;
  listenStartedAt = Date.now();          // que el vigilante no lo crea "colgado"

  // Mientras KITT habla o piensa, no escuchar (para que no se oiga a sí mismo)
  if (!autoMode || isSpeaking || isProcessing || earState === 'sending' || earState === 'off') {
    if (earState === 'speech') { earState = 'idle'; earReset(); }
    earPreRoll = [];
    return;
  }

  // Nivel de ruido de fondo: baja rápido, sube despacio
  if (earState === 'idle') earNoise = rms < earNoise ? earNoise * 0.9 + rms * 0.1 : earNoise * 0.996 + rms * 0.004;
  earThreshold = Math.max(EAR.minLevel, earNoise * earSens);

  if (earState === 'idle') {
    earPreRoll.push(data);
    while (earPreRoll.length * dt > EAR.preRollMs) earPreRoll.shift();
    earSpeechMs = rms > earThreshold ? earSpeechMs + dt : 0;
    if (earSpeechMs >= EAR.startMs) {
      earState = 'speech';
      earChunks = earPreRoll.slice(); earPreRoll = [];
      earRecMs = earSpeechMs; earVoicedMs = earSpeechMs; earSilenceMs = 0;
      earStatus("TE ESCUCHO...");
    }
    return;
  }

  if (earState === 'speech') {
    earChunks.push(data);
    earRecMs += dt;
    if (rms > earThreshold * 0.75) { earSilenceMs = 0; earVoicedMs += dt; } else earSilenceMs += dt;
    if (earSilenceMs >= EAR.endMs || earRecMs >= EAR.maxMs) earFinish(sr);
  }
}

async function earFinish(sr) {
  const chunks = earChunks;
  const voiced = earVoicedMs;
  earReset();
  if (voiced < EAR.minVoicedMs) { earState = 'idle'; earStatus("ESCUCHANDO · OÍDO FUERTE"); return; }
  earState = 'sending';
  earStatus("ENTENDIENDO...");
  try {
    const wav = encodeWav16k(chunks, sr);
    const text = await earTranscribe(wav);
    earState = 'idle';
    if (!text) { earStatus("ESCUCHANDO · OÍDO FUERTE"); return; }
    const userText = typeof wakeFilter === 'function' ? wakeFilter(text) : text;
    if (userText === null) return;           // no dijo "KITT"
    document.getElementById('transcript').innerText = `David: "${userText}"`;
    await processWithKitt(userText);
  } catch (e) {
    console.warn("No se pudo entender el audio:", e);
    earState = 'idle';
    earStatus("ESCUCHANDO · OÍDO FUERTE");
  }
}

// --- Audio a WAV 16 kHz mono (pequeño, rápido de enviar) ---
function encodeWav16k(chunks, sr) {
  const len = chunks.reduce((a, c) => a + c.length, 0);
  const all = new Float32Array(len);
  let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  const ratio = sr / 16000;
  const n = Math.floor(len / ratio);
  // normalizar volumen para que Gemini lo oiga claro
  let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(all[i]));
  const norm = peak > 0 ? Math.min(8, 0.9 / peak) : 1;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio), b = Math.min(len, Math.floor((i + 1) * ratio));
    let s = 0; for (let j = a; j < b; j++) s += all[j];
    const x = Math.max(-1, Math.min(1, (s / Math.max(1, b - a)) * norm));
    v.setInt16(44 + i * 2, x * 32767, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function earTranscribe(wavB64) {
  const instr = "Transcribe exactamente lo que dice la persona que habla en este audio (español de Ecuador; el asistente se llama KITT y el conductor David). " +
    "Ignora el ruido del motor, el viento, la música y las voces de la radio. Responde SOLO con el texto, sin comillas ni explicaciones. " +
    "Si no se entiende ninguna frase clara, responde exactamente: [NADA]";
  let lastErr = null;
  for (const model of KITT_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: instr }, { inline_data: { mime_type: 'audio/wav', data: wavB64 } }] }],
          generationConfig: { temperature: 0 }
        })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || r.status);
      const t = (d.candidates?.[0]?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
      if (!t || /\[NADA\]/i.test(t) || t.replace(/[^\p{L}]/gu, '').length < 2) return '';
      return t.replace(/^["“]|["”]$/g, '');
    } catch (e) { lastErr = e; console.warn(`Oído con ${model} falló:`, e.message); }
  }
  throw lastErr;
}

// ---------- Conectar con KITT ----------
const _startListeningNormal = startListening;
startListening = function () {
  if (!earMode) return _startListeningNormal();
  if (!autoMode || isSpeaking || isProcessing) return;
  startEar();
};

const _toggleConversationNormal = toggleConversation;
toggleConversation = function () {
  _toggleConversationNormal();
  if (!autoMode) stopEar();
};

function toggleEarMode() {
  earMode = !earMode;
  localStorage.setItem('kitt_ear', earMode ? 'on' : 'off');
  updateEarButton();
  try { recognition.abort(); } catch (e) {}
  if (!earMode) stopEar();
  isListening = false;
  earStatus(earMode ? "OÍDO FUERTE ACTIVADO" : "OÍDO NORMAL");
  if (autoMode) setTimeout(startListening, 300);
}

function updateEarButton() {
  const b = document.getElementById('btn-ear');
  if (!b) return;
  b.classList.toggle('on', earMode);
  b.innerHTML = earMode ? 'OÍDO<br>FUERTE' : 'OÍDO<br>NORMAL';
}

// ---------- Ventana de ajustes del micrófono ----------
function toggleEarModal() {
  const box = document.getElementById('ear-box');
  const show = box.style.display !== 'block';
  box.style.display = show ? 'block' : 'none';
  if (show) {
    fillMicList();
    document.getElementById('ear-gain').value = earGainValue;
    document.getElementById('ear-sens').value = earSens;
    updateEarLabels();
  }
}

async function fillMicList() {
  const sel = document.getElementById('mic-select');
  if (!sel || !navigator.mediaDevices?.enumerateDevices) return;
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  sel.innerHTML = '<option value="">Micrófono principal</option>' +
    devs.filter(d => d.deviceId && d.deviceId !== 'default')
        .map((d, i) => `<option value="${d.deviceId}">${d.label || 'Micrófono ' + (i + 1)}</option>`).join('');
  sel.value = earMicId;
}

function chooseMic(id) {
  earMicId = id;
  localStorage.setItem('kitt_mic', id);
  const estaba = !!ear;
  stopEar();
  if (estaba && earMode && autoMode) startEar();
}

function setEarGain(v) {
  earGainValue = parseFloat(v);
  localStorage.setItem('kitt_ear_gain', v);
  if (ear) ear.gain.gain.value = earGainValue;
  updateEarLabels();
}
function setEarSens(v) {
  earSens = parseFloat(v);
  localStorage.setItem('kitt_ear_sens', v);
  updateEarLabels();
}
function updateEarLabels() {
  document.getElementById('ear-gain-val').innerText = `x${earGainValue}`;
  const s = earSens <= 1.8 ? 'MUY SENSIBLE' : earSens <= 2.6 ? 'NORMAL' : earSens <= 3.4 ? 'POCO SENSIBLE' : 'SOLO VOZ FUERTE';
  document.getElementById('ear-sens-val').innerText = s;
}

// Medidor: barra del nivel del micrófono y raya del umbral
function drawEarMeter() {
  const bar = document.getElementById('ear-meter-bar');
  const thr = document.getElementById('ear-meter-thr');
  const wrap = document.getElementById('ear-meter');
  if (!bar || !wrap) return;
  wrap.style.visibility = ear ? 'visible' : 'hidden';
  const pct = x => Math.min(100, Math.sqrt(x / 0.3) * 100);
  bar.style.width = pct(earLevel) + '%';
  bar.style.background = earState === 'speech' ? '#22e03a' : earLevel > earThreshold ? '#f4ef3a' : '#ff2a2a';
  thr.style.left = pct(earThreshold) + '%';
}
setInterval(drawEarMeter, 80);
updateEarButton();
