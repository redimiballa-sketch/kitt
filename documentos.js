// =====================================================================
//  K.I.T.T. - DOCUMENTOS Y MEMORIA MÁS CONFIABLE
//  * DOCUMENTO: David carga un PDF, una foto o un texto; KITT lo analiza,
//    le cuenta lo importante y después puede responder preguntas sobre él.
//  * Aviso en pantalla cada vez que KITT guarda una memoria.
//  * "KITT, olvida eso": borra la última memoria guardada.
// =====================================================================

let kittDoc = null;
try { kittDoc = JSON.parse(localStorage.getItem('kitt_doc')) || null; } catch (e) { kittDoc = null; }

// ---------- Aviso de memoria guardada ----------
let avisoMemoriaOff = false;
function avisoKitt(texto, ms = 5000) {
  let el = document.getElementById('kitt-aviso');
  if (!el) {
    el = document.createElement('div');
    el.id = 'kitt-aviso';
    el.style.cssText = 'position:fixed;left:50%;bottom:70px;transform:translateX(-50%);z-index:40;max-width:86vw;' +
      'background:rgba(20,0,0,.92);border:1px solid #ff2a2a;color:#ffb3ad;padding:8px 16px;font-size:14px;' +
      'letter-spacing:1px;text-align:center;transition:opacity .4s;pointer-events:none;';
    document.body.appendChild(el);
  }
  el.innerText = texto; el.style.opacity = '1';
  clearTimeout(el._t); el._t = setTimeout(() => { el.style.opacity = '0'; }, ms);
}
const _updateMemoryCountDoc = updateMemoryCount;
let memoriasAntes = memories.length;
updateMemoryCount = function () {
  _updateMemoryCountDoc();
  if (!avisoMemoriaOff && memories.length > memoriasAntes) {
    const ult = String(memories[memories.length - 1]).replace(/^[^:]*:\s*/, '');
    avisoKitt(`📝 ANOTADO: ${ult}  ·  di "KITT, olvida eso" si está mal`, 7000);
  }
  memoriasAntes = memories.length;
};

function olvidarUltimaMemoria() {
  if (!memories.length) return 'No hay memorias guardadas.';
  const quitada = memories.pop();
  localStorage.setItem('kitt_memories', JSON.stringify(memories));
  avisoMemoriaOff = true; updateMemoryCount(); avisoMemoriaOff = false;
  avisoKitt(`🗑 BORRADO: ${String(quitada).replace(/^[^:]*:\s*/, '')}`);
  return 'Borrada: ' + quitada;
}

// ---------- Analizar un documento ----------
const DOC_MAX_MB = 18;
function tipoDoc(file) {
  if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) return 'application/pdf';
  if (/^image\//.test(file.type)) return file.type;
  if (/^text\//.test(file.type) || /\.(txt|csv|md)$/i.test(file.name)) return 'text/plain';
  return null;
}

async function analizarDocumento(file) {
  if (!file) return;
  if (!API_KEY) { configApiKey(); return; }
  const mime = tipoDoc(file);
  if (!mime) { avisoKitt('Ese tipo de archivo no lo puedo leer. Usa PDF, foto o texto.'); return; }
  if (file.size > DOC_MAX_MB * 1024 * 1024) { avisoKitt(`El archivo es muy grande (máximo ${DOC_MAX_MB} MB).`); return; }
  avisoKitt(`📄 ANALIZANDO "${file.name}"...`, 60000);
  document.getElementById('status').innerText = 'ANALIZANDO DOCUMENTO...';

  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const pedido = `Eres K.I.T.T. y David te pasa este documento ("${file.name}"). Analízalo e interprétalo.
Responde SOLO un JSON con estas claves:
"resumen": 2 a 4 frases habladas, naturales, dirigidas a David, con lo más importante y tu interpretación (qué significa, qué debería tener en cuenta).
"notas": un resumen detallado del contenido (máximo 6000 caracteres) con TODOS los datos clave: nombres, fechas, cantidades, montos, medidas, conclusiones y lo que haga falta para responder preguntas después.
"titulo": un título corto del documento.`;
  try {
    let data = null, err = null;
    for (const model of (typeof modelosEnOrden === 'function' ? modelosEnOrden() : KITT_MODELS)) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${API_KEY}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mime, data: btoa(bin) } }, { text: pedido }] }],
          generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 4000 }
        })
      });
      const d = await r.json();
      if (r.ok && d.candidates) { data = d; break; }
      err = new Error(d.error?.message || r.status);
    }
    if (!data) throw err;
    const txt = (data.candidates[0].content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('');
    let j; try { j = JSON.parse(txt.replace(/^```json|```$/g, '').trim()); } catch (e) { j = { resumen: txt.slice(0, 600), notas: txt.slice(0, 6000) }; }
    kittDoc = { nombre: file.name, titulo: j.titulo || file.name, resumen: j.resumen || '', notas: String(j.notas || '').slice(0, 7000), fecha: new Date().toISOString() };
    try { localStorage.setItem('kitt_doc', JSON.stringify(kittDoc)); } catch (e) {}
    avisoKitt(`📄 LISTO: ${kittDoc.titulo}. Pregúntame lo que quieras sobre él.`, 8000);
    document.getElementById('transcript').innerText = `KITT: "${kittDoc.resumen}"`;
    // Contarlo en voz alta
    if (typeof live !== 'undefined' && live && live.ready && live.ws.readyState === 1) {
      live.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text:
        `Te paso el análisis del documento "${kittDoc.titulo}". Notas: ${kittDoc.notas}\n\nCuéntame en dos o tres frases lo más importante y qué significa.` }] }], turnComplete: true } }));
    } else {
      document.getElementById('status').innerText = 'EN ESPERA';
      speak(kittDoc.resumen);
    }
  } catch (e) {
    console.warn('Documento:', e);
    avisoKitt('No pude analizar el documento: ' + e.message, 8000);
    document.getElementById('status').innerText = 'EN ESPERA';
  }
}

function elegirDocumento() {
  let inp = document.getElementById('doc-file');
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file'; inp.id = 'doc-file'; inp.style.display = 'none';
    inp.accept = '.pdf,application/pdf,image/*,.txt,.csv,.md,text/plain';
    inp.onchange = () => { analizarDocumento(inp.files[0]); inp.value = ''; };
    document.body.appendChild(inp);
  }
  inp.click();
}

function infoDocumento() {
  if (!kittDoc) return '';
  return `\n\nDOCUMENTO QUE DAVID TE PASÓ ("${kittDoc.titulo}", archivo ${kittDoc.nombre}). Úsalo si te pregunta por él:\n${kittDoc.notas}`;
}

// El documento va dentro de lo que sabe KITT (modo normal y modo en vivo)
const _askGeminiDoc = askGemini;
askGemini = function (systemPrompt) {
  return _askGeminiDoc(systemPrompt + infoDocumento() +
    '\n\nPara noticias, precios, resultados o datos actuales usa la búsqueda de Google si la tienes; si no encuentras el dato, dilo.' +
    '\nSi David dice "olvida eso", responde que ya lo borraste.');
};
if (typeof liveSystemPrompt === 'function') {
  const _liveSystemPromptDoc = liveSystemPrompt;
  liveSystemPrompt = function () { return _liveSystemPromptDoc() + infoDocumento(); };
}

// ---------- Órdenes de voz (modo normal) ----------
const _processWithKittDoc = processWithKitt;
processWithKitt = async function (userText) {
  const t = String(userText || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let r = null;
  if (/\b(olvida|borra|elimina)\b.{0,15}\b(eso|lo ultimo|esa memoria|ultima memoria|lo que anotaste)\b/.test(t)) {
    r = memories.length ? 'Listo, David. Lo borré de mi memoria.' : 'No tengo nada que borrar, David.';
    olvidarUltimaMemoria();
  } else if (/\b(olvida|borra|cierra|quita)\b.{0,10}\bdocumento\b/.test(t)) {
    kittDoc = null; localStorage.removeItem('kitt_doc');
    r = 'Listo, David. Olvidé el documento.';
  } else if (/\b(abre|carga|sube|analiza|lee|leer)\b.{0,15}\b(documento|pdf|archivo)\b/.test(t)) {
    // el navegador solo deja abrir archivos con un toque: se muestra el botón
    if (typeof setSidePanels === 'function') setSidePanels(true);
    const b = document.getElementById('btn-doc');
    if (b) { b.scrollIntoView({ block: 'nearest' }); b.style.outline = '3px solid #ff2a2a'; setTimeout(() => { b.style.outline = ''; }, 8000); }
    avisoKitt('Toca el botón DOCUMENTO y elige el archivo', 8000);
    r = 'Toca el botón DOCUMENTO y elige el archivo, David. Yo lo analizo.';
  }
  if (r) {
    chatHistory.push({ role: 'user', parts: [{ text: userText }] }, { role: 'model', parts: [{ text: r }] });
    document.getElementById('transcript').innerText = `KITT: "${r}"`;
    speak(r);
    return;
  }
  return _processWithKittDoc(userText);
};

// ---------- Botón DOCUMENTO ----------
(function botonDocumento() {
  const controls = document.querySelector('.controls');
  if (!controls || document.getElementById('btn-doc')) return;
  const b = document.createElement('button');
  b.id = 'btn-doc'; b.innerText = 'DOCUMENTO';
  b.title = 'Cargar un PDF, foto o texto para que KITT lo analice';
  b.onclick = elegirDocumento;
  controls.appendChild(b);
})();
