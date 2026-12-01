// =====================================================================
//  K.I.T.T. - VIAJE: GPS, clima, navegación (Maps/Waze), música y llamadas
// =====================================================================

let gpsWatch = null;
let gps = null;              // { lat, lon, speedKmh, time }
let placeName = "";          // nombre del lugar (calle, ciudad)
let lastGeocode = null;      // { lat, lon, time }
let weather = null;          // datos de Open-Meteo
let weatherTime = 0;

// ---------- GPS ----------
function startGps() {
  if (!navigator.geolocation || gpsWatch !== null) return;
  gpsWatch = navigator.geolocation.watchPosition(onPosition, err => {
    console.warn("GPS:", err.message);
    document.getElementById('gps-info').innerText = "GPS SIN SEÑAL";
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

// ---------- Velocidad ----------
// El GPS normalmente entrega la velocidad medida (efecto Doppler, muy precisa).
// Si el navegador no la da, se calcula con la distancia entre dos posiciones y el tiempo.
let prevFix = null;            // { lat, lon, t, acc }
const SPEED_MAX_AGE_MS = 8000; // una velocidad de hace más de 8 s ya no sirve

function onPosition(pos) {
  const { latitude: lat, longitude: lon, speed, accuracy } = pos.coords;
  const t = pos.timestamp || Date.now();
  let kmh = (speed != null && !isNaN(speed) && speed >= 0) ? speed * 3.6 : null;
  let fuente = kmh != null ? 'gps' : null;
  if (kmh == null && prevFix) {
    const dt = (t - prevFix.t) / 1000;
    const d = distanceKm(prevFix.lat, prevFix.lon, lat, lon) * 1000;   // metros
    // Solo si pasó al menos 1 s y el error del GPS es pequeño comparado con lo recorrido
    if (dt >= 1 && dt <= 30 && (accuracy || 0) + (prevFix.acc || 0) < Math.max(d, 15)) {
      kmh = d / dt * 3.6; fuente = 'calculada';
    } else if (dt >= 1 && dt <= 30 && d < 3) { kmh = 0; fuente = 'calculada'; }
  }
  if (kmh != null && kmh < 2) kmh = 0;          // parado: el GPS "baila" un poco
  prevFix = { lat, lon, t, acc: accuracy };
  gps = { lat, lon, speedKmh: kmh != null ? Math.round(kmh) : null, speedSource: fuente,
          accuracy: accuracy != null ? Math.round(accuracy) : null, time: Date.now() };
  updateGpsLabel();

  // Nombre del lugar: cada 2 minutos o al moverse ~300 m
  const moved = lastGeocode ? distanceKm(lastGeocode.lat, lastGeocode.lon, lat, lon) : 999;
  if (!lastGeocode || moved > 0.3 || Date.now() - lastGeocode.time > 120000) {
    lastGeocode = { lat, lon, time: Date.now() };
    reverseGeocode(lat, lon);
  }
  if (typeof onNavPosition === 'function') onNavPosition();
  // Guardar la última ubicación (sirve para el clima aunque luego se pierda el GPS)
  try { localStorage.setItem('kitt_last_pos', JSON.stringify({ lat, lon, time: Date.now() })); } catch (e) {}
  // Clima: si cambió mucho de lugar (>5 km) o los datos tienen más de 15 minutos
  refreshWeatherIfNeeded(15);
}

function speedFresh() {
  return gps && gps.speedKmh != null && Date.now() - gps.time < SPEED_MAX_AGE_MS;
}

// Respuesta inmediata a "¿a qué velocidad vamos?" (sin preguntarle a Gemini)
function speedAnswer(t) {
  if (!/\b(velocidad|km por hora|kilometros por hora|kilometros|que tan rapido|a cuanto (vamos|voy|estamos|ando)|cuanto (voy|vamos|marca)|que rapido)\b/.test(t)) return null;
  if (/\b(limite|maxima|permitida)\b/.test(t)) return null;   // eso no lo sabe el GPS: que responda Gemini
  if (typeof showSpeedHud === 'function') showSpeedHud();
  if (!gps || Date.now() - gps.time > SPEED_MAX_AGE_MS)
    return "Me temo que no tengo señal de GPS reciente, David, así que no puedo medir la velocidad en este momento.";
  if (gps.speedKmh == null)
    return "Todavía estoy midiendo, David. Dame un par de segundos de movimiento y te digo la velocidad.";
  if (gps.speedKmh === 0) return "Estamos detenidos, David.";
  const aprox = gps.speedSource === 'calculada' ? 'aproximadamente ' : '';
  return `Vamos a ${aprox}${gps.speedKmh} kilómetros por hora, David.`;
}

function updateGpsLabel() {
  const el = document.getElementById('gps-info');
  if (!el || !gps) return;
  const vel = speedFresh() ? `${gps.speedKmh} KM/H` : "";
  const lugar = placeName ? placeName.split(',')[0].toUpperCase() : "GPS ACTIVO";
  el.innerText = [lugar, vel].filter(Boolean).join(" · ");
}

function distanceKm(a, b, c, d) {
  const R = 6371, toR = x => x * Math.PI / 180;
  const dLat = toR(c - a), dLon = toR(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a)) * Math.cos(toR(c)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function reverseGeocode(lat, lon) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=17&accept-language=es`);
    const d = await r.json();
    const a = d.address || {};
    placeName = [a.road, a.suburb || a.neighbourhood, a.city || a.town || a.village, a.state]
      .filter(Boolean).join(", ");
    updateGpsLabel();
  } catch (e) { console.warn("No se pudo obtener el nombre del lugar:", e); }
}

// ---------- Clima (Open-Meteo, gratis y sin clave) ----------
const WEATHER_CODES = {
  0: "despejado", 1: "mayormente despejado", 2: "parcialmente nublado", 3: "nublado",
  45: "con neblina", 48: "con neblina helada", 51: "con llovizna ligera", 53: "con llovizna",
  55: "con llovizna fuerte", 61: "con lluvia ligera", 63: "con lluvia", 65: "con lluvia fuerte",
  71: "con nevada ligera", 73: "con nevada", 75: "con nevada fuerte", 80: "con chubascos ligeros",
  81: "con chubascos", 82: "con chubascos fuertes", 95: "con tormenta", 96: "con tormenta y granizo", 99: "con tormenta fuerte"
};

// Riobamba como ubicación por defecto si nunca hubo GPS
const DEFAULT_POS = { lat: -1.6636, lon: -78.6546 };
let weatherFor = null;         // { lat, lon, fuente } de los datos de clima actuales
let weatherLoading = null;

function weatherPos() {
  if (gps && Date.now() - gps.time < 10 * 60000) return { lat: gps.lat, lon: gps.lon, fuente: 'GPS' };
  try {
    const last = JSON.parse(localStorage.getItem('kitt_last_pos'));
    if (last && last.lat) return { lat: last.lat, lon: last.lon, fuente: 'última ubicación conocida' };
  } catch (e) {}
  return { ...DEFAULT_POS, fuente: 'Riobamba (ubicación aproximada, sin GPS)' };
}

async function refreshWeatherIfNeeded(maxAgeMin = 15) {
  const pos = weatherPos();
  const lejos = weatherFor ? distanceKm(weatherFor.lat, weatherFor.lon, pos.lat, pos.lon) > 5 : true;
  if (weather && !lejos && Date.now() - weatherTime < maxAgeMin * 60000) return;
  if (weatherLoading) return weatherLoading;
  weatherLoading = loadWeather(pos).finally(() => { weatherLoading = null; });
  return weatherLoading;
}

async function loadWeather(pos) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${pos.lat}&longitude=${pos.lon}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,precipitation,wind_speed_10m,is_day` +
    `&hourly=precipitation_probability,weather_code,temperature_2m&forecast_hours=6` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code` +
    `&timezone=America%2FGuayaquil&forecast_days=2`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    const data = await r.json();
    if (!r.ok || !data.current) throw new Error(data.reason || 'respuesta sin datos');
    weather = data;
    weatherTime = Date.now();       // solo cuenta como actualizado si funcionó
    weatherFor = pos;
    updateClockLabel();
  } catch (e) {
    console.warn("No se pudo obtener el clima:", e.message || e);
  } finally { clearTimeout(t); }
}

function weatherText() {
  if (!weather?.current) return "";
  const c = weather.current, d = weather.daily, h = weather.hourly;
  const estado = WEATHER_CODES[c.weather_code] || "estado desconocido";
  let txt = `Ahora: ${Math.round(c.temperature_2m)}°C (sensación ${Math.round(c.apparent_temperature)}°C), ${estado}, ` +
    `humedad ${c.relative_humidity_2m}%, viento ${Math.round(c.wind_speed_10m)} km/h` +
    (c.precipitation > 0 ? `, está lloviendo (${c.precipitation} mm)` : '') + '.';
  if (h?.time?.length) {
    let maxP = -1, horaP = '';
    h.precipitation_probability.forEach((p, i) => { if (p > maxP) { maxP = p; horaP = h.time[i].slice(11, 16); } });
    txt += maxP >= 40
      ? ` Próximas 6 horas: probabilidad de lluvia de hasta ${maxP}% alrededor de las ${horaP}.`
      : ` Próximas 6 horas: poca probabilidad de lluvia (máximo ${maxP}%).`;
  }
  txt += ` Hoy: mínima ${Math.round(d.temperature_2m_min[0])}°C, máxima ${Math.round(d.temperature_2m_max[0])}°C, lluvia ${d.precipitation_probability_max[0]}%.`;
  if (d.time.length > 1)
    txt += ` Mañana: ${WEATHER_CODES[d.weather_code[1]] || ""}, ${Math.round(d.temperature_2m_min[1])} a ${Math.round(d.temperature_2m_max[1])}°C, lluvia ${d.precipitation_probability_max[1]}%.`;
  const min = Math.round((Date.now() - weatherTime) / 60000);
  txt += ` (Datos de ${weatherFor?.fuente || 'la zona'}, actualizados hace ${min} min.)`;
  return txt;
}

// ---------- Reloj y clima en pantalla ----------
const WEATHER_ICON = c => c === 0 || c === 1 ? '☀' : c === 2 ? '⛅' : c === 3 ? '☁' : c >= 45 && c <= 48 ? '🌫' : c >= 95 ? '⛈' : c >= 51 ? '🌧' : '';
function updateClockLabel() {
  const el = document.getElementById('clock-info');
  if (!el) return;
  const hora = typeof horaCorta === 'function' ? horaCorta() : new Date().toTimeString().slice(0, 5);
  const temp = weather?.current ? ` · ${Math.round(weather.current.temperature_2m)}°C ${WEATHER_ICON(weather.current.weather_code)}` : '';
  el.innerText = hora + temp;
}
setInterval(updateClockLabel, 10000);
setInterval(() => { if (gps) updateGpsLabel(); }, 3000);   // quitar la velocidad vieja del encabezado
setInterval(() => refreshWeatherIfNeeded(15), 60000);   // revisa cada minuto; descarga cada 15 min
updateClockLabel();
refreshWeatherIfNeeded(15);

// ---------- Información para el cerebro de KITT ----------
function travelInfo() {
  const partes = [];
  if (gps) {
    partes.push(`UBICACIÓN ACTUAL DEL AUTO: ${placeName || "desconocida"} (lat ${gps.lat.toFixed(5)}, lon ${gps.lon.toFixed(5)}).`);
    if (speedFresh()) partes.push(`VELOCIDAD ACTUAL (GPS, hace menos de 8 s): ${gps.speedKmh} km/h.`);
    else partes.push("VELOCIDAD: no hay dato reciente del GPS; si David pregunta, dilo y no inventes.");
  } else {
    partes.push("UBICACIÓN: el GPS no está disponible ahora.");
  }
  const clima = weatherText();
  if (clima) partes.push("CLIMA REAL (Open-Meteo). Si David pregunta por el clima, usa SOLO estos datos y dilo en una o dos frases: " + clima);
  else partes.push("CLIMA: no hay datos en este momento. Si David pregunta por el clima, dile que no pudiste obtenerlo; NO inventes temperaturas ni pronósticos.");
  if (nav) partes.push(`NAVEGACIÓN ACTIVA hacia ${nav.destName}: faltan aprox. ${nav.remainingKm.toFixed(1)} km.`);
  if (music) partes.push(`MÚSICA SONANDO AHORA: ${music.query}.`);

  partes.push(`ACCIONES QUE PUEDES EJECUTAR: si David te pide algo de esto, responde MUY breve y añade AL FINAL una etiqueta oculta:
- Ir a un lugar / ruta / navegar: [ACCION:NAVEGAR|destino] (pon el destino con ciudad, ej. "Parque Sesquicentenario, Riobamba"). El mapa se muestra dentro de ti y das las indicaciones por voz.
- Si pide específicamente Waze: [ACCION:WAZE|destino]
- Cancelar o terminar la ruta: [ACCION:CANCELAR_RUTA|-]
- Achicar / quitar / cerrar el mapa pero seguir con la ruta: [ACCION:OCULTAR_MAPA|-]
- Volver a mostrar el mapa: [ACCION:MOSTRAR_MAPA|-]
- Poner música / una canción / un artista / una radio: [ACCION:MUSICA|lo que quiere escuchar]
- Si pide música EN SPOTIFY (dice "Spotify"): [ACCION:SPOTIFY|canción, artista o playlist]. Dile que toque el botón verde para abrir Spotify.
- Detener o quitar la música: [ACCION:PARAR_MUSICA|-]
- Llamar a alguien: [ACCION:LLAMAR|Nombre del contacto o número]. Usa el nombre tal como está en CONTACTOS DE KITT; si no está y no sabes el número, pídeselo.
- Mandar un mensaje de WhatsApp: [ACCION:WHATSAPP|Nombre del contacto o número|texto del mensaje]. Redacta el mensaje corto y natural en primera persona (como si lo escribiera David), díselo a David en tu respuesta y dile que toque el botón verde y luego enviar.
- Videollamada o llamada por WhatsApp: [ACCION:VIDEOLLAMADA|Nombre del contacto o número]. Abre el chat; David toca el ícono de la cámara. Si el auto va en movimiento, recomienda que la tome el copiloto o detenerse.
Usa como máximo una acción por respuesta. No menciones la etiqueta en tu respuesta.`);
  if (typeof contactsInfo === 'function') partes.push(contactsInfo());
  return partes.join("\n  ");
}

// ---------- Ejecutar acciones ----------
function handleActions(reply) {
  const m = reply.match(/\[ACCION:\s*([A-ZÁÉÍÓÚ_]+)\s*\|\s*(.*?)\]/i);
  const limpio = reply.replace(/\[ACCION:.*?\]/gi, '').trim();
  if (!m) return limpio;
  const tipo = m[1].toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const valor = m[2].trim();

  switch (tipo) {
    case 'NAVEGAR':       startNavigation(valor); break;
    case 'CANCELAR_RUTA': stopNavigation(); break;
    case 'OCULTAR_MAPA':  if (nav) toggleNavMini(true); else stopNavigation(true); break;
    case 'MOSTRAR_MAPA':  if (nav) { toggleNavMini(false); scheduleNavAutoMini(); } break;
    case 'MUSICA':        playMusic(valor); break;
    case 'PARAR_MUSICA':  stopMusic(); break;
    case 'SPOTIFY': {
      // Abre Spotify con la búsqueda (en el celular abre la app; en la PC, Spotify web).
      // Los navegadores no dejan abrir otra app sin un toque: por eso el botón verde.
      if (typeof stopMusic === 'function' && music) stopMusic();
      showActionButton({ url: `https://open.spotify.com/search/${encodeURIComponent(valor)}`, label: `SPOTIFY: ${valor}` });
      break;
    }
    case 'WAZE':   showActionButton({ url: `https://waze.com/ul?q=${encodeURIComponent(valor)}&navigate=yes`, label: `WAZE: ${valor}` }); break;
    case 'LLAMAR': {
      const c = typeof findContact === 'function' ? findContact(valor) : null;
      const num = c ? c.phone : valor.replace(/[^\d+]/g, '');
      if (!num) { announce(`No tengo el número de ${valor}, David. Dímelo y lo guardo.`); break; }
      showActionButton({ url: `tel:${num}`, label: `LLAMAR: ${c ? c.name : valor}` });
      break;
    }
    case 'WHATSAPP': case 'VIDEOLLAMADA': {
      if (typeof whatsappAction === 'function') whatsappAction(tipo, valor);
      break;
    }
  }
  return limpio;
}

function showActionButton(action) {
  const box = document.getElementById('action-box');
  const btn = document.getElementById('action-btn');
  btn.innerText = "▶ " + action.label.toUpperCase();
  btn.onclick = () => { openAction(action.url); box.style.display = 'none'; };
  box.style.display = 'flex';
  clearTimeout(showActionButton._t);
  showActionButton._t = setTimeout(() => { box.style.display = 'none'; }, 60000);
}

function openAction(url) {
  if (url.startsWith('tel:')) { location.href = url; return; }
  window.open(url, '_blank');
}

function closeActionBox() {
  document.getElementById('action-box').style.display = 'none';
}

// ---------- Avisos por voz en cola (para no interrumpir a KITT) ----------
const announceQueue = [];
function announce(text) { announceQueue.push(text); }
setInterval(() => {
  if (!announceQueue.length || typeof kittSay !== 'function') return;
  if (kittSay(announceQueue[0])) announceQueue.shift();
}, 700);

// =====================================================================
//  PANTALLA SIEMPRE ENCENDIDA
// =====================================================================
let wakeLock = null;
async function keepScreenOn() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { console.warn("No se pudo mantener la pantalla encendida:", e.message); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && typeof kittStarted !== 'undefined' && kittStarted) keepScreenOn();
});

// =====================================================================
//  NAVEGACIÓN DENTRO DE KITT (mapa + indicaciones por voz)
// =====================================================================
let nav = null;          // { destName, dest:[lat,lon], steps, stepIdx, coords, remainingKm, offRoute, lastReroute }
let navMap = null, navRouteLayer = null, navMeMarker = null, navDestMarker = null;

function loadLeaflet() {
  if (window.L) return Promise.resolve();
  // Esperar a que carguen el JS Y el CSS: sin el CSS, el mapa se desparrama por toda la pantalla
  const cssReady = new Promise(ok => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
    css.onload = ok; css.onerror = ok;
    setTimeout(ok, 5000);
    document.head.appendChild(css);
  });
  const jsReady = new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    s.onload = ok; s.onerror = fail;
    document.head.appendChild(s);
  });
  return Promise.all([cssReady, jsReady]);
}

async function geocodeDestination(q) {
  let url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=es&q=${encodeURIComponent(q)}`;
  if (gps) {
    const d = 0.6;   // buscar primero cerca de donde estás
    url += `&viewbox=${gps.lon - d},${gps.lat + d},${gps.lon + d},${gps.lat - d}`;
  }
  const r = await (await fetch(url)).json();
  if (!r.length) throw new Error("Destino no encontrado");
  return { lat: parseFloat(r[0].lat), lon: parseFloat(r[0].lon), name: r[0].display_name };
}

async function getRoute(from, to) {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}` +
              `?overview=full&geometries=geojson&steps=true`;
  const r = await (await fetch(url)).json();
  if (r.code !== 'Ok' || !r.routes.length) throw new Error("No hay ruta");
  return r.routes[0];
}

async function startNavigation(destText) {
  try {
    if (!gps) { announce("David, todavía no tengo señal de GPS. Intentaré trazar la ruta en cuanto la tenga."); }
    await loadLeaflet();
    const dest = await geocodeDestination(destText);
    openNavPanel();
    nav = { destName: destText, dest, steps: [], stepIdx: 0, coords: [], remainingKm: 0,
            offRoute: 0, lastReroute: 0, announcedNear: false };
    if (gps) await computeRoute(true);
    else drawDestinationOnly();
  } catch (e) {
    console.warn("Navegación:", e);
    announce(`Lo siento, David. No encontré una ruta hacia ${destText}.`);
  }
}

function drawDestinationOnly() {
  if (navDestMarker) navMap.removeLayer(navDestMarker);
  navDestMarker = L.circleMarker([nav.dest.lat, nav.dest.lon], { radius: 9, color: '#22e03a', fillOpacity: 1 }).addTo(navMap);
  navMap.setView([nav.dest.lat, nav.dest.lon], 15);
}

async function computeRoute(first) {
  const route = await getRoute(gps, nav.dest);
  nav.steps = route.legs[0].steps;
  nav.stepIdx = 1;   // el paso 0 es la salida
  nav.coords = route.geometry.coordinates.map(c => [c[1], c[0]]);
  nav.remainingKm = route.distance / 1000;
  nav.lastReroute = Date.now();
  nav.offRoute = 0;
  nav.announcedNear = false;

  if (navRouteLayer) navMap.removeLayer(navRouteLayer);
  navRouteLayer = L.polyline(nav.coords, { color: '#ff2a2a', weight: 6, opacity: 0.9 }).addTo(navMap);
  drawDestinationOnly();
  navMap.fitBounds(navRouteLayer.getBounds(), { padding: [30, 30] });
  if (first) scheduleNavAutoMini();
  updateNavInfo(route.duration);

  const min = Math.max(1, Math.round(route.duration / 60));
  if (first) {
    const primera = nav.steps[1] ? " " + stepText(nav.steps[1]) : "";
    announce(`Ruta trazada, David: ${nav.remainingKm.toFixed(1)} kilómetros, unos ${min} minutos.${primera}`);
  } else {
    peekMap(12000);
    announce("Recalculando ruta.");
  }
}

function updateNavInfo(durationSec) {
  const el = document.getElementById('nav-info');
  if (!el || !nav) return;
  const next = nav.steps[nav.stepIdx];
  const eta = durationSec ? ` · ${Math.max(1, Math.round(durationSec / 60))} MIN` : "";
  el.innerText = `${nav.remainingKm.toFixed(1)} KM${eta}` + (next ? ` · ${stepText(next).toUpperCase()}` : "");
}

const DIRS = {
  left: "gira a la izquierda", right: "gira a la derecha", 'slight left': "mantente a la izquierda",
  'slight right': "mantente a la derecha", 'sharp left': "gira bruscamente a la izquierda",
  'sharp right': "gira bruscamente a la derecha", uturn: "da la vuelta en U", straight: "sigue recto"
};

function stepText(step) {
  const man = step.maneuver || {};
  const via = step.name ? ` por ${step.name}` : "";
  switch (man.type) {
    case 'arrive': return "Llegarás a tu destino";
    case 'roundabout': case 'rotary': case 'roundabout turn':
      return `En la redondela, toma la ${man.exit || 1}ª salida${via}`;
    case 'merge': return `Incorpórate${via}`;
    case 'fork': return `En la bifurcación, ${DIRS[man.modifier] || "continúa"}${via}`;
    case 'end of road': return `Al final de la calle, ${DIRS[man.modifier] || "gira"}${via}`;
    case 'new name': case 'continue': return `Continúa${via}`;
    default: {
      const d = DIRS[man.modifier] || "continúa";
      return d.charAt(0).toUpperCase() + d.slice(1) + via;
    }
  }
}

// Distancia mínima (km) del auto a la línea de la ruta
function distanceToRouteKm(lat, lon) {
  let min = Infinity;
  for (let i = 0; i < nav.coords.length; i += 3) {
    const d = distanceKm(lat, lon, nav.coords[i][0], nav.coords[i][1]);
    if (d < min) min = d;
  }
  return min;
}

function onNavPosition() {
  if (!nav || !navMap || !gps) return;
  const here = [gps.lat, gps.lon];

  if (!navMeMarker) navMeMarker = L.circleMarker(here, { radius: 8, color: '#ffffff', fillColor: '#ff2a2a', fillOpacity: 1 }).addTo(navMap);
  else navMeMarker.setLatLng(here);

  // Si todavía no había ruta (no había GPS), calcularla ahora
  if (!nav.coords.length) { computeRoute(true).catch(() => {}); return; }

  navMap.panTo(here, { animate: true });

  // ¿Llegamos?
  const toDest = distanceKm(gps.lat, gps.lon, nav.dest.lat, nav.dest.lon);
  nav.remainingKm = toDest;
  if (toDest < 0.04) {
    announce(`Has llegado a tu destino, David.`);
    stopNavigation(true);
    return;
  }

  // ¿Nos salimos de la ruta? → recalcular
  if (distanceToRouteKm(gps.lat, gps.lon) > 0.08) nav.offRoute++; else nav.offRoute = 0;
  if (nav.offRoute >= 3 && Date.now() - nav.lastReroute > 20000) {
    computeRoute(false).catch(() => {});
    return;
  }

  // Indicaciones paso a paso
  const step = nav.steps[nav.stepIdx];
  if (step) {
    const [slon, slat] = step.maneuver.location;
    const d = distanceKm(gps.lat, gps.lon, slat, slon) * 1000;   // metros
    if (!nav.announcedNear && d < 150 && d > 35) {
      peekMap(12000);
      announce(`En ${Math.round(d / 10) * 10} metros, ${stepText(step).charAt(0).toLowerCase() + stepText(step).slice(1)}.`);
      nav.announcedNear = true;
    } else if (d <= 35) {
      if (!nav.announcedNear) announce(stepText(step) + ".");
      nav.stepIdx++;
      nav.announcedNear = false;
    }
  }
  updateNavInfo();
}

function openNavPanel() {
  const panel = document.getElementById('nav-panel');
  panel.style.display = 'flex';
  panel.classList.remove('mini');
  document.querySelector('.center-panel').classList.add('map-open');
  updateNavMiniButton();
  if (!navMap) {
    navMap = L.map('nav-map', { zoomControl: false, attributionControl: true });
    // Mapa de calles de Esri (gratis, sin clave), oscurecido con un filtro para el estilo KITT.
    // (El de CARTO que usábamos ahora pide clave: salía "API KEY REQUIRED")
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, maxNativeZoom: 17, attribution: 'Tiles © Esri'
    }).addTo(navMap);
    navMap.setView(gps ? [gps.lat, gps.lon] : [-1.6636, -78.6546], 15);
  }
  setTimeout(() => navMap.invalidateSize(), 200);
}

function stopNavigation(silent) {
  nav = null;
  if (navMap) {
    if (navRouteLayer) { navMap.removeLayer(navRouteLayer); navRouteLayer = null; }
    if (navDestMarker) { navMap.removeLayer(navDestMarker); navDestMarker = null; }
  }
  clearTimeout(navAutoMiniTimer);
  document.getElementById('nav-panel').style.display = 'none';
  document.querySelector('.center-panel').classList.remove('map-open');
  if (silent !== true) document.getElementById('status').innerText = "RUTA CANCELADA";
}

// Achicar el mapa a una barrita con la indicación (la ruta y la voz siguen)
function toggleNavMini(force) {
  const panel = document.getElementById('nav-panel');
  const mini = typeof force === 'boolean' ? force : !panel.classList.contains('mini');
  panel.classList.toggle('mini', mini);
  // Mapa abierto = ocupa el lugar de las luces rojas; achicado = vuelven las luces
  document.querySelector('.center-panel').classList.toggle('map-open', !mini);
  updateNavMiniButton();
  if (!mini && navMap) setTimeout(() => {
    navMap.invalidateSize();
    if (gps) navMap.setView([gps.lat, gps.lon], Math.max(navMap.getZoom(), 16));
  }, 150);
}

// Mostrar el mapa un momento (al acercarse a una curva) y luego volver a las luces
function peekMap(ms = 12000) {
  if (!nav) return;
  toggleNavMini(false);
  scheduleNavAutoMini(ms);
}
function updateNavMiniButton() {
  const b = document.getElementById('nav-mini-btn');
  if (b) b.innerText = document.getElementById('nav-panel').classList.contains('mini') ? 'MAPA' : '—';
}
// Si no tocas el mapa, se achica solo después de 20 segundos para no tapar a KITT
let navAutoMiniTimer = null;
function scheduleNavAutoMini(ms = 20000) {
  clearTimeout(navAutoMiniTimer);
  navAutoMiniTimer = setTimeout(() => { if (nav) toggleNavMini(true); }, ms);
}

function openInGoogleMaps() {
  if (!nav) return;
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${nav.dest.lat},${nav.dest.lon}&travelmode=driving`, '_blank');
}

// =====================================================================
//  MÚSICA DENTRO DE KITT (YouTube incrustado, o radio por internet)
// =====================================================================
let music = null;   // { query, kind: 'youtube'|'radio', el }
const PIPED = ['https://api.piped.private.coffee', 'https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de'];

async function searchYoutubeIds(q) {
  for (const base of PIPED) {
    try {
      const r = await fetch(`${base}/search?q=${encodeURIComponent(q)}&filter=videos`);
      if (!r.ok) continue;
      const d = await r.json();
      const ids = (d.items || []).filter(i => i.type === 'stream' && i.url)
        .map(i => (i.url.match(/v=([\w-]{11})/) || [])[1]).filter(Boolean);
      if (ids.length) return ids.slice(0, 10);
    } catch (e) { /* probar el siguiente servidor */ }
  }
  return [];
}

async function searchRadio(q) {
  const base = 'https://all.api.radio-browser.info/json/stations/search?hidebroken=true&order=clickcount&reverse=true&limit=1';
  for (const p of [`&name=${encodeURIComponent(q)}`, `&tag=${encodeURIComponent(q.toLowerCase())}`]) {
    try {
      const d = await (await fetch(base + p)).json();
      if (d.length && d[0].url_resolved) return d[0];
    } catch (e) {}
  }
  return null;
}

async function playMusic(q) {
  stopMusic(true);
  document.getElementById('music-title').innerText = "BUSCANDO: " + q.toUpperCase();
  document.getElementById('music-bar').style.display = 'flex';

  const ids = await searchYoutubeIds(q);
  const holder = document.getElementById('music-player');
  if (ids.length) {
    const [first, ...rest] = ids;
    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${first}?autoplay=1&enablejsapi=1&playsinline=1` +
                 (rest.length ? `&playlist=${rest.join(',')}` : '');
    iframe.allow = 'autoplay; encrypted-media';
    iframe.width = '220'; iframe.height = '124';
    holder.appendChild(iframe);
    music = { query: q, kind: 'youtube', el: iframe, volume: 100 };
    document.getElementById('music-title').innerText = "♪ " + q.toUpperCase();
    return;
  }

  const station = await searchRadio(q);
  if (station) {
    const audio = new Audio(station.url_resolved);
    audio.play().catch(() => {});
    holder.appendChild(audio);
    music = { query: q, kind: 'radio', el: audio, volume: 100 };
    document.getElementById('music-title').innerText = "📻 " + station.name.trim().toUpperCase();
    return;
  }

  document.getElementById('music-bar').style.display = 'none';
  showActionButton({ url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, label: `YOUTUBE: ${q}` });
}

function stopMusic(silent) {
  if (music) {
    if (music.kind === 'radio') music.el.pause();
    music.el.remove();
  }
  music = null;
  document.getElementById('music-player').innerHTML = '';
  document.getElementById('music-bar').style.display = 'none';
}

function setMusicVolume(v) {
  if (!music || music.volume === v) return;
  music.volume = v;
  if (music.kind === 'radio') music.el.volume = v / 100;
  else music.el.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [v] }), '*');
}

// Bajar la música mientras KITT escucha o habla (para que te entienda)
setInterval(() => {
  if (!music) return;
  const ocupado = (typeof isListening !== 'undefined' && isListening) || (typeof isSpeaking !== 'undefined' && isSpeaking);
  setMusicVolume(ocupado ? 15 : 100);
}, 300);

// =====================================================================
//  VELOCÍMETRO EN PANTALLA (estilo HUD de Knight Rider 2008)
//  Aparece al preguntar la velocidad, se actualiza en vivo y se cierra solo.
// =====================================================================
const HUD_MAX_KMH = 200;
let hudTimer = null, hudClose = null;

function hudAngle(kmh) {            // 0 km/h = -135°, 200 km/h = +135°
  return -135 + Math.min(HUD_MAX_KMH, Math.max(0, kmh)) / HUD_MAX_KMH * 270;
}

function buildSpeedDial() {
  const cx = 150, cy = 150;
  const pt = (a, r) => { const t = (a - 90) * Math.PI / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; };
  const arc = (a1, a2, r) => { const [x1, y1] = pt(a1, r), [x2, y2] = pt(a2, r); return `M${x1} ${y1} A${r} ${r} 0 ${a2 - a1 > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  let ticks = '';
  for (let v = 0; v <= HUD_MAX_KMH; v += 5) {
    const a = hudAngle(v), major = v % 20 === 0;
    const [x1, y1] = pt(a, major ? 102 : 110), [x2, y2] = pt(a, 118);
    ticks += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e8eef5" stroke-width="${major ? 3 : 1.5}" opacity="${major ? .95 : .6}"/>`;
    if (major) { const [tx, ty] = pt(a, 86); ticks += `<text x="${tx}" y="${ty + 4}" text-anchor="middle" font-size="12" fill="#e8eef5" opacity=".85">${v}</text>`; }
  }
  return `<svg viewBox="0 0 300 300" class="hud-dial">
    <path d="${arc(-135, 135, 132)}" stroke="rgba(235,240,248,.55)" stroke-width="16" fill="none"/>
    <path d="${arc(hudAngle(160), 135, 132)}" stroke="#d81e2a" stroke-width="16" fill="none"/>
    ${ticks}
    <g id="hud-needle" style="transform-origin:150px 150px;transform:rotate(-135deg);transition:transform .6s cubic-bezier(.3,1.4,.5,1)">
      <line x1="150" y1="158" x2="150" y2="38" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
    </g>
    <circle cx="150" cy="150" r="7" fill="#fff"/>
  </svg>`;
}

function showSpeedHud() {
  closeSpeedHud();
  const el = document.createElement('div');
  el.id = 'speed-hud';
  el.onclick = closeSpeedHud;
  el.innerHTML = `
    <div class="hud-wrap">
      <div class="hud-gauge">
        ${buildSpeedDial()}
        <div class="hud-read"><b id="hud-num">0.0</b><small>KM/H</small><span>VELOCIDAD</span></div>
        <div class="hud-mini"><i></i><i></i><i></i></div>
      </div>
      <div class="hud-side">
        <div class="hud-banner"><span>PRECISIÓN GPS</span><b id="hud-acc">--</b></div>
        <div class="hud-banner hud-b2"><span>UBICACIÓN</span><b id="hud-place">--</b></div>
        <div class="hud-warn" id="hud-warn"></div>
      </div>
    </div>
    <div class="hud-floor"></div>`;
  document.body.appendChild(el);
  updateSpeedHud();
  hudTimer = setInterval(updateSpeedHud, 500);
  hudClose = setTimeout(closeSpeedHud, 9000);
}

function updateSpeedHud() {
  const fresh = typeof speedFresh === 'function' && speedFresh();
  const kmh = fresh ? gps.speedKmh : 0;
  const needle = document.getElementById('hud-needle');
  if (!needle) return;
  needle.style.transform = `rotate(${hudAngle(kmh)}deg)`;
  document.getElementById('hud-num').innerText = fresh ? kmh.toFixed(1) : '--.-';
  document.getElementById('hud-acc').innerText = gps && gps.accuracy != null ? `±${gps.accuracy} m` : '--';
  document.getElementById('hud-place').innerText = (placeName ? placeName.split(',')[0] : 'DESCONOCIDA').toUpperCase();
  const warn = document.getElementById('hud-warn');
  const reciente = gps && Date.now() - gps.time < SPEED_MAX_AGE_MS;
  const msg = !reciente ? 'SIN SEÑAL GPS' : !fresh ? 'MIDIENDO...' : kmh >= 100 ? 'VELOCIDAD ALTA' : '';
  warn.innerText = msg;
  warn.style.display = msg ? 'inline-block' : 'none';
}

function closeSpeedHud() {
  clearInterval(hudTimer); clearTimeout(hudClose);
  const el = document.getElementById('speed-hud');
  if (el) el.remove();
}

(function () {
  const css = `
  #speed-hud { position: fixed; inset: 0; z-index: 38; display: flex; flex-direction: column; align-items: center; justify-content: center;
    background: radial-gradient(ellipse at center, rgba(20,30,45,.9), rgba(0,0,0,.97)); animation: hudIn .35s ease-out; cursor: pointer; }
  @keyframes hudIn { from { opacity: 0; transform: scale(.94); } to { opacity: 1; transform: none; } }
  .hud-wrap { display: flex; align-items: center; gap: clamp(14px, 4vw, 48px); flex-wrap: wrap; justify-content: center; font-family: 'Arial Black', Arial, sans-serif; }
  .hud-gauge { position: relative; width: clamp(220px, 42vw, 380px); aspect-ratio: 1; }
  .hud-dial { width: 100%; height: 100%; filter: drop-shadow(0 0 6px rgba(255,255,255,.25)); }
  .hud-dial text { font-family: Arial, sans-serif; }
  .hud-read { position: absolute; left: -4%; bottom: 14%; background: linear-gradient(#2d5f9e, #1d3f73); border: 2px solid #9cc8ff;
    padding: 4px 14px 6px; color: #fff; line-height: .95; box-shadow: 0 0 18px rgba(60,140,255,.45); }
  .hud-read b { font-size: clamp(34px, 7.5vw, 64px); letter-spacing: -1px; }
  .hud-read small { font-size: clamp(11px, 1.8vw, 15px); margin-left: 4px; vertical-align: top; opacity: .9; }
  .hud-read span { display: block; font-size: clamp(14px, 2.6vw, 24px); letter-spacing: 1px; }
  .hud-mini { position: absolute; left: 0; bottom: -2%; width: 16%; height: 18%; background: rgba(40,110,200,.6); border: 1px solid #9cc8ff;
    display: flex; align-items: flex-end; justify-content: space-around; padding: 4px; }
  .hud-mini i { width: 18%; background: #cfe6ff; animation: hudEq 1s ease-in-out infinite alternate; }
  .hud-mini i:nth-child(1) { height: 70%; } .hud-mini i:nth-child(2) { height: 40%; animation-delay: .3s; } .hud-mini i:nth-child(3) { height: 55%; animation-delay: .6s; }
  @keyframes hudEq { from { opacity: .4; } to { opacity: 1; } }
  .hud-side { display: flex; flex-direction: column; align-items: flex-end; gap: 12px; }
  .hud-banner { display: flex; align-items: stretch; transform: skewX(-12deg); box-shadow: 0 0 12px rgba(216,30,42,.4); }
  .hud-banner span { background: linear-gradient(#e9e2e2, #b9adad); color: #7a1018; padding: 6px 14px; font-size: clamp(12px, 2vw, 18px); letter-spacing: 1px; }
  .hud-banner b { background: #b3151f; color: #fff; padding: 2px 14px; font-size: clamp(20px, 4vw, 38px); font-family: Arial, sans-serif; font-weight: 700; }
  .hud-b2 b { font-size: clamp(12px, 2vw, 18px); display: flex; align-items: center; max-width: 42vw; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .hud-warn { display: none; border: 3px solid #b3151f; background: #f1e6e6; color: #b3151f; padding: 4px 16px; font-size: clamp(14px, 2.6vw, 24px);
    transform: skewX(-12deg); animation: hudBlink .8s steps(2) infinite; }
  @keyframes hudBlink { 50% { opacity: .35; } }
  .hud-floor { margin-top: 18px; width: min(900px, 92vw); height: 34px; border-top: 3px solid rgba(120,200,255,.7);
    background: linear-gradient(rgba(60,150,230,.35), transparent); clip-path: polygon(0 0, 30% 0, 33% 40%, 67% 40%, 70% 0, 100% 0, 100% 100%, 0 100%); }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
})();
