// =====================================================================
//  K.I.T.T. - FICHAS DE OCUPANTES (estilo "KNIGHT RESEARCH")
//  Cada persona registrada tiene una ficha con su foto y lo que ELLA MISMA
//  le contó a KITT conversando. Todo se guarda solo en este aparato.
//  KITT no busca a nadie en internet: la ficha muestra únicamente lo que
//  la persona compartió.
// =====================================================================

// ---------- Preguntas para conocer al acompañante ----------
const PREGUNTAS_CONOCER = [
  { clave: /(trabaj|dedic|profesi|estudi|arquitect|ingenier|doctor|profesor|abogad|contador)/, p: n => `¿A qué te dedicas, ${n}?` },
  { clave: /(vive|vivo|ciudad|de riobamba|de quito|de guayaquil|de cuenca|de ambato|nacio|naci|es de )/, p: n => `¿De dónde eres, ${n}?` },
  { clave: /(musica|cancion|banda|artista|cantante|salsa|cumbia|rock|reggaeton|pop|bachata|balada|vallenato|merengue|jazz)/, p: n => `¿Qué música te gusta, ${n}?` },
  { clave: /(cumple|naci el|nacio el)/, p: n => `¿Cuándo es tu cumpleaños, ${n}?` },
  { clave: /(comida|plato|comer)/, p: n => `¿Cuál es tu comida favorita, ${n}?` }
];

function sinAcentos(t) { return String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

// Una pregunta sobre algo que todavía no sabemos (máximo una vez cada 6 horas por persona)
function preguntaParaConocer(f) {
  if (f.askedAt && Date.now() - f.askedAt < 6 * 3600000) return '';
  const sabido = sinAcentos((f.info || []).map(i => i.t).join(' '));
  const q = PREGUNTAS_CONOCER.find(x => !x.clave.test(sabido));
  return q ? q.p(f.name) : '';
}

// ---------- Guardar lo que cuentan: etiquetas [PERFIL: Nombre | dato] de Gemini ----------
function handleProfileTags(reply) {
  const re = /\[PERFIL:\s*([^|\]]+?)\s*\|\s*([^\]]+?)\s*\]/gi;
  let m, guardados = 0;
  while ((m = re.exec(reply))) {
    const nombre = m[1].trim(), dato = m[2].trim();
    const f = knownFaces.find(k => sinAcentos(k.name) === sinAcentos(nombre))
           || knownFaces.find(k => sinAcentos(k.name).split(' ')[0] === sinAcentos(nombre).split(' ')[0]);
    if (!f || !dato) continue;
    f.info = f.info || [];
    if (!f.info.some(i => sinAcentos(i.t) === sinAcentos(dato))) {
      f.info.push({ t: dato, d: Date.now() });
      if (f.info.length > 40) f.info.shift();
      guardados++;
    }
  }
  if (guardados) { storeFaces(); console.log(`[Fichas] ${guardados} dato(s) guardado(s)`); }
  return reply.replace(/\[PERFIL:[^\]]*\]/gi, '').trim();
}

// ---------- Comando: "búscame / muéstrame la información de Ana / del acompañante" ----------
function fichaCommand(text) {
  const t = sinAcentos(text);
  const pide = /\b(busca\w*|muestra\w*|ensena\w*|dame|abre|abreme|ver|quiero ver|saca\w*|despliega)\b.{0,30}\b(informacion|info|ficha|datos|archivo|perfil|expediente)\b/.test(t)
            || /\b(ficha|archivo|expediente|perfil) de\b/.test(t)
            || /\b(quien es|que sabes de)\b/.test(t)
            || (/\b(informacion|ficha|datos|archivo|perfil)\b/.test(t) && knownFaces.some(k => t.includes(sinAcentos(k.name).split(' ')[0])));
  if (!pide) return null;
  if (/\b(cierra|quita|oculta)\b/.test(t)) { closeFicha(); return "Archivo cerrado, David."; }

  // ¿Nombró a alguien?
  let f = knownFaces.find(k => t.includes(sinAcentos(k.name)))
       || knownFaces.find(k => new RegExp('\\b' + sinAcentos(k.name).split(' ')[0] + '\\b').test(t));
  // "del acompañante": el último reconocido en este viaje
  if (!f && /\b(acompanante|copiloto|pasajer\w*|el|ella|esta persona)\b/.test(t)) {
    const recientes = [...tripCompanions.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
    f = recientes.map(n => knownFaces.find(k => k.name === n)).find(Boolean);
  }
  // Pidió a alguien por nombre que no está registrado
  if (!f) {
    const m = t.match(/\b(?:ficha|informacion|info|datos|archivo|perfil|expediente|quien es|que sabes)\s+(?:de\s+|del\s+|sobre\s+)?([a-zñ]+)/);
    const NO_NOMBRE = /^(el|la|los|las|mi|mis|este|esta|ese|esa|acompanante|copiloto|pasajero|pasajera|registrado|registrada|ocupante|persona|el|que|ella|el)$/;
    if (m && !NO_NOMBRE.test(m[1])) {
      const n = m[1].charAt(0).toUpperCase() + m[1].slice(1);
      return `No tengo a ${n} registrado, David. Tengo a: ${knownFaces.map(k => k.name).join(', ') || 'nadie todavía'}.`;
    }
  }
  if (!f && knownFaces.length === 1) f = knownFaces[0];
  if (!f) {
    if (!knownFaces.length) return "No tengo a nadie registrado todavía, David.";
    if (/\b(quien es|que sabes de)\b/.test(t)) return null;      // pregunta general: que responda Gemini
    return `¿De quién quieres el archivo, David? Tengo a: ${knownFaces.map(k => k.name).join(', ')}.`;
  }
  showFicha(f);
  return resumenFicha(f);
}

function fechaCorta(ms) {
  return ms ? new Date(ms).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', year: 'numeric' }) : 'sin dato';
}

function resumenFicha(f) {
  const info = f.info || [];
  if (!info.length) return `Archivo de ${f.name}. Aún no me ha contado nada sobre sí ${/a$/i.test(f.name.split(' ')[0]) ? 'misma' : 'mismo'}.`;
  const datos = info.slice(-4).map(i => { const x = i.t.replace(/\.$/, ''); return x.charAt(0).toLowerCase() + x.slice(1); });
  const lista = datos.length > 1 ? datos.slice(0, -1).join(', ') + ' y ' + datos[datos.length - 1] : datos[0];
  return `Archivo de ${f.name}. Lo que me ha contado: ${lista}.`;
}

// ---------- Panel en pantalla ----------
function showFicha(f) {
  closeFicha();
  const info = f.info || [];
  const etiqueta = '[' + sinAcentos(f.name).toUpperCase().replace(/\s+/g, '_') + ']';
  const filas = [
    ['NOMBRE', f.name.toUpperCase()],
    ['REGISTRO', fechaCorta(f.created).toUpperCase()],
    ['ÚLTIMA VEZ A BORDO', fechaCorta(f.lastSeen).toUpperCase()],
    ['VECES A BORDO', String(f.seen || 1)],
    ['DATOS EN ARCHIVO', String(info.length)]
  ];
  const el = document.createElement('div');
  el.id = 'ficha';
  el.onclick = closeFicha;
  el.innerHTML = `
    <div class="kr-wrap">
      <div class="kr-top">ARCHIVO DE OCUPANTE</div>
      <div class="kr-brand"><span class="kr-slash">⟋</span>KNIGHT<b>RESEARCH</b></div>
      <div class="kr-frame">
        <div class="kr-photo">
          ${f.photo ? `<img src="${f.photo}" alt="">` : `<div class="kr-nophoto">SIN<br>IMAGEN</div>`}
          <div class="kr-scan"></div><div class="kr-grid"></div>
          <i class="c1"></i><i class="c2"></i><i class="c3"></i><i class="c4"></i>
        </div>
        <div class="kr-data">
          ${filas.map((r, i) => `<div class="kr-row" style="animation-delay:${0.15 + i * 0.12}s"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}
          <div class="kr-sub">DATOS PROPORCIONADOS POR EL OCUPANTE</div>
          <ul>${info.length
            ? info.slice(-8).reverse().map((d, i) => `<li style="animation-delay:${0.8 + i * 0.12}s">${escHtml(d.t)}</li>`).join('')
            : `<li class="kr-empty">SIN DATOS REGISTRADOS</li>`}</ul>
          <div class="kr-bars">${Array.from({ length: 7 }, (_, i) => `<i style="width:${30 + ((i * 37) % 60)}%;animation-delay:${i * 0.1}s"></i>`).join('')}</div>
        </div>
      </div>
      <div class="kr-name">${etiqueta}</div>
      <div class="kr-note">Guardado solo en este aparato · toca para cerrar</div>
    </div>`;
  document.body.appendChild(el);
  clearTimeout(showFicha._t);
  showFicha._t = setTimeout(closeFicha, 25000);
}

function closeFicha() {
  const el = document.getElementById('ficha');
  if (el) el.remove();
}

function escHtml(t) {
  return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Estilos del panel ----------
(function () {
  const css = `
  #ficha { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(ellipse at center, rgba(0,20,40,.88), rgba(0,0,0,.96)); animation: krFade .35s ease-out; cursor: pointer; }
  @keyframes krFade { from { opacity: 0; } to { opacity: 1; } }
  .kr-wrap { position: relative; width: min(760px, 94vw); font-family: 'Segoe UI', Arial, sans-serif; color: #8fd0ff; }
  .kr-top { color: #ff2a2a; font-family: 'Arial Black', Arial, sans-serif; font-size: clamp(16px, 3.4vw, 30px); letter-spacing: 3px;
    text-shadow: 0 0 10px #ff0000; margin-bottom: 6px; animation: krBlink 1.2s steps(2) 2; }
  @keyframes krBlink { 50% { opacity: .2; } }
  .kr-brand { font-size: clamp(13px, 2.4vw, 20px); letter-spacing: 4px; color: #cfe9ff; text-transform: uppercase; margin: 0 0 4px 8px;
    text-shadow: 0 0 8px #3fa9ff; }
  .kr-brand b { font-weight: 300; letter-spacing: 3px; }
  .kr-slash { color: #3fa9ff; margin-right: 6px; }
  .kr-frame { display: flex; gap: 18px; padding: 18px; position: relative;
    background: linear-gradient(135deg, rgba(10,40,80,.55), rgba(5,15,35,.75));
    clip-path: polygon(0 0, 92% 0, 100% 10%, 100% 100%, 8% 100%, 0 90%);
    box-shadow: inset 0 0 0 2px #3fa9ff, inset 0 0 30px rgba(63,169,255,.35); animation: krGrow .45s ease-out; }
  @keyframes krGrow { from { transform: scaleY(.05); } to { transform: scaleY(1); } }
  .kr-photo { position: relative; width: clamp(120px, 26vw, 200px); aspect-ratio: 9/11; flex: none; overflow: hidden;
    background: #04101f; box-shadow: 0 0 0 1px rgba(63,169,255,.5); }
  .kr-photo img { width: 100%; height: 100%; object-fit: cover;
    filter: grayscale(1) sepia(1) hue-rotate(170deg) saturate(3.2) brightness(.95) contrast(1.25); }
  .kr-nophoto { display: flex; align-items: center; justify-content: center; height: 100%; text-align: center; color: #3fa9ff; letter-spacing: 2px; }
  .kr-grid { position: absolute; inset: 0; background: repeating-linear-gradient(0deg, rgba(0,10,30,.35) 0 1px, transparent 1px 3px); pointer-events: none; }
  .kr-scan { position: absolute; left: 0; right: 0; height: 18%; background: linear-gradient(transparent, rgba(120,200,255,.55), transparent);
    animation: krScan 2.2s linear infinite; }
  @keyframes krScan { from { top: -20%; } to { top: 105%; } }
  .kr-photo i { position: absolute; width: 16px; height: 16px; border: 2px solid #8fd0ff; }
  .kr-photo .c1 { left: 4px; top: 4px; border-right: 0; border-bottom: 0; } .kr-photo .c2 { right: 4px; top: 4px; border-left: 0; border-bottom: 0; }
  .kr-photo .c3 { left: 4px; bottom: 4px; border-right: 0; border-top: 0; } .kr-photo .c4 { right: 4px; bottom: 4px; border-left: 0; border-top: 0; }
  .kr-data { flex: 1; min-width: 0; font-size: clamp(11px, 1.8vw, 14px); }
  .kr-row { display: flex; justify-content: space-between; gap: 10px; border-bottom: 1px solid rgba(63,169,255,.25); padding: 4px 0;
    opacity: 0; animation: krIn .3s ease-out forwards; }
  .kr-row span { color: #5aa7e6; letter-spacing: 1px; } .kr-row b { color: #e6f4ff; font-weight: 600; text-align: right; }
  @keyframes krIn { from { opacity: 0; transform: translateX(12px); } to { opacity: 1; transform: none; } }
  .kr-sub { margin: 10px 0 4px; color: #3fa9ff; letter-spacing: 2px; font-size: .85em; }
  .kr-data ul { list-style: none; margin: 0; padding: 0; max-height: 9.5em; overflow: hidden; }
  .kr-data li { padding: 2px 0 2px 14px; position: relative; color: #e6f4ff; opacity: 0; animation: krIn .3s ease-out forwards; }
  .kr-data li::before { content: '▸'; position: absolute; left: 0; color: #3fa9ff; }
  .kr-data li.kr-empty { color: #5aa7e6; }
  .kr-bars { margin-top: 10px; display: flex; flex-direction: column; gap: 3px; }
  .kr-bars i { display: block; height: 3px; background: linear-gradient(90deg, #3fa9ff, transparent); animation: krBar 1.6s ease-in-out infinite alternate; }
  @keyframes krBar { from { opacity: .35; } to { opacity: 1; } }
  .kr-name { margin-top: 8px; font-size: clamp(18px, 3.6vw, 30px); letter-spacing: 2px; color: #9fd6ff; text-shadow: 0 0 10px #3fa9ff;
    font-family: 'Arial Black', Arial, sans-serif; }
  .kr-note { margin-top: 4px; font-size: 11px; color: #5a7c99; }
  @media (max-width: 520px) { .kr-frame { flex-direction: column; align-items: center; } .kr-data { width: 100%; } }`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
})();
