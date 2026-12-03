// =====================================================================
//  K.I.T.T. - "KITT EN LÍNEA"
//  Al abrir la app, KITT queda de guardia escuchando solo esa frase.
//  Cuando David dice "KITT en línea", empieza la conversación (como en la serie).
//  "KITT fuera de línea" la termina y vuelve a quedar de guardia.
//  Si KITT está instalado como app, arranca solo sin tocar la pantalla.
// =====================================================================

const WAKE_ON_RE = /\b(?:k|c|qu)i(?:t|tt|d|ss|te)s?\b.{0,12}\b(?:en\s*linea|online|on\s*line|activate|activo|despierta|enciende|arriba)\b|\b(?:despierta|activate|enciendete)\b.{0,6}\b(?:k|c|qu)i(?:t|tt|d|ss|te)s?\b/;
const WAKE_OFF_RE = /\b(?:fuera\s*de\s*linea|offline|desconectate|apagate|modo\s*espera|descansa)\b/;

let guardia = null;          // reconocimiento de voz de guardia
let guardiaOn = false;
let guardiaPausa = false;

function sinTildesW(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

function guardiaStart() {
  if (guardiaOn || autoMode) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  if (!guardia) {
    guardia = new SR();
    guardia.lang = 'es-EC';
    guardia.continuous = true;
    guardia.interimResults = true;
    guardia.onresult = ev => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = sinTildesW(ev.results[i][0].transcript);
        if (WAKE_ON_RE.test(t)) { despertarKitt(); return; }
      }
    };
    guardia.onerror = ev => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { guardiaOn = false; guardiaPausa = true; }
    };
    guardia.onend = () => {
      // el navegador corta la escucha cada cierto tiempo: se vuelve a encender
      if (guardiaOn && !autoMode && !guardiaPausa) setTimeout(() => { try { guardia.start(); } catch (e) {} }, 250);
      else guardiaOn = false;
    };
  }
  guardiaOn = true; guardiaPausa = false;
  try { guardia.start(); } catch (e) {}
  if (!isSpeaking) document.getElementById('status').innerText = 'DI "KITT, EN LÍNEA"';
}

function guardiaStop() {
  guardiaOn = false;
  try { guardia && guardia.abort(); } catch (e) {}
}

function despertarKitt() {
  guardiaStop();
  document.getElementById('status').innerText = 'K.I.T.T. EN LÍNEA';
  // pequeña espera para que el micrófono quede libre antes de abrir la conversación
  setTimeout(() => {
    if (!autoMode) toggleConversation();
    if (typeof liveMode === 'undefined' || !liveMode) { speak('En línea, David. ¿En qué puedo ayudarte?'); return; }
    // En modo EN VIVO: KITT contesta al saludo apenas se conecta
    {
      let intentos = 0;
      const espera = setInterval(() => {
        intentos++;
        if (typeof live !== 'undefined' && live && live.ready && live.ws.readyState === 1) {
          clearInterval(espera);
          live.ws.send(JSON.stringify({ clientContent: {
            turns: [{ role: 'user', parts: [{ text: 'KITT, en línea. (Salúdame muy breve, como el KITT de la serie, y dime que estás listo.)' }] }],
            turnComplete: true } }));
        } else if (intentos > 40) clearInterval(espera);
      }, 150);
    }
  }, 350);
}

// "KITT fuera de línea" durante la conversación en vivo
if (typeof liveOnMessage === 'function') {
  const _liveOnMessageW = liveOnMessage;
  liveOnMessage = function (msg) {
    const tr = msg.serverContent?.inputTranscription?.text;
    _liveOnMessageW(msg);
    if (tr && live && WAKE_OFF_RE.test(sinTildesW(live.userText || tr))) {
      setTimeout(() => { if (autoMode) toggleConversation(); }, 1500);   // deja que se despida
    }
  };
}
// "KITT fuera de línea" en el modo normal
const _processWithKittW = processWithKitt;
processWithKitt = async function (userText) {
  if (WAKE_OFF_RE.test(sinTildesW(userText))) {
    speak('Entendido, David. Quedo en espera.');
    setTimeout(() => { if (autoMode) toggleConversation(); }, 2500);
    return;
  }
  return _processWithKittW(userText);
};

// Al apagar la conversación, KITT vuelve a quedar de guardia
const _toggleConversationW = toggleConversation;
toggleConversation = function () {
  const estaba = autoMode;
  if (!estaba) guardiaStop();
  _toggleConversationW();
  if (estaba && !autoMode) setTimeout(guardiaStart, 800);
};

// Al abrir: KITT no empieza a conversar solo; queda de guardia esperando "KITT, en línea"
const _startKittW = startKitt;
startKitt = function () {
  const _speak = speak;
  speak = function () {};                 // sin el saludo automático de siempre
  try { _startKittW(); } finally { speak = _speak; }
  autoMode = false;
  try { recognition.abort(); } catch (e) {}
  if (typeof updateTalkButton === 'function') updateTalkButton();
  document.getElementById('transcript').innerText = 'Di "KITT, en línea" para empezar.';
  setTimeout(guardiaStart, 800);
};

// Si está instalado como app, arranca solo (no hace falta tocar la pantalla)
(function autoArranque() {
  const esApp = window.matchMedia('(display-mode: fullscreen)').matches ||
                window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (esApp) setTimeout(() => {
    const s = document.getElementById('start-screen');
    if (s && s.style.display !== 'none') startKitt();
  }, 600);
})();
