// =====================================================================
//  K.I.T.T. - VOZ LOCAL (Piper TTS dentro del navegador)
//  La voz se genera en el propio aparato: sin límites, gratis y sin internet
//  (después de descargar la voz la primera vez, ~60 MB; queda guardada).
//  Librería: @diffusionstudio/vits-web (Piper + ONNX Runtime en WebAssembly).
// =====================================================================

const PIPER_LIB = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/+esm';
// Voces de hombre en español, en orden de preferencia (se usa la primera que exista)
const PIPER_VOICES = ['es_MX-ald-medium', 'es_MX-claude-high', 'es_ES-davefx-medium', 'es_ES-carlfm-x_low', 'es_ES-sharvard-medium'];

let piperTts = null;
let piperVoiceId = localStorage.getItem('kitt_piper_voice') || null;
let piperReady = false;
let piperLoading = null;

function piperStatus(t) {
  const el = document.getElementById('status');
  if (el && !isSpeaking) el.innerText = t;
  console.log("[Voz local]", t);
}

function loadPiper() {
  if (piperReady) return Promise.resolve();
  if (piperLoading) return piperLoading;
  piperLoading = (async () => {
    piperStatus("CARGANDO VOZ LOCAL...");
    piperTts = await import(PIPER_LIB);

    // Elegir la voz: la guardada, o la primera de la lista que exista
    let disponibles = [];
    try { disponibles = (await piperTts.voices()).map(v => v.key); } catch (e) {}
    if (!piperVoiceId || (disponibles.length && !disponibles.includes(piperVoiceId))) {
      piperVoiceId = PIPER_VOICES.find(v => !disponibles.length || disponibles.includes(v))
        || disponibles.find(v => v.startsWith('es_')) || PIPER_VOICES[0];
    }
    localStorage.setItem('kitt_piper_voice', piperVoiceId);

    // Descargar la voz (solo la primera vez; luego queda guardada en el aparato)
    let guardadas = [];
    try { guardadas = await piperTts.stored(); } catch (e) {}
    if (!guardadas.includes(piperVoiceId)) {
      await piperTts.download(piperVoiceId, p => {
        if (p && p.total) piperStatus(`DESCARGANDO VOZ LOCAL ${Math.round(p.loaded * 100 / p.total)}%`);
      });
    }
    // Calentar el motor con una frase corta para que la primera respuesta salga rápida
    await piperTts.predict({ text: 'Listo.', voiceId: piperVoiceId });
    piperReady = true;
    piperStatus("VOZ LOCAL LISTA");
  })().catch(e => {
    piperLoading = null;           // permitir reintentar más tarde
    console.warn("No se pudo cargar la voz local:", e);
    piperStatus("NO SE PUDO CARGAR LA VOZ LOCAL");
    throw e;
  });
  return piperLoading;
}

// Texto → audio listo para reproducir con el efecto de KITT
async function piperBuffer(text) {
  const wav = await piperTts.predict({ text, voiceId: piperVoiceId });
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return await audioCtx.decodeAudioData(await wav.arrayBuffer());
}

// Hablar con la voz local. Genera la primera frase sola (para empezar rápido)
// y prepara la siguiente mientras suena la anterior.
async function speakPiper(text) {
  const myToken = ++speechToken;
  if (currentSource) { try { currentSource.stop(); } catch (e) {} currentSource = null; }
  if (!piperReady) {
    piperStatus("PREPARANDO VOZ LOCAL...");
    await loadPiper();
  }
  if (myToken !== speechToken) return;
  document.getElementById('status').innerText = "K.I.T.T. HABLANDO...";
  const pieces = splitForSpeech(text);
  let next = piperBuffer(pieces[0]);
  for (let i = 0; i < pieces.length; i++) {
    const buf = await next;
    if (i + 1 < pieces.length) { next = piperBuffer(pieces[i + 1]); next.catch(() => {}); }
    if (myToken !== speechToken) return;
    await playBuffer(buf);
  }
  if (myToken === speechToken) finishSpeaking();
}

// Si la voz local está elegida, prepararla apenas se abre KITT
if (localStorage.getItem('kitt_voice_type') === 'local') setTimeout(() => loadPiper().catch(() => {}), 1500);
