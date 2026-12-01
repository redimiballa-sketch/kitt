// =====================================================================
//  K.I.T.T. - VISIÓN: inicio con saludo, cámara y reconocimiento de caras
//  Las caras registradas se guardan SOLO en este aparato (localStorage).
// =====================================================================

const FACE_LIB_SOURCES = [
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/',
  'https://unpkg.com/@vladmandic/face-api@1.7.13/'
];
let faceLibBase = null;

let kittStarted = false;
let camStream = null;
let camTimer = null;
let modelsReady = false;
let scanning = false;
let faceMatcher = null;
let knownFaces = [];
try { knownFaces = JSON.parse(localStorage.getItem('kitt_faces')) || []; } catch (e) { knownFaces = []; }

let presentNames = [];      // personas registradas que la cámara ve ahora
let unknownCount = 0;       // caras que no reconoce
let lastGreet = {};         // nombre -> hora del último saludo
let lastCompanionGreet = 0;
const knownStreak = {};             // nombre -> lecturas seguidas en que la cámara lo reconoce
const tripCompanions = new Map();   // nombre -> última vez visto en este viaje (aunque la cámara se apague)

const GREET_AGAIN_MIN = 30;     // volver a saludar a la misma persona después de 30 min
const COMPANION_AGAIN_MIN = 10; // aviso de acompañante desconocido cada 10 min como máximo

// ---------- Utilidades ----------
function saludoHora() {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
}

// KITT habla por iniciativa propia (sin que le pregunten)
function kittSay(text) {
  if (!kittStarted || isSpeaking || isProcessing) return false;
  try { recognition.abort(); } catch (e) {}
  isListening = false;
  document.getElementById('transcript').innerText = `KITT: "${text}"`;
  speak(text);
  return true;
}

// Información para el cerebro de KITT: quién está en el auto
function presenceInfo() {
  // Lista REAL de rostros registrados (antes no se le pasaba y Gemini inventaba números)
  const nombres = knownFaces.map(f => f.name);
  const reg = nombres.length
    ? `ROSTROS REGISTRADOS EN KITT: exactamente ${nombres.length} (${nombres.join(", ")}).`
    : "ROSTROS REGISTRADOS EN KITT: ninguno todavía.";
  const partes = [];
  if (camStream) {
    if (presentNames.length) partes.push("Personas reconocidas por la cámara ahora mismo: " + presentNames.join(", ") + ".");
    if (unknownCount) partes.push(`Además hay ${unknownCount} persona(s) que no conoces.`);
    if (!partes.length) partes.push("La cámara no ve a nadie en este momento.");
  } else partes.push("La cámara está apagada ahora.");
  partes.push("(Tú no registras rostros: lo hace el sistema cuando David dice, por ejemplo, 'guarda a esta persona como Ana'. Nunca digas que guardaste a alguien como 'sin identificar'.)");
  const aBordo = [...tripCompanions.keys()];
  const fichas = knownFaces.filter(f => f.info && f.info.length)
    .map(f => `${f.name}: ${f.info.map(i => i.t).join('; ')}`).join(' | ');
  return reg + "\n  CÁMARA DEL AUTO: " + partes.join(" ") +
    (aBordo.length ? `\n  OCUPANTES RECONOCIDOS EN ESTE VIAJE: ${aBordo.join(', ')}.` : '') +
    (fichas ? `\n  FICHAS DE OCUPANTES (lo que cada uno te contó): ${fichas}` : '') +
    `\n  FICHAS: cuando un ocupante registrado te cuente algo de sí mismo (a qué se dedica, de dónde es, gustos, cumpleaños, etc.), ` +
    `añade al final de tu respuesta una etiqueta oculta por cada dato: [PERFIL: Nombre | dato corto]. Usa PERFIL (no MEMORIA) para datos de los acompañantes. ` +
    `Si un acompañante está a bordo, muestra interés por conocerlo con una pregunta amable a la vez, sin ser invasivo. Nunca inventes datos de nadie.`;
}

// Preguntas sobre los rostros: respuesta exacta sin pasar por Gemini
function respuestaRostros(t) {
  if (!/\b(rostros?|caras?|personas?)\b/.test(t)) return null;
  if (!/\b(cuant[oa]s|quien(es)?|que|cuales|lista|conoces|registrad[oa]s|guardad[oa]s)\b/.test(t)) return null;
  if (!/\b(registr|guard|conoc|memoria|tienes|sabes)\w*/.test(t)) return null;
  const n = knownFaces.map(f => f.name);
  if (!n.length) return "David, todavía no tengo ningún rostro registrado.";
  if (n.length === 1) return `David, tengo un solo rostro registrado: ${n[0]}.`;
  return `David, tengo ${n.length} rostros registrados: ${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}.`;
}

// ---------- Pantalla de inicio ----------
function startKitt() {
  document.getElementById('start-screen').style.display = 'none';
  kittStarted = true;
  if (typeof startGps === 'function') startGps();

  if (!API_KEY) configApiKey();

  // Despierta el audio (los navegadores lo exigen después de un toque)
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume();
  } catch (e) {}

  // Encender la cámara si estaba encendida la última vez
  // Cámara automática (salvo que la hayas apagado a propósito)
  // Al iniciar: la cámara se enciende, reconoce y saluda, registra caras nuevas y luego se apaga sola
  if (localStorage.getItem('kitt_cam') !== 'off') { camSession = { start: Date.now() }; startCamera(); }
  if (typeof keepScreenOn === 'function') keepScreenOn();

  // Saludo inicial y luego conversación automática
  if (API_KEY) {
    autoMode = true;
    updateTalkButton();
  }
  const saludo = `${saludoHora()}, David. Todos los sistemas de K.I.T.T. en línea. ¿A dónde vamos hoy?`;
  document.getElementById('transcript').innerText = `KITT: "${saludo}"`;
  isProcessing = false;
  speak(saludo);
}

// ---------- Carga de la librería de caras ----------
function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = fail;
    document.head.appendChild(s);
  });
}

async function loadFaceModels() {
  if (modelsReady) return;
  document.getElementById('status').innerText = "CARGANDO SISTEMA DE VISIÓN...";
  for (const base of FACE_LIB_SOURCES) {
    try {
      if (typeof faceapi === 'undefined') await loadScript(base + 'dist/face-api.js');
      const models = base + 'model/';
      await faceapi.nets.tinyFaceDetector.loadFromUri(models);
      await faceapi.nets.faceLandmark68Net.loadFromUri(models);
      await faceapi.nets.faceRecognitionNet.loadFromUri(models);
      faceLibBase = base;
      modelsReady = true;
      buildMatcher();
      document.getElementById('status').innerText = "VISIÓN EN LÍNEA";
      return;
    } catch (e) {
      console.warn("No se pudo cargar la visión desde", base, e);
    }
  }
  throw new Error("No se pudo cargar el sistema de visión (¿hay internet?)");
}

function buildMatcher() {
  if (!modelsReady || !knownFaces.length) { faceMatcher = null; return; }
  const labeled = knownFaces.map(f =>
    new faceapi.LabeledFaceDescriptors(f.name, f.descriptors.map(d => new Float32Array(d))));
  faceMatcher = new faceapi.FaceMatcher(labeled, 0.55);
}

const detectorOptions = () => new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.35 });

// ---------- Cámara ----------
async function startCamera() {
  try {
    await loadFaceModels();
    const savedId = localStorage.getItem('kitt_cam_id');
    const videoOpts = savedId
      ? { deviceId: { exact: savedId }, width: 640, height: 480 }
      : { facingMode: 'user', width: 640, height: 480 };
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: videoOpts, audio: false });
    } catch (e) {
      // La cámara guardada ya no existe: usar la de siempre
      localStorage.removeItem('kitt_cam_id');
      camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
    }
    const track = camStream.getVideoTracks()[0];
    console.log("Cámara en uso:", track.label);
    blackFrames = 0;
    await refreshCameraList();
    const video = document.getElementById('cam-video');
    video.srcObject = camStream;
    await video.play();
    document.getElementById('cam-box').style.display = 'block';
    document.getElementById('btn-cam').innerText = "APAGAR CÁMARA";
    localStorage.setItem('kitt_cam', 'on');
    clearInterval(camTimer);
    camTimer = setInterval(scanFaces, camSession ? 500 : 1500);   // al iniciar: rápido, como Face ID
  } catch (e) {
    console.error("Cámara:", e);
    document.getElementById('status').innerText = "CÁMARA NO DISPONIBLE";
    stopCamera(false);
  }
}

function stopCamera(save = true) {
  clearInterval(camTimer);
  if (camStream) camStream.getTracks().forEach(t => t.stop());
  camStream = null;
  presentNames = []; unknownCount = 0;
  document.getElementById('cam-box').style.display = 'none';
  document.getElementById('btn-cam').innerText = "CÁMARA";
  if (save) localStorage.setItem('kitt_cam', 'off');
}

function toggleCamera() {
  camSession = null;          // si la prendes a mano, se queda prendida hasta que la apagues
  if (camStream) stopCamera(); else startCamera();
}

// ---------- Reconocimiento continuo ----------
async function scanFaces() {
  if (scanning || !modelsReady || !camStream) return;
  scanning = true;
  try {
    const video = document.getElementById('cam-video');
    // ¿La imagen está completamente negra? (cámara tapada, apagada o la equivocada)
    if (isFrameBlack(video)) {
      blackFrames++;
      document.getElementById('cam-label').innerText = "IMAGEN NEGRA - CÁMBIALA CON ⟳";
      if (blackFrames === 4 && cameraList.length > 1 && !autoSwitched) {
        autoSwitched = true;
        console.warn("Imagen negra: probando otra cámara automáticamente");
        switchCamera();
      }
      return;
    }
    blackFrames = 0;

    const dets = await faceapi.detectAllFaces(video, detectorOptions())
      .withFaceLandmarks().withFaceDescriptors();

    const names = [];
    let unknown = 0;
    let biggestUnknown = null;
    for (const d of dets) {
      if (faceMatcher) {
        const m = faceMatcher.findBestMatch(d.descriptor);
        if (m.label !== 'unknown') {
          names.push(m.label);
          const f = knownFaces.find(k => k.name === m.label);
          if (f && !f.photo) { f.photo = cropFacePhoto(video, d.detection.box); storeFaces(); }
          continue;
        }
      }
      unknown++;
      if (!biggestUnknown || d.detection.box.area > biggestUnknown.detection.box.area) biggestUnknown = d;
    }
    // Guardar muestras del rostro nuevo mientras KITT pregunta si registrarlo
    unknownStreak = unknown ? unknownStreak + 1 : 0;
    if (biggestUnknown) lastUnknownDescriptor = Array.from(biggestUnknown.descriptor);
    if (pendingFace && biggestUnknown && pendingFace.samples.length < 6) {
      pendingFace.samples.push(Array.from(biggestUnknown.descriptor));
    }
    presentNames = [...new Set(names)];
    unknownCount = unknown;
    for (const n of Object.keys(knownStreak)) if (!presentNames.includes(n)) knownStreak[n] = 0;
    for (const n of presentNames) knownStreak[n] = (knownStreak[n] || 0) + 1;

    document.getElementById('cam-label').innerText =
      dets.length === 0 ? "SIN OCUPANTES DETECTADOS"
        : [...presentNames, ...(unknown ? [`${unknown} DESCONOCIDO(S)`] : [])].join(" · ").toUpperCase();

    greetPeople(dets.length);
    checkCamSessionEnd(dets.length);
  } catch (e) {
    console.warn("Error al analizar la cámara:", e);
  } finally {
    scanning = false;
  }
}

function greetPeople(totalFaces) {
  const now = Date.now();

  // 1) Saludar por su nombre a las personas registradas (se pone en cola: la cámara
  //    no tiene que esperar a que KITT termine de hablar para apagarse)
  for (const n of presentNames) {
    if ((knownStreak[n] || 0) < 2) continue;          // confirmar en 2 lecturas seguidas
    if (!lastGreet[n] || now - lastGreet[n] > GREET_AGAIN_MIN * 60000) {
      const f = knownFaces.find(k => k.name === n);
      const pregunta = f ? preguntaParaConocer(f) : '';
      const saludo = `${saludoHora()}, ${n}. Qué gusto tenerte a bordo.${pregunta ? ' ' + pregunta : ''}`;
      lastGreet[n] = now;
      tripCompanions.set(n, now);
      if (f) { f.seen = (f.seen || 0) + 1; f.lastSeen = now; if (pregunta) f.askedAt = now; storeFaces(); }
      chatHistory.push({ role: "user", parts: [{ text: `(La cámara reconoce que ${n} subió al auto.)` }] },
                       { role: "model", parts: [{ text: saludo }] });
      if (typeof announce === 'function') announce(saludo); else kittSay(saludo);
    }
  }

  // 2) Rostro nuevo: preguntar si se registra (se ve al menos 3 veces seguidas = ~4 s)
  if (unknownCount > 0 && unknownStreak >= 3 && !pendingFace &&
      now - lastNewFaceAsk > ASK_AGAIN_MIN * 60000 && lastUnknownDescriptor) {
    const pregunta = totalFaces >= 2
      ? "Detecto un acompañante nuevo a bordo. ¿Quieres que registre su rostro?"
      : "Detecto un rostro nuevo. ¿Quieres que lo registre?";
    if (kittSay(pregunta)) {
      lastNewFaceAsk = now;
      pendingFace = { stage: 'confirm', samples: [lastUnknownDescriptor], time: now };
    }
  }
}

// ---------- Sesión de cámara al iniciar KITT ----------
// La cámara se enciende al saludar, reconoce a quien esté, pregunta por caras nuevas
// y se apaga sola cuando termina (o a los 30 s si no ve a nadie, máximo 2 minutos).
let camSession = null;          // { start, allKnownSince }
const CAM_SESSION_EMPTY_S = 30;
const CAM_SESSION_MAX_S = 120;

function checkCamSessionEnd(totalFaces) {
  if (!camSession || !camStream) return;
  const now = Date.now();
  const s = (now - camSession.start) / 1000;
  if (pendingFace) return;                                         // está preguntando o registrando: esperar

  // Como Face ID: apenas reconoce a todos los que ve (confirmado en 2 lecturas), se apaga
  const todosConocidos = totalFaces > 0 && unknownCount === 0 && presentNames.length > 0 &&
    presentNames.every(n => (knownStreak[n] || 0) >= 2);
  if (todosConocidos) {
    const el = document.getElementById('cam-label');
    if (el) el.innerText = "✓ " + presentNames.join(" · ").toUpperCase();
    return endCamSession("✓ ROSTRO RECONOCIDO: " + presentNames.join(", ").toUpperCase());
  }

  if (totalFaces === 0 && s > CAM_SESSION_EMPTY_S) return endCamSession("CÁMARA APAGADA: NO VI A NADIE");
  if (s > CAM_SESSION_MAX_S) return endCamSession("CÁMARA APAGADA");
}

function endCamSession(msg) {
  camSession = null;
  for (const n of Object.keys(knownStreak)) knownStreak[n] = 0;
  stopCamera(false);            // false = la próxima vez que inicies KITT vuelve a encenderse
  if (!isSpeaking && !isProcessing) document.getElementById('status').innerText = msg;
}

// ---------- Registro de caras ----------
function toggleFacesModal() {
  const box = document.getElementById('faces-box');
  if (box.style.display === 'block') { box.style.display = 'none'; return; }
  renderFacesList();
  box.style.display = 'block';
}

function renderFacesList() {
  const list = document.getElementById('faces-list');
  list.innerHTML = knownFaces.length
    ? knownFaces.map((f, i) =>
        `<li>${f.name} <button class="mini" onclick="showFicha(knownFaces[${i}])">VER FICHA</button> <button class="mini" onclick="deleteFace(${i})">BORRAR</button></li>`).join('')
    : '<li>Nadie registrado todavía.</li>';
}

async function registerFace() {
  const input = document.getElementById('face-name');
  const name = input.value.trim();
  const msg = document.getElementById('faces-msg');
  if (!name) { msg.innerText = "Escribe el nombre de la persona."; return; }

  if (!camStream) {
    msg.innerText = "Encendiendo la cámara...";
    await startCamera();
    if (!camStream) { msg.innerText = "No se pudo encender la cámara."; return; }
  }

  msg.innerText = `${name}: mira a la cámara y mueve un poco la cabeza...`;
  const samples = await captureFaceSamples(false);
  if (samples.length < 3) {
    msg.innerText = "No vi bien la cara. Busca más luz, acércate a la cámara y vuelve a intentar.";
    return;
  }
  saveFace(name, samples);
  input.value = '';
  msg.innerText = `✔ ${name} registrado. Apagando la cámara...`;
  kittSay(`Registro completado. Encantado de conocerte, ${name}.`);
  apagarCamaraTrasRegistro();
  setTimeout(() => { document.getElementById('faces-box').style.display = 'none'; }, 1500);
}

// Toma 5 fotos de la cara (la más grande; si preferUnknown, la más grande que NO conoce)
async function captureFaceSamples(preferUnknown) {
  const video = document.getElementById('cam-video');
  const samples = [];
  for (let i = 0; i < 12 && samples.length < 5; i++) {
    await new Promise(r => setTimeout(r, 400));
    const dets = await faceapi.detectAllFaces(video, detectorOptions()).withFaceLandmarks().withFaceDescriptors();
    let cands = dets;
    if (preferUnknown && faceMatcher) {
      const unk = dets.filter(d => faceMatcher.findBestMatch(d.descriptor).label === 'unknown');
      if (unk.length) cands = unk;
    }
    if (!cands.length) continue;
    const big = cands.reduce((m, d) => d.detection.box.area > m.detection.box.area ? d : m);
    samples.push(Array.from(big.descriptor));
    if (samples.length === 2) lastFacePhoto = cropFacePhoto(video, big.detection.box);   // foto para la ficha
  }
  return samples;
}

// Recorta la cara del video (con margen) en una imagen pequeña para la ficha
let lastFacePhoto = null;
function cropFacePhoto(video, box) {
  try {
    const m = 0.45;
    const x = Math.max(0, box.x - box.width * m), y = Math.max(0, box.y - box.height * m * 1.2);
    const w = Math.min(video.videoWidth - x, box.width * (1 + 2 * m)), h = Math.min(video.videoHeight - y, box.height * (1 + 2.2 * m));
    const c = document.createElement('canvas'); c.width = 180; c.height = 220;
    const ctx = c.getContext('2d');
    const r = Math.max(180 / w, 220 / h);
    ctx.drawImage(video, x, y, w, h, (180 - w * r) / 2, (220 - h * r) / 2, w * r, h * r);
    return c.toDataURL('image/jpeg', 0.72);
  } catch (e) { return null; }
}

function storeFaces() {
  try { localStorage.setItem('kitt_faces', JSON.stringify(knownFaces)); }
  catch (e) { console.error("No se pudo guardar las caras:", e); }
}

function saveFace(name, samples) {
  const existing = knownFaces.find(f => f.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.descriptors.push(...samples);
    if (lastFacePhoto) existing.photo = lastFacePhoto;
  } else {
    knownFaces.push({ name, descriptors: samples, photo: lastFacePhoto, created: Date.now(), info: [], seen: 1, lastSeen: Date.now() });
  }
  lastFacePhoto = null;
  if (typeof tripCompanions !== 'undefined') tripCompanions.set(name, Date.now());
  storeFaces();
  buildMatcher();
  lastGreet[name] = Date.now();   // no saludar enseguida a quien se acaba de registrar
  renderFacesList();
}

function deleteFace(i) {
  if (!confirm(`¿Borrar a ${knownFaces[i].name} del reconocimiento?`)) return;
  knownFaces.splice(i, 1);
  localStorage.setItem('kitt_faces', JSON.stringify(knownFaces));
  buildMatcher();
  renderFacesList();
}


// ---------- Elegir cámara ----------
let cameraList = [];
let blackFrames = 0;
let autoSwitched = false;
const _probe = document.createElement('canvas');
_probe.width = 32; _probe.height = 24;

function isFrameBlack(video) {
  if (!video.videoWidth) return true;
  const ctx = _probe.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, 32, 24);
  const px = ctx.getImageData(0, 0, 32, 24).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
  return sum / (px.length / 4 * 3) < 6;   // brillo promedio casi cero
}

async function refreshCameraList() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  cameraList = devices.filter(d => d.kind === 'videoinput');
  console.log("Cámaras encontradas:", cameraList.map(d => d.label || d.deviceId));
  const sel = document.getElementById('cam-select');
  if (!sel) return;
  const current = camStream?.getVideoTracks()[0]?.getSettings().deviceId;
  sel.innerHTML = cameraList.map((d, i) =>
    `<option value="${d.deviceId}" ${d.deviceId === current ? 'selected' : ''}>${d.label || 'Cámara ' + (i + 1)}</option>`).join('');
}

async function chooseCamera(deviceId) {
  localStorage.setItem('kitt_cam_id', deviceId);
  stopCamera(false);
  await startCamera();
}

async function switchCamera() {
  if (cameraList.length < 2) {
    document.getElementById('cam-label').innerText = "SOLO HAY UNA CÁMARA";
    return;
  }
  const current = camStream?.getVideoTracks()[0]?.getSettings().deviceId;
  const idx = cameraList.findIndex(d => d.deviceId === current);
  const next = cameraList[(idx + 1) % cameraList.length];
  await chooseCamera(next.deviceId);
}


// ---------- Diálogo por voz para registrar un rostro nuevo ----------
let pendingFace = null;          // { stage: 'confirm' | 'name', samples: [...], time }
let unknownStreak = 0;
let lastUnknownDescriptor = null;
let lastNewFaceAsk = 0;
const ASK_AGAIN_MIN = 3;         // si dices que no, vuelve a preguntar después de 3 minutos

function normalizar(t) {
  return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[.,;:!¡?¿"]/g, ' ').replace(/\s+/g, ' ').trim();
}

const NAME_KEYS = ['como', 'llama', 'llamo', 'nombre', 'ponle', 'llamalo', 'llamala', 'llamale'];
const NAME_STOP = new Set(['si', 'no', 'claro', 'dale', 'ok', 'okay', 'bueno', 'kitt', 'kit', 'por', 'favor', 'de', 'del', 'el', 'la', 'los',
  'a', 'al', 'y', 'es', 'soy', 'mi', 'su', 'tu', 'esta', 'este', 'esa', 'ese', 'persona', 'cara', 'rostro', 'acompanante', 'copiloto',
  'guarda', 'guardalo', 'guardala', 'guardale', 'registra', 'registralo', 'registrala', 'registrale', 'recuerda', 'recuerdalo', 'recuerdala',
  'graba', 'grabalo', 'grabala', 'aprende', 'memoriza', 'se', 'que', 'pues', 'ya', 'ahora', 'con', 'en', 'lo', 'le', 'nombre', 'como', 'llama']);

function extraerNombre(texto) {
  const words = texto.replace(/[.,;:!¡?¿"«»]/g, ' ').split(/\s+/).filter(Boolean);
  const n = words.map(w => normalizar(w));
  let start = -1;
  n.forEach((w, i) => { if (NAME_KEYS.includes(w)) start = i + 1; });               // después de "como", "se llama"...
  if (start < 0) { const i = n.findIndex(w => w === 'es' || w === 'soy'); start = i >= 0 ? i + 1 : 0; }
  const out = [];
  for (let i = start; i < words.length && out.length < 2; i++) {
    if (NAME_STOP.has(n[i])) { if (out.length) break; else continue; }
    if (!/\p{L}/u.test(words[i])) continue;
    out.push(words[i]);
  }
  return out.map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ');
}

// ¿Es una orden directa de registrar una cara? ("guarda a esta persona como Ana", "ella se llama Ana")
function esOrdenRegistrar(t) {
  const verbo = /\b(registr|guard|memoriz|grab)\w*/.test(t);
  const objeto = /\b(cara|rostro|persona|acompanante|copiloto|pasajer\w*|el|ella|lo|la)\b|\b\w+(lo|la|le)\b|\bcomo\b/.test(t);
  if (verbo && objeto && /\b(cara|rostro|persona|acompanante|copiloto|pasajer\w*|como|nombre)\b/.test(t)) return true;
  if (unknownCount > 0 && /\b(el|ella|esta persona|mi acompanante|mi copiloto)\s+se\s+llama\b/.test(t)) return true;
  return false;
}

async function registrarPorVoz(name, samples) {
  if (!camStream) {
    kittReply("Encendiendo la cámara. Que mire hacia mí, por favor.");
    await startCamera();
    if (!camStream) { kittReply("No pude encender la cámara, David."); return; }
  }
  if (!samples || samples.length < 3) {
    document.getElementById('status').innerText = "CAPTURANDO ROSTRO...";
    samples = await captureFaceSamples(true);
  }
  if (samples.length < 2) {
    kittReply("No logré ver bien el rostro. Que mire a la cámara con algo de luz y me lo vuelves a pedir.");
    lastNewFaceAsk = 0;
    return;
  }
  saveFace(name, samples);
  kittReply(`Listo, guardé el rostro como ${name}. Encantado de conocerte, ${name}.`);
  apagarCamaraTrasRegistro();
}

// Después de registrar un rostro, la cámara se apaga sola.
// (Solo por ahora: la próxima vez que inicies KITT vuelve a encenderse para saludar a quien suba.)
function apagarCamaraTrasRegistro() {
  pendingFace = null;
  unknownStreak = 0;
  camSession = null;
  setTimeout(() => {
    stopCamera(false);
    document.getElementById('status').innerText = "CÁMARA APAGADA";
  }, 1500);
}

function kittReply(text) {
  document.getElementById('transcript').innerText = `KITT: "${text}"`;
  speak(text);
}

// Devuelve true si la frase era parte del registro (y no debe ir a Gemini)
async function handleFaceDialog(userText) {
  const t = normalizar(userText);

  // Orden directa en cualquier momento
  if (!pendingFace || pendingFace.stage === 'confirm') {
    if (esOrdenRegistrar(t)) {
      const name = extraerNombre(userText);
      const samples = pendingFace ? pendingFace.samples : null;
      if (!name) {
        pendingFace = { stage: 'name', samples: samples || [], time: Date.now() };
        kittReply("Claro. ¿Con qué nombre lo guardo?");
        return true;
      }
      pendingFace = null;
      await registrarPorVoz(name, samples);
      return true;
    }
  }

  if (!pendingFace) return false;
  if (Date.now() - pendingFace.time > 180000) { pendingFace = null; return false; }   // se venció

  if (pendingFace.stage === 'confirm') {
    if (/^(si|claro|dale|ok|okay|bueno|por favor|registralo|registrala|guardalo|guardala|hazlo|afirmativo|de acuerdo)\b/.test(t)) {
      // ¿Ya dijo el nombre? ("sí, se llama Ana")
      const name = /\b(como|llama|nombre|ponle)\b/.test(t) ? extraerNombre(userText) : '';
      if (name) { const sm = pendingFace.samples; pendingFace = null; await registrarPorVoz(name, sm); return true; }
      pendingFace.stage = 'name';
      pendingFace.time = Date.now();
      kittReply("Perfecto. ¿Cuál es su nombre?");
      return true;
    }
    if (/^(no|nunca|despues|luego|negativo|todavia no|ahora no)\b/.test(t)) {
      pendingFace = null;
      kittReply("Entendido, David. No lo registraré.");
      if (camSession) apagarCamaraTrasRegistro();
      return true;
    }
    pendingFace = null;          // habló de otra cosa: seguir la conversación normal
    return false;
  }

  if (pendingFace.stage === 'name') {
    if (/^(cancela|olvidalo|dejalo|no importa|ninguno)\b/.test(t)) { pendingFace = null; kittReply("Cancelado."); if (camSession) apagarCamaraTrasRegistro(); return true; }
    const name = extraerNombre(userText);
    if (!name) { pendingFace.time = Date.now(); kittReply("No entendí el nombre. ¿Me lo repites?"); return true; }
    const samples = pendingFace.samples;
    pendingFace = null;
    await registrarPorVoz(name, samples);
    return true;
  }
  return false;
}

// Conectar el diálogo con lo que escucha KITT (voz y texto)
const _processWithKittOriginal = processWithKitt;
processWithKitt = async function (userText) {
  if (await handleFaceDialog(userText)) return;
  if (typeof fichaCommand === 'function') {
    const fc = fichaCommand(userText);
    if (fc) {
      chatHistory.push({ role: "user", parts: [{ text: userText }] }, { role: "model", parts: [{ text: fc }] });
      kittReply(fc);
      return;
    }
  }
  const rr = respuestaRostros(normalizar(userText));
  if (rr) {
    chatHistory.push({ role: "user", parts: [{ text: userText }] }, { role: "model", parts: [{ text: rr }] });
    kittReply(rr);
    return;
  }
  return _processWithKittOriginal(userText);
};
