// =====================================================================
//  K.I.T.T. - RESPALDO / RESTAURAR  +  APP INSTALABLE
//  Guarda toda la memoria de KITT (recuerdos, contactos, caras, fichas,
//  ajustes y API key) en un archivo, para pasarla a otro aparato.
// =====================================================================

// Cosas propias de cada aparato que NO se copian (micrófono y cámara elegidos)
const RESPALDO_EXCLUIR = ['kitt_cam_id', 'kitt_mic'];

function datosKitt() {
  const datos = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('kitt_') && !RESPALDO_EXCLUIR.includes(k)) datos[k] = localStorage.getItem(k);
  }
  return datos;
}

function contarDatos(d) {
  const n = k => { try { return (JSON.parse(d[k] || '[]') || []).length; } catch (e) { return 0; } };
  return { memorias: n('kitt_memories'), contactos: n('kitt_contacts'), caras: n('kitt_faces') };
}

function hacerRespaldo() {
  const datos = datosKitt();
  const c = contarDatos(datos);
  const archivo = { app: 'KITT', version: 1, fecha: new Date().toISOString(), datos };
  const blob = new Blob([JSON.stringify(archivo)], { type: 'application/json' });
  const f = new Date();
  const nombre = `kitt-respaldo-${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}.json`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return `Respaldo listo, David: ${c.memorias} memorias, ${c.contactos} contactos y ${c.caras} caras. Se descargó el archivo ${nombre}.`;
}

function restaurarRespaldo(file) {
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    let arch;
    try { arch = JSON.parse(rd.result); } catch (e) { arch = null; }
    if (!arch || arch.app !== 'KITT' || !arch.datos) {
      alert('Ese archivo no es un respaldo de KITT.');
      return;
    }
    const c = contarDatos(arch.datos);
    const fecha = new Date(arch.fecha).toLocaleString('es-EC');
    if (!confirm(`Restaurar el respaldo del ${fecha}?\n\n${c.memorias} memorias, ${c.contactos} contactos, ${c.caras} caras.\n\nLo que KITT tiene ahora en este aparato se reemplaza.`)) return;
    try {
      for (const [k, v] of Object.entries(arch.datos)) if (k.startsWith('kitt_')) localStorage.setItem(k, v);
    } catch (e) {
      alert('No se pudo guardar todo (memoria del navegador llena): ' + e.message);
      return;
    }
    sessionStorage.setItem('kitt_restaurado', JSON.stringify(c));
    location.reload();
  };
  rd.readAsText(file);
}

function elegirRespaldo() {
  let inp = document.getElementById('respaldo-file');
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file'; inp.id = 'respaldo-file'; inp.accept = '.json,application/json'; inp.style.display = 'none';
    inp.onchange = () => { restaurarRespaldo(inp.files[0]); inp.value = ''; };
    document.body.appendChild(inp);
  }
  inp.click();
}

// Botones RESPALDO y RESTAURAR junto a los demás
(function botonesRespaldo() {
  const controls = document.querySelector('.controls');
  if (!controls || document.getElementById('btn-respaldo')) return;
  const b1 = document.createElement('button');
  b1.id = 'btn-respaldo'; b1.innerText = 'RESPALDO';
  b1.title = 'Guardar toda la memoria de KITT en un archivo (incluye tu API key: no lo compartas)';
  b1.onclick = () => { const r = hacerRespaldo(); document.getElementById('transcript').innerText = `KITT: "${r}"`; };
  const b2 = document.createElement('button');
  b2.id = 'btn-restaurar'; b2.innerText = 'RESTAURAR';
  b2.title = 'Cargar un respaldo de KITT en este aparato';
  b2.onclick = elegirRespaldo;
  controls.appendChild(b1); controls.appendChild(b2);
})();

// Aviso después de restaurar
(function avisoRestaurado() {
  const r = sessionStorage.getItem('kitt_restaurado');
  if (!r) return;
  sessionStorage.removeItem('kitt_restaurado');
  try {
    const c = JSON.parse(r);
    document.getElementById('transcript').innerText =
      `KITT: "Memoria restaurada: ${c.memorias} memorias, ${c.contactos} contactos y ${c.caras} caras."`;
  } catch (e) {}
})();

// Órdenes de voz: "haz un respaldo" / "restaura la memoria"
const _processWithKittRespaldo = processWithKitt;
processWithKitt = async function (userText) {
  const t = String(userText || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let r = null;
  if (/\b(respaldo|respalda|backup|copia de seguridad)\b/.test(t) && !/\b(restaura|carga|recupera)\b/.test(t)) r = hacerRespaldo();
  else if (/\b(restaura|restaurar|recupera|carga)\b.*\b(respaldo|memoria|backup)\b/.test(t)) { elegirRespaldo(); r = 'Elige el archivo de respaldo, David.'; }
  if (r) {
    chatHistory.push({ role: "user", parts: [{ text: userText }] }, { role: "model", parts: [{ text: r }] });
    document.getElementById('transcript').innerText = `KITT: "${r}"`;
    speak(r);
    return;
  }
  return _processWithKittRespaldo(userText);
};

// ---------- App instalable (PWA) ----------
// Solo funciona desde internet (https), no al abrir el archivo en la PC.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
