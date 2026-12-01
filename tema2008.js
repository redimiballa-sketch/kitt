// =====================================================================
//  K.I.T.T. - ESTILO 2008 (esfera de voz + tablero rojo)
//  Selector CLÁSICO / 2008. La esfera se mueve con la voz real:
//  usa el mismo nivel que ya mueve las luces rojas (setColumnLeds).
// =====================================================================

let kittTheme = localStorage.getItem('kitt_theme') || '2008';
let orbTarget = 0;      // nivel que llega de la voz (0..10)
let orbLevel = 0;       // nivel suavizado
let orbT = 0;

// Escuchar el nivel de la voz sin tocar el resto del programa
const _setColumnLeds2008 = setColumnLeds;
setColumnLeds = function (colIndex, level) {
  if (colIndex === 1) orbTarget = level;
  return _setColumnLeds2008(colIndex, level);
};

function buildOrb() {
  if (document.getElementById('kitt-orb')) return;
  const NS = 'http://www.w3.org/2000/svg';
  const wrap = document.createElement('div');
  wrap.id = 'kitt-orb';
  wrap.title = 'Tocar para hablar con KITT';
  wrap.onclick = () => { if (typeof toggleConversation === 'function') toggleConversation(); };
  wrap.innerHTML = `
    <svg viewBox="0 0 560 240" aria-label="Voz de KITT">
      <defs>
        <linearGradient id="orb-metal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f4f6f8"/>
          <stop offset="45%" stop-color="#d4d8dc"/>
          <stop offset="55%" stop-color="#bfc4c9"/>
          <stop offset="100%" stop-color="#e6e9ec"/>
        </linearGradient>
        <pattern id="orb-grill" width="7" height="7" patternUnits="userSpaceOnUse">
          <rect width="7" height="7" fill="#101010"/>
          <circle cx="3.5" cy="3.5" r="1.6" fill="#2e2e2e"/>
        </pattern>
        <radialGradient id="orb-esf" cx="38%" cy="30%" r="72%">
          <stop offset="0%" stop-color="#4459b8"/>
          <stop offset="40%" stop-color="#16206a"/>
          <stop offset="78%" stop-color="#070a26"/>
          <stop offset="100%" stop-color="#020208"/>
        </radialGradient>
        <radialGradient id="orb-dot" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffd0c8"/>
          <stop offset="35%" stop-color="#ff3a22"/>
          <stop offset="100%" stop-color="#b00a00"/>
        </radialGradient>
        <filter id="orb-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <clipPath id="orb-clip"><circle cx="160" cy="120" r="104"/></clipPath>
      </defs>
      <g id="orb-housing">
        <rect x="6" y="6" width="548" height="228" rx="40" fill="#1a1a1a"/>
        <rect x="12" y="12" width="536" height="216" rx="36" fill="url(#orb-metal)" stroke="#8a9096" stroke-width="2"/>
        <g class="orb-menu" style="cursor:pointer">
          <rect x="52" y="58" width="112" height="124" rx="22" fill="url(#orb-grill)" stroke="#5a5f64" stroke-width="2"/>
          <text x="108" y="125" text-anchor="middle" font-size="15" letter-spacing="4" fill="#7a1a14" opacity=".55" font-family="Courier New, monospace">MENÚ</text>
        </g>
        <g class="orb-menu" style="cursor:pointer">
          <rect x="396" y="58" width="112" height="124" rx="22" fill="url(#orb-grill)" stroke="#5a5f64" stroke-width="2"/>
          <text x="452" y="125" text-anchor="middle" font-size="15" letter-spacing="4" fill="#7a1a14" opacity=".55" font-family="Courier New, monospace">MENÚ</text>
        </g>
      </g>
      <circle cx="280" cy="120" r="109" fill="#0b0b0b" stroke="#2a2a2a" stroke-width="2"/>
      <circle cx="280" cy="120" r="104" fill="url(#orb-esf)"/>
      <foreignObject x="176" y="16" width="208" height="208">
        <canvas id="orb-plasma" width="256" height="256" style="width:208px;height:208px;display:block;border-radius:50%"></canvas>
      </foreignObject>
      <g transform="translate(120 0)">
        <g clip-path="url(#orb-clip)">
          <g id="orb-spec" fill="#ff2a1a" filter="url(#orb-glow)"></g>
          <rect id="orb-line" x="112" y="119" width="150" height="2" fill="#ff2a1a" opacity=".5"/>
          <circle id="orb-dotc" cx="100" cy="120" r="13" fill="url(#orb-dot)" filter="url(#orb-glow)"/>
          <ellipse cx="126" cy="58" rx="56" ry="18" fill="#ffffff" opacity=".08"/>
        </g>
      </g>
    </svg>
    <div id="orb-label">VOICE PATTERN</div>`;
  // las rejillas negras abren / cierran los botones (no activan el micrófono)
  wrap.querySelectorAll('.orb-menu').forEach(g => g.addEventListener('click', e => {
    e.stopPropagation();
    if (typeof toggleSidePanels === 'function') toggleSidePanels();
  }));
  const spec = wrap.querySelector('#orb-spec');
  for (let i = 0; i < 26; i++) {
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', 122 + i * 5.4); r.setAttribute('width', 3.2); r.setAttribute('rx', 1.5);
    r.setAttribute('y', 119); r.setAttribute('height', 2);
    spec.appendChild(r);
  }
  const center = document.querySelector('.center-panel');
  const mod = document.getElementById('modulator');
  center.insertBefore(wrap, mod);
  requestAnimationFrame(animateOrb);
}

// ---------- Plasma animado dentro de la esfera ----------
// Rayos eléctricos azules que salen del centro; con la voz brillan más.
const plasmaRays = Array.from({ length: 18 }, (_, i) => ({
  a: (i / 18) * Math.PI * 2 + Math.random() * 0.4,
  v: (Math.random() - 0.5) * 0.012,
  f: Math.random() * 100,
  len: 0.85 + Math.random() * 0.15
}));
function drawPlasma(amp) {
  const cv = document.getElementById('orb-plasma');
  if (!cv || !cv.offsetParent && !cv.getClientRects().length) return;
  const g = cv.getContext('2d'), W = cv.width, C = W / 2, R = W / 2;
  g.globalCompositeOperation = 'source-over';
  const bg = g.createRadialGradient(C, C, 0, C, C, R);
  bg.addColorStop(0, '#0b2a6e'); bg.addColorStop(0.55, '#06123a'); bg.addColorStop(1, '#010208');
  g.fillStyle = bg; g.fillRect(0, 0, W, W);
  g.globalCompositeOperation = 'lighter';
  const brillo = 0.75 + 0.6 * amp;
  // red de rayos finos en el borde
  for (let k = 0; k < 12; k++) {
    const a0 = k * 0.53 + orbT * 0.05 + Math.sin(orbT * 0.13 + k) * 0.4;
    g.beginPath();
    for (let j = 0; j <= 24; j++) {
      const a = a0 + j * 0.045;
      const r = R * (0.9 + 0.035 * Math.sin(j * 0.55 + orbT * 0.9 + k * 3) + 0.012 * Math.sin(j * 2.3 - orbT * 1.7));
      const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r;
      j ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = `rgba(60,140,255,${0.12 * brillo})`; g.lineWidth = 5; g.stroke();
    g.strokeStyle = `rgba(120,190,255,${0.35 * brillo})`; g.lineWidth = 1.2; g.stroke();
  }
  // rayos del centro al borde
  for (const ray of plasmaRays) {
    ray.a += ray.v + Math.sin(orbT * 0.05 + ray.f) * 0.004;
    const pts = [];
    const largo = R * ray.len * (0.92 + 0.08 * Math.sin(orbT * 0.4 + ray.f));
    for (let i = 0; i <= 28; i++) {
      const u = i / 28;
      const off = (Math.sin(u * 9 + orbT * 1.3 + ray.f) * 0.5 + Math.sin(u * 23 - orbT * 2.1 + ray.f * 2) * 0.25) * u * R * 0.11 * (1 + amp * 0.8);
      const ang = ray.a + Math.sin(u * 3 + ray.f) * 0.15;
      pts.push([C + Math.cos(ang) * u * largo - Math.sin(ang) * off, C + Math.sin(ang) * u * largo + Math.cos(ang) * off]);
    }
    const capas = [[10, 0.035], [4, 0.1], [1, 0.65]];
    for (const [w, al] of capas) {
      g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
      g.strokeStyle = `rgba(${w < 2 ? '190,230,255' : '70,150,255'},${al * brillo})`;
      g.lineWidth = w; g.lineJoin = 'round'; g.stroke();
    }
    // una rama pequeña
    const b = pts[17];
    g.beginPath(); g.moveTo(b[0], b[1]);
    const ba = ray.a + 0.6 * Math.sin(ray.f), bl = R * 0.25;
    g.lineTo(b[0] + Math.cos(ba) * bl * 0.5 + Math.sin(orbT + ray.f) * 4, b[1] + Math.sin(ba) * bl * 0.5);
    g.lineTo(b[0] + Math.cos(ba) * bl, b[1] + Math.sin(ba) * bl);
    g.strokeStyle = `rgba(120,190,255,${0.3 * brillo})`; g.lineWidth = 1; g.stroke();
  }
  // núcleo brillante
  const nr = R * (0.4 + 0.08 * Math.sin(orbT * 0.8) + 0.12 * amp);
  const core = g.createRadialGradient(C, C, 0, C, C, nr);
  core.addColorStop(0, `rgba(255,255,255,${0.95})`);
  core.addColorStop(0.25, `rgba(170,220,255,${0.7 * brillo})`);
  core.addColorStop(0.6, `rgba(60,130,255,${0.25 * brillo})`);
  core.addColorStop(1, 'rgba(20,60,200,0)');
  g.fillStyle = core; g.beginPath(); g.arc(C, C, nr, 0, Math.PI * 2); g.fill();
  // sombra del borde para que parezca esfera
  g.globalCompositeOperation = 'source-over';
  const vig = g.createRadialGradient(C, C, R * 0.7, C, C, R);
  vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = vig; g.fillRect(0, 0, W, W);
}

function animateOrb() {
  requestAnimationFrame(animateOrb);
  if (kittTheme !== '2008') return;
  orbT += 0.12;
  // sube rápido, baja más suave (como un vúmetro)
  orbLevel += (orbTarget - orbLevel) * (orbTarget > orbLevel ? 0.5 : 0.18);
  const amp = Math.min(1, orbLevel / 8);
  drawPlasma(amp);
  const bars = document.querySelectorAll('#orb-spec rect');
  const N = bars.length;
  bars.forEach((r, i) => {
    const caida = Math.pow(1 - i / N, 1.3);
    const ruido = 0.35 + 0.65 * Math.abs(Math.sin(orbT * 2.1 + i * 0.9) * Math.cos(orbT * 0.7 + i * 0.31));
    const h = Math.max(2, 78 * amp * caida * ruido);
    r.setAttribute('y', (120 - h / 2).toFixed(1));
    r.setAttribute('height', h.toFixed(1));
  });
  const dot = document.getElementById('orb-dotc');
  if (dot) {
    const escuchando = typeof isListening !== 'undefined' && isListening && amp < 0.05;
    const base = escuchando ? 12 + 2.5 * Math.sin(orbT * 1.6) : 12 + 1.2 * Math.sin(orbT * 0.35);
    dot.setAttribute('r', (base + 6 * amp).toFixed(1));
  }
  const line = document.getElementById('orb-line');
  if (line) line.setAttribute('opacity', (0.35 + 0.5 * amp).toFixed(2));
  const lbl = document.getElementById('orb-label');
  if (lbl) {
    const t = amp > 0.05 ? 'VOICE PATTERN' : (typeof isListening !== 'undefined' && isListening ? 'ESCUCHANDO' : 'EN ESPERA');
    if (lbl.textContent !== t) lbl.textContent = t;
  }
}

function injectTheme2008Css() {
  if (document.getElementById('css-2008')) return;
  const st = document.createElement('style');
  st.id = 'css-2008';
  st.textContent = `
  #kitt-orb { display: none; flex-direction: column; align-items: center; cursor: pointer; }
  body.t2008 #kitt-orb { display: flex; }
  body.t2008 #modulator { display: none !important; }
  body.t2008 .center-panel.map-open #kitt-orb { display: none; }
  #kitt-orb svg { width: min(420px, 42vw); height: auto; display: block; }
  #orb-label { font-size: 12px; letter-spacing: 4px; color: #ff6a60; margin-top: 4px; }

  body.t2008 {
    background-color: #030000;
    background-image: linear-gradient(rgba(255,40,30,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255,40,30,.07) 1px, transparent 1px);
    background-size: 28px 28px;
  }
  body.t2008 .header { border-bottom: 1px solid #5a0000; align-items: center; }
  body.t2008 .header > div {
    background: #ff2a2a; color: #1a0000; padding: 4px 18px; font-weight: bold; letter-spacing: 1px;
    clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%);
  }
  body.t2008 .header > div:nth-child(even) { background: #f2f2f2; color: #5a0000; }
  body.t2008 #clock-info, body.t2008 #gps-info, body.t2008 #mem-count { color: inherit; }
  body.t2008 .header > div:nth-child(odd) #x, body.t2008 #gps-info { color: #1a0000; }
  body.t2008 #clock-info { color: #5a0000; }
  body.t2008 #gps-info { max-width: 40vw; }

  body.t2008 .side-panel {
    border: 1px solid #ff2a2a; border-radius: 0; background: rgba(20,0,0,.75);
    clip-path: polygon(0 18px, 18px 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%);
  }
  body.t2008 .side-panel.left { border-right: 1px solid #ff2a2a; }
  body.t2008 .side-panel.right { border-left: 1px solid #ff2a2a; }
  body.t2008 button.sq, body.t2008 button.sq.yellow, body.t2008 button.sq.red {
    width: 84px; background: #120000; color: #ff4a3a; border: 1px solid #a01010; outline: none; border-radius: 0;
    clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%);
  }
  body.t2008 .side-panel.right button.sq { clip-path: polygon(10px 0, 100% 0, 100% 100%, 0 100%, 0 10px); }
  body.t2008 button.sq.on { background: #ff2a2a; color: #1a0000; box-shadow: none; }
  body.t2008 button.sq.off { filter: none; color: #6a1a1a; border-color: #3a0000; }
  body.t2008 button.mode { background: #120000; color: #a03030; border: 1px solid #5a0000; clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
  body.t2008 button.mode.on { background: #ff2a2a; color: #1a0000; box-shadow: none; }
  body.t2008 .mode-ind div { background: #2a0000; width: 10px; }
  body.t2008 .mode-ind div.on { background: #ff2a2a; box-shadow: 0 0 8px #ff2a2a; }

  body.t2008 #status { color: #ff3b30; letter-spacing: 3px; }
  body.t2008 #transcript { color: #ffb3ad; font-family: Arial, Helvetica, sans-serif; font-size: 16px; }
  body.t2008 .controls button, body.t2008 #ear-box button, body.t2008 #memory-box button, body.t2008 #faces-box button, body.t2008 #contacts-box button {
    background: #120000; border: 1px solid #ff2a2a; border-radius: 0;
    clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
  }
  body.t2008 .controls button:active { background: #ff2a2a; color: #000; }
  body.t2008 #memory-box, body.t2008 #faces-box, body.t2008 #ear-box, body.t2008 #contacts-box {
    border: 1px solid #ff2a2a; background: rgba(10,0,0,.96);
    clip-path: polygon(0 24px, 24px 0, 100% 0, 100% calc(100% - 24px), calc(100% - 24px) 100%, 0 100%);
  }
  body.t2008 #text-input { clip-path: polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%); padding: 10px 18px !important; }
  body.t2008 #nav-panel { border: 1px solid #ff2a2a; clip-path: polygon(0 16px, 16px 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%); }
  .side-tab { display: none; }
  body.t2008 .side-tab {
    display: flex; align-items: center; justify-content: center; align-self: center;
    width: 34px; height: 170px; padding: 0; font-size: 12px; letter-spacing: 3px;
    writing-mode: vertical-rl; background: #120000; color: #ff4a3a; border: 1px solid #ff2a2a; border-radius: 0;
  }
  body.t2008 .side-tab.left  { clip-path: polygon(0 0, 100% 12px, 100% calc(100% - 12px), 0 100%); }
  body.t2008 .side-tab.right { clip-path: polygon(0 12px, 100% 0, 100% 100%, 0 calc(100% - 12px)); }
  body.t2008 .side-tab:active { background: #ff2a2a; color: #1a0000; }
  body.t2008 .dash.closed .side-panel { display: none; }
  body.t2008 .dash.closed #kitt-orb svg { width: min(760px, calc(100vw - 140px)); }
  body.t2008.minimo .header, body.t2008.minimo .modes, body.t2008.minimo .controls, body.t2008.minimo #text-input { display: none !important; }
  body.t2008.minimo { justify-content: center; gap: 18px; }
  body.t2008.minimo #orb-label { display: none; }
  body.t2008.minimo .side-tab { display: none; }
  #btn-fs { display: none; }
  body.t2008 #btn-fs {
    display: flex; align-items: center; justify-content: center; position: fixed; top: 10px; right: 10px; z-index: 30;
    width: 44px; height: 44px; padding: 0; font-size: 22px; line-height: 1; background: rgba(18,0,0,.7); color: #ff4a3a;
    border: 1px solid #a01010; border-radius: 0; clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
  }
  body.t2008:not(.minimo) #btn-fs { top: auto; bottom: 10px; }
  body.t2008 #btn-fs:active { background: #ff2a2a; color: #1a0000; }
  body.t2008 .orb-menu:hover rect { stroke: #ff2a2a; }
  body.t2008 .orb-menu:active rect { stroke: #ff2a2a; stroke-width: 4; }
  body.t2008 .dash:not(.closed) .side-panel { animation: slideIn .25s ease-out; }
  @keyframes slideIn { from { opacity: 0; transform: scaleX(.6); } to { opacity: 1; transform: none; } }
  @media (max-width: 600px) {
    body.t2008 button.sq, body.t2008 button.sq.yellow, body.t2008 button.sq.red { width: 56px; }
    body.t2008 .header > div { padding: 3px 10px; font-size: 11px; }
    body.t2008 .header { flex-wrap: wrap; gap: 6px; }
    body.t2008 #gps-info { order: 5; flex-basis: 100%; max-width: none; }
    #kitt-orb svg { width: 50vw; }
    body.t2008 .dash.closed #kitt-orb svg { width: calc(100vw - 100px); }
    body.t2008 .side-tab { width: 28px; height: 130px; font-size: 11px; }
  }`;
  document.head.appendChild(st);
}

function applyTheme() {
  document.body.classList.toggle('t2008', kittTheme === '2008');
  const b = document.getElementById('btn-theme');
  if (b) b.innerText = kittTheme === '2008' ? 'ESTILO: 2008' : 'ESTILO: CLÁSICO';
}

function toggleTheme(force) {
  kittTheme = force || (kittTheme === '2008' ? 'clasico' : '2008');
  try { localStorage.setItem('kitt_theme', kittTheme); } catch (e) {}
  applyTheme();
}

injectTheme2008Css();
buildOrb();
(function addThemeButton() {
  const controls = document.querySelector('.controls');
  if (controls && !document.getElementById('btn-theme')) {
    const b = document.createElement('button');
    b.id = 'btn-theme';
    b.onclick = () => toggleTheme();
    controls.appendChild(b);
  }
})();
applyTheme();

// ---------- Botones laterales desplegables (solo estilo 2008) ----------
let sideTimer = null;
function setSidePanels(abrir) {
  const dash = document.querySelector('.dash');
  if (!dash) return;
  dash.classList.toggle('closed', !abrir);
  document.body.classList.toggle('minimo', !abrir);   // todo oculto: solo el panel con la esfera
  document.querySelectorAll('.side-tab').forEach(b => {
    const izq = b.classList.contains('left');
    b.innerText = abrir ? (izq ? '◀ CERRAR' : 'CERRAR ▶') : (izq ? 'MENÚ ▶' : '◀ MENÚ');
  });
  clearTimeout(sideTimer);
  if (abrir) sideTimer = setTimeout(() => setSidePanels(false), 15000);   // se esconden solos a los 15 s
}
function toggleSidePanels() {
  const dash = document.querySelector('.dash');
  setSidePanels(dash.classList.contains('closed'));
}
(function buildSideTabs() {
  const dash = document.querySelector('.dash');
  if (!dash || document.querySelector('.side-tab')) return;
  ['left', 'right'].forEach(lado => {
    const b = document.createElement('button');
    b.className = 'side-tab ' + lado;
    b.title = 'Mostrar / ocultar los botones';
    b.onclick = toggleSidePanels;
    if (lado === 'left') dash.insertBefore(b, dash.firstChild); else dash.appendChild(b);
  });
  // mientras uses los botones, no se esconden
  document.querySelectorAll('.side-panel').forEach(p => p.addEventListener('click', () => setSidePanels(true)));
  setSidePanels(false);
})();

// ---------- Botón de pantalla completa (siempre a la vista en el estilo 2008) ----------
(function addFullscreenButton() {
  if (document.getElementById('btn-fs')) return;
  const b = document.createElement('button');
  b.id = 'btn-fs';
  b.title = 'Pantalla completa';
  b.setAttribute('aria-label', 'Pantalla completa');
  const pintar = () => { b.innerText = document.fullscreenElement ? '✕' : '⛶'; };
  b.onclick = e => {
    e.stopPropagation();
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      const pedir = el.requestFullscreen || el.webkitRequestFullscreen;
      if (pedir) Promise.resolve(pedir.call(el)).catch(() => {});
      else if (typeof announce === 'function') announce('Este teléfono no permite pantalla completa desde el navegador, David. Puedes agregar KITT a la pantalla de inicio.');
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    }
  };
  document.addEventListener('fullscreenchange', pintar);
  pintar();
  document.body.appendChild(b);
})();

// Orden de voz: "cambia al estilo clásico / estilo 2008"
const _processWithKitt2008 = processWithKitt;
processWithKitt = async function (userText) {
  const t = String(userText || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/\b(estilo|tema|interfaz|pantalla)\b/.test(t) && /\b(clasico|2008|dos mil ocho|nuevo|moderno|antiguo|viejo)\b/.test(t) && /\b(cambia|pon|activa|usa|regresa|vuelve)\b/.test(t)) {
    const nuevo = /\b(clasico|antiguo|viejo)\b/.test(t) ? 'clasico' : '2008';
    toggleTheme(nuevo);
    const r = nuevo === '2008' ? 'Interfaz de 2008 activada, David.' : 'De vuelta al estilo clásico, David.';
    chatHistory.push({ role: "user", parts: [{ text: userText }] }, { role: "model", parts: [{ text: r }] });
    document.getElementById('transcript').innerText = `KITT: "${r}"`;
    speak(r);
    return;
  }
  return _processWithKitt2008(userText);
};
