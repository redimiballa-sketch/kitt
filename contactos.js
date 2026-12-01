// =====================================================================
//  K.I.T.T. - CONTACTOS Y WHATSAPP
//  Lista de contactos propia de KITT (guardada solo en este aparato).
//  Se llena: eligiendo contactos del teléfono (Android/Chrome), importando
//  un archivo .vcf (PC), escribiéndolos o dictándolos.
//  WhatsApp no permite que otra app envíe mensajes sola: KITT deja el
//  mensaje escrito y David solo toca "enviar".
// =====================================================================

let kittContacts = [];
try { kittContacts = JSON.parse(localStorage.getItem('kitt_contacts')) || []; } catch (e) { kittContacts = []; }

function saveContacts() {
  kittContacts.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  try { localStorage.setItem('kitt_contacts', JSON.stringify(kittContacts)); } catch (e) {}
  renderContacts();
}

function normTxt(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim(); }

// Número en formato internacional para WhatsApp (Ecuador por defecto: 099... -> 59399...)
function normPhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d.slice(1);
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0') && d.length === 10) return '593' + d.slice(1);   // celular Ecuador
  if (d.startsWith('0') && d.length === 9) return '593' + d.slice(1);    // fijo Ecuador
  if (d.length === 9 && d.startsWith('9')) return '593' + d;
  return d;
}

function addContact(name, phone) {
  name = String(name || '').trim(); phone = String(phone || '').trim();
  if (!name || phone.replace(/\D/g, '').length < 7) return false;
  const ex = kittContacts.find(c => normTxt(c.name) === normTxt(name));
  if (ex) ex.phone = phone; else kittContacts.push({ name, phone });
  return true;
}

// Busca por nombre; también acepta un número directo.
// Ignora nombres vacíos (emojis, letras raras) para no confundirse de contacto.
function matchContacts(q) {
  const t = normTxt(q);
  if (!t) return [];
  const lista = kittContacts.filter(c => normTxt(c.name).length >= 2);
  const pasos = [
    c => normTxt(c.name) === t,
    c => normTxt(c.name).startsWith(t + ' '),
    c => (' ' + normTxt(c.name) + ' ').includes(' ' + t + ' '),
    c => t.length >= 3 && normTxt(c.name).startsWith(t),
    c => normTxt(c.name).length >= 3 && (' ' + t + ' ').includes(' ' + normTxt(c.name) + ' ')
  ];
  for (const p of pasos) { const r = lista.filter(p); if (r.length) return r; }
  return [];
}
function findContact(q) {
  if (/^\+?[\d\s-]{7,}$/.test(String(q).trim())) return { name: String(q).trim(), phone: String(q).trim() };
  const r = matchContacts(q);
  return r.length === 1 ? r[0] : null;
}
function ultimos(p) { return String(p).replace(/\D/g, '').slice(-4); }

// Para Gemini: solo los nombres (los números no hace falta mandarlos)
function contactsInfo() {
  if (!kittContacts.length) return "CONTACTOS DE KITT: ninguno guardado todavía (David puede decir 'guarda el número de Ana: 099...' o tocar CONTACTOS).";
  return `CONTACTOS DE KITT (${kittContacts.length}): ${kittContacts.map(c => c.name).join(', ')}.`;
}

// ---------- WhatsApp ----------
function whatsappAction(tipo, valor) {
  const partes = valor.split('|');
  const quien = (partes[0] || '').trim();
  const texto = partes.slice(1).join('|').trim();
  const varios = /^\+?[\d\s-]{7,}$/.test(quien) ? [] : matchContacts(quien);
  if (varios.length > 1) { announce(`Tengo varios ${quien}: ${varios.slice(0, 4).map(x => x.name).join(', ')}. ¿A cuál le escribo, David?`); return; }
  const c = findContact(quien);
  if (!c) { announce(`No tengo a ${quien} en mis contactos, David. Dime su número y lo guardo.`); return; }
  const num = normPhone(c.phone);
  let url = `https://wa.me/${num}`;
  if (tipo === 'WHATSAPP' && texto) url += `?text=${encodeURIComponent(texto)}`;
  const etiqueta = (tipo === 'VIDEOLLAMADA' ? `WHATSAPP 📹 ${c.name}` : `WHATSAPP: ${c.name}`) + ` (…${ultimos(c.phone)})`;
  showActionButton({ url, label: etiqueta });
  if (tipo === 'VIDEOLLAMADA' && typeof speedFresh === 'function' && speedFresh() && gps.speedKmh > 10)
    announce("David, vamos en movimiento. Te recomiendo que la videollamada la tome el copiloto o detenernos primero.");
}

// ---------- Órdenes de voz locales ----------
// "guarda el número de mamá: 0991234567" / "agrega a Juan Pérez 0987654321" / "borra el contacto Juan"
function contactCommand(text) {
  const t = normTxt(text);
  const digits = String(text).replace(/[^\d+]/g, '');
  if (/\b(guarda|guardar|agrega|agregar|anade|registra|apunta|anota)\b/.test(t) && digits.replace(/\D/g, '').length >= 7) {
    // nombre = lo que está entre "de/a/contacto" y el número
    let m = String(text).replace(/[\d+\-\s()]{7,}/g, ' ').normalize('NFC');
    m = m.replace(/^\s*(oye\s+)?(k|c|qu)i(t|tt|d|ss|te)s?[,\s]+/i, '')
         .replace(/\b(guarda|guardar|agrega|agregar|añade|anade|registra|apunta|anota)\b/gi, '')
         .replace(/(?<!\p{L})(el|en|mis|los|tus)?\s*(n[uú]mero|tel[eé]fono|celular|contactos|contacto)(?!\p{L})/giu, '')
         .replace(/(?<!\p{L})(de|del|a|para|como|mi|mis)(?!\p{L})/giu, (w) => /^mis?$/i.test(w) ? w : ' ').replace(/[:,.;]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!m) return "¿A nombre de quién guardo ese número, David?";
    const nombre = m.split(' ').slice(0, 3).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    addContact(nombre, digits);
    saveContacts();
    return `Listo, David. Guardé a ${nombre} en mis contactos.`;
  }
  if (/\b(borra|elimina|quita)\b.*\bcontacto\b/.test(t)) {
    const q = t.replace(/.*\bcontacto\b\s*(de\s+)?/, '');
    const c = findContact(q);
    if (!c) return `No encontré a ${q} en mis contactos, David.`;
    kittContacts = kittContacts.filter(x => x !== c); saveContacts();
    return `Borré a ${c.name} de mis contactos.`;
  }
  if (/\b(abre|muestra|ensena|ver)\b.*\bcontactos\b/.test(t) || /^contactos$/.test(t)) {
    toggleContactsModal(true);
    return kittContacts.length ? `Aquí están tus ${kittContacts.length} contactos, David.` : "Aún no tengo contactos, David. Puedes elegirlos de tu teléfono con el botón de la ventana.";
  }
  if (/\bcuantos contactos\b/.test(t)) return `Tengo ${kittContacts.length} contactos guardados, David.`;
  return null;
}

// Conectar con lo que escucha KITT
const _processWithKittContactos = processWithKitt;
processWithKitt = async function (userText) {
  const r = contactCommand(userText);
  if (r) {
    chatHistory.push({ role: "user", parts: [{ text: userText }] }, { role: "model", parts: [{ text: r }] });
    document.getElementById('transcript').innerText = `KITT: "${r}"`;
    speak(r);
    return;
  }
  return _processWithKittContactos(userText);
};

// ---------- Importar del teléfono (Android + Chrome) ----------
async function pickPhoneContacts() {
  const msg = document.getElementById('ct-msg');
  if (!('contacts' in navigator) || !navigator.contacts.select) {
    msg.innerText = "Este navegador no permite abrir la agenda (funciona en Chrome de Android). En la PC usa 'IMPORTAR .VCF'.";
    return;
  }
  try {
    const lista = await navigator.contacts.select(['name', 'tel'], { multiple: true });
    let n = 0;
    for (const c of lista) {
      const nombre = (c.name && c.name[0]) || '';
      const tel = (c.tel && c.tel[0]) || '';
      if (addContact(nombre, tel)) n++;
    }
    saveContacts();
    msg.innerText = `✔ ${n} contacto(s) agregado(s).`;
  } catch (e) { msg.innerText = "No se pudo abrir la agenda: " + e.message; }
}

// ---------- Importar archivo .vcf (Google Contactos / iPhone / Outlook) ----------
function importVcf(file) {
  const msg = document.getElementById('ct-msg');
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    const texto = String(rd.result).replace(/\r?\n[ \t]/g, '');     // líneas dobladas
    let n = 0;
    for (const tarjeta of texto.split(/BEGIN:VCARD/i).slice(1)) {
      const fn = (tarjeta.match(/^FN[^:\n]*:(.*)$/mi) || [])[1];
      const ns = (tarjeta.match(/^N[^:\n]*:(.*)$/mi) || [])[1];
      const tels = [...tarjeta.matchAll(/^TEL([^:\n]*):(.*)$/gmi)];
      const cel = tels.find(x => /cell|mobile|celular/i.test(x[1])) || tels[0];
      let nombre = (fn || (ns ? ns.split(';').filter(Boolean).reverse().join(' ') : '')).trim();
      nombre = nombre.replace(/\\,/g, ',').replace(/\\;/g, ';');
      if (cel && addContact(nombre, cel[2].trim())) n++;
    }
    saveContacts();
    msg.innerText = `✔ ${n} contacto(s) importado(s) del archivo.`;
  };
  rd.readAsText(file);
}

// ---------- Ventana de contactos ----------
function buildContactsModal() {
  if (document.getElementById('contacts-box')) return;
  const box = document.createElement('div');
  box.id = 'contacts-box';
  box.innerHTML = `
    <h3>CONTACTOS DE K.I.T.T.</h3>
    <p class="note">Se guardan solo en este aparato. Di por ejemplo: "KITT, mándale a mamá que llego en 10 minutos".</p>
    <p>
      <button onclick="pickPhoneContacts()">ELEGIR DEL TELÉFONO</button>
      <button onclick="document.getElementById('ct-file').click()">IMPORTAR .VCF</button>
      <input type="file" id="ct-file" accept=".vcf,text/vcard,text/x-vcard" style="display:none" onchange="importVcf(this.files[0]); this.value=''">
    </p>
    <p class="ct-add">
      <input id="ct-name" placeholder="Nombre">
      <input id="ct-phone" placeholder="Número (ej. 0991234567)" inputmode="tel">
      <button onclick="if(addContact(document.getElementById('ct-name').value, document.getElementById('ct-phone').value)){saveContacts();document.getElementById('ct-name').value='';document.getElementById('ct-phone').value='';}">AGREGAR</button>
    </p>
    <p id="ct-msg" class="note"></p>
    <input id="ct-search" placeholder="Buscar..." oninput="renderContacts()">
    <ul id="ct-list"></ul>
    <button onclick="toggleContactsModal(false)">CERRAR</button>`;
  document.body.appendChild(box);
  const st = document.createElement('style');
  st.textContent = `
    #contacts-box { display: none; position: fixed; top: 6%; left: 8%; width: 84%; max-height: 88%; overflow-y: auto; z-index: 21;
      background: #0d0000; border: 2px solid #ff2a2a; padding: 20px; box-sizing: border-box; }
    #contacts-box .note { color: #aaa; font-size: 13px; }
    #contacts-box input { background: #110000; color: #ff6666; border: 1px solid #ff2a2a; padding: 10px; font-family: inherit; font-size: 15px; margin: 4px 4px 4px 0; }
    #contacts-box #ct-search { width: 100%; box-sizing: border-box; }
    #contacts-box ul { list-style: none; padding: 0; }
    #contacts-box li { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid #330000; }
    #contacts-box li span { color: #ff8888; } #contacts-box li small { color: #888; }`;
  document.head.appendChild(st);
  const controls = document.querySelector('.controls');
  if (controls && !document.getElementById('btn-contacts')) {
    const b = document.createElement('button');
    b.id = 'btn-contacts'; b.innerText = 'CONTACTOS';
    b.onclick = () => toggleContactsModal();
    controls.appendChild(b);
  }
}

function toggleContactsModal(force) {
  buildContactsModal();
  const box = document.getElementById('contacts-box');
  const show = typeof force === 'boolean' ? force : box.style.display !== 'block';
  box.style.display = show ? 'block' : 'none';
  if (show) renderContacts();
}

function renderContacts() {
  const ul = document.getElementById('ct-list');
  if (!ul) return;
  const q = normTxt((document.getElementById('ct-search') || {}).value);
  const lista = kittContacts.map((c, i) => ({ c, i })).filter(x => !q || normTxt(x.c.name).includes(q));
  ul.innerHTML = lista.length
    ? lista.map(({ c, i }) => `<li><span>${escContact(c.name)} <small>${escContact(c.phone)}</small></span>
        <span><button class="mini" onclick="window.open('https://wa.me/${normPhone(c.phone)}','_blank')">WHATSAPP</button>
        <button class="mini" onclick="kittContacts.splice(${i},1);saveContacts()">BORRAR</button></span></li>`).join('')
    : '<li><small>Sin contactos.</small></li>';
}

function escContact(t) {
  return String(t).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

buildContactsModal();
