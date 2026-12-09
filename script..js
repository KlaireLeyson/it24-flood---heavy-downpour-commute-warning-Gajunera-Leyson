/* ================= 1. CONFIG ================= */
const OPENWEATHER_API_KEY = "PASTE_YOUR_OPENWEATHER_KEY_HERE";
const FALLBACK = { lat: 8.4810, lon: 124.7185 };
const WEATHER_REFRESH_MS = 10 * 60 * 1000;
const SIM_LABEL = "▶ Simulate Driving Along OSRM Route";
const HEAVY_RAIN_MM = 7.5;
const HEAVY_IDS = [202, 212, 221, 232, 502, 503, 504, 511, 522, 531];
const RING_KM = [0.6, 1.4, 2.8, 5.0, 8.0];
const MAX_CANDIDATES = 18;
const MAX_SAFE = 3;

const R10 = { w: 123.3, n: 9.3, e: 125.4, s: 7.4 };
const R10_VIEWBOX = `${R10.w},${R10.n},${R10.e},${R10.s}`;
const inRegion10 = (lat, lon) => lat <= R10.n && lat >= R10.s && lon >= R10.w && lon <= R10.e;

const HUBS = [
  ["Cagayan de Oro City", 8.4542, 124.6319], ["Iligan City", 8.2280, 124.2452], ["Malaybalay City", 8.1575, 125.1278],
  ["Valencia City", 7.9063, 125.0940], ["Maramag", 7.7625, 125.0049], ["Manolo Fortich", 8.3697, 124.8644],
  ["Gingoog City", 8.8260, 125.1010], ["El Salvador City", 8.5619, 124.5233], ["Tagoloan", 8.5350, 124.7500],
  ["Oroquieta City", 8.4859, 123.8056], ["Ozamiz City", 8.1481, 123.8444], ["Tangub City", 8.0647, 123.7500],
  ["Tubod (Lanao del Norte)", 8.0500, 123.9936], ["Mambajao (Camiguin)", 9.2500, 124.7167]
];

const VEHICLES = {
  car:        { label: "Car / SUV",        icon: "🚗", maxFt: 1.0, speedFactor: 1.0 },
  jeepney:    { label: "Jeepney / Bus",    icon: "🚌", maxFt: 1.5, speedFactor: 1.4 },
  motorcycle: { label: "Motorcycle",       icon: "🏍️", maxFt: 0.5, speedFactor: 0.9 },
  bicycle:    { label: "Bicycle / E-bike", icon: "🚲", maxFt: 0.5, kmh: 15 },
  walk:       { label: "Walking",          icon: "🚶", maxFt: 1.0, kmh: 5 }
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hasKey = () => OPENWEATHER_API_KEY && !OPENWEATHER_API_KEY.startsWith("PASTE_");
const vehicle = () => VEHICLES[$("vehicle-select")?.value] || VEHICLES.car;
const CARD = "background:#fff;color:#1e293b;padding:10px 12px;border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,.3);font-size:13px;line-height:1.55";

/* ================= 2. MAP SETUP ================= */
const map = L.map("map", { zoomControl: false }).setView([8.22, 124.78], 9);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors | Routing: OSRM"
}).addTo(map);
L.control.zoom({ position: "topright" }).addTo(map);
setTimeout(() => map.invalidateSize(), 250);
window.addEventListener("resize", () => map.invalidateSize());

async function fetchJSON(url, ms = 12000) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Server error (${res.status})`);
    return await res.json();
  } catch (e) {
    throw new Error(e.name === "AbortError" ? "Request timed out" : e.message);
  } finally { clearTimeout(timer); }
}
/* ================= 3. LIVE WEATHER (OpenWeather) ================= */
const owURL = (lat, lon) => https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&appid=${OPENWEATHER_API_KEY};
let weatherLoc = { ...FALLBACK, name: "Puerto Jct, CDO" };
let currentRain = 0;

async function updateWeather(lat, lon, placeName) {
  weatherLoc = { lat, lon, name: placeName };
  const body = $("weather-body"), banner = $("top-banner"), sub = $("banner-subtext");
  $("weather-loc-name").textContent = placeName;
  body.innerHTML = <div class="loader-row"><span class="spinner"></span> Loading weather...</div>;

  if (!hasKey()) {
    body.innerHTML = <div class="weather-error">Using default flood advisories (add OpenWeather API key in <code>script.js</code> for live rain data).</div>;
    if (sub) sub.textContent = "Northern Mindanao (CDO, Bukidnon & Iligan) Flood & Commute Advisory";
    return;
  }
  try {
    const d = await fetchJSON(owURL(lat, lon));
    const w = d.weather[0], rain = d.rain?.["1h"] ?? 0, city = d.name || placeName;
    const heavy = rain >= HEAVY_RAIN_MM || HEAVY_IDS.includes(w.id);
    const wet = !heavy && (rain > 0 || (w.id >= 200 && w.id < 600));
    currentRain = rain;

    $("weather-loc-name").textContent = city;
    body.innerHTML = `<div class="weather-grid">
      <div class="weather-stat"><strong>${rain.toFixed(1)} mm/h</strong><span>Rain (1h)</span></div>
      <div class="weather-stat"><strong>${Math.round(d.main.temp)}°C</strong><span style="text-transform:capitalize">${esc(w.description)}</span></div>
      <div class="weather-stat"><strong>${d.main.humidity}%</strong><span>Humidity</span></div></div>`;
    banner.className = heavy ? "top-banner danger" : wet ? "top-banner warning" : "top-banner";
    if (sub) sub.textContent = ${city}: ${w.description} (${rain.toFixed(1)} mm/h rain).;
  } catch (err) {
    body.innerHTML = <div class="weather-error">Weather unavailable: ${esc(err.message)}</div>;
  }
}
api.openweathermap.org
/* ================= 4. LIVE GPS ================= */
let userPos = { ...FALLBACK }, watchId = null, hasFix = false, followUser = true, isProgrammaticMove = false;

const userMarker = L.marker([userPos.lat, userPos.lon], {
  zIndexOffset: 1000,
  icon: L.divIcon({
    className: "", iconSize: [32, 32], iconAnchor: [16, 16],
    html: <div style="background:#1d4ed8;color:#fff;width:32px;height:32px;border-radius:50%;border:3px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.45)">🚗</div>
  })
}).addTo(map).bindPopup("Your Live Location");
const accuracyRing = L.circle([userPos.lat, userPos.lon], { radius: 80, color: "#1d4ed8", weight: 1, bubblingMouseEvents: false }).addTo(map);

const GPS_ERRORS = {
  1: "Location permission denied. Allow location access in your browser settings, then tap Refresh GPS.",
  2: "Your device could not determine its position. Make sure GPS / Location is turned on.",
  3: "Locating took too long. Move to an open area and try again."
};

function showFix(pos, fly) {
  userPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
  hasFix = true;
  userMarker.setLatLng([userPos.lat, userPos.lon]);
  accuracyRing.setLatLng([userPos.lat, userPos.lon]).setRadius(Math.min(pos.coords.accuracy, 500));
  $("gps-title").textContent = Live GPS Active (±${Math.round(pos.coords.accuracy)}m);
  if (fly) {
    map.flyTo([userPos.lat, userPos.lon], 16);
    userMarker.bindPopup("📍 You are here").openPopup();
  }
}

async function describeLocation() {
  const addr = $("gps-address"), at = (${userPos.lat.toFixed(4)}, ${userPos.lon.toFixed(4)});
  addr.textContent = ${userPos.lat.toFixed(5)}, ${userPos.lon.toFixed(5)};
  try {
    const a = (await fetchJSON(https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&lat=${userPos.lat}&lon=${userPos.lon})).address || {};
    const place = a.road || a.neighbourhood || a.suburb || a.city || a.town || "Northern Mindanao";
    const area = a.suburb || a.city || a.town || a.county || "";
    addr.textContent = ${place}${area && area !== place ? ", " + area : ""} ${at};
    updateWeather(userPos.lat, userPos.lon, place);
  } catch { updateWeather(userPos.lat, userPos.lon, "Current Location"); }
}

function locateMe(highAccuracy = true) {
  const title = $("gps-title"), addr = $("gps-address");
  if (!navigator.geolocation) {
    title.textContent = "GPS not supported (Using Puerto Jct)";
    addr.textContent = "Using Puerto Jct as the default location.";
    return updateWeather(userPos.lat, userPos.lon, "Puerto Jct, CDO");
  }
  title.textContent = "Locating you...";
  addr.textContent = "Waiting for your device's GPS...";

  navigator.geolocation.getCurrentPosition((pos) => {
    showFix(pos, true);
    describeLocation();
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = navigator.geolocation.watchPosition((p) => { if (!simTimer) showFix(p, false); }, () => {},
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }, (err) => {
    if (highAccuracy && (err.code === 2 || err.code === 3)) return locateMe(false);
    title.textContent = hasFix ? "Could not refresh location" : err.code === 1 ? "GPS Blocked (Using Puerto Jct)" : "Location unavailable (Using Puerto Jct)";
    addr.textContent = (GPS_ERRORS[err.code] || err.message);
    if (!hasFix) updateWeather(userPos.lat, userPos.lon, "Puerto Jct, CDO");
  }, { enableHighAccuracy: highAccuracy, maximumAge: 0, timeout: highAccuracy ? 15000 : 10000 });
}
$("btn-locate").onclick = () => locateMe();
$("btn-recenter").onclick = () => (hasFix ? map.flyTo([userPos.lat, userPos.lon], 16) : locateMe());
nominatim.openstreetmap.org

/* ================= 5. FLOOD ZONES ================= */
const floodZones = [
  {
    id: "recto",
    name: "CM Recto Ave (Limketkai Underpass, CDO)",
    coords: [8.4852, 124.6552],
    radius: 210,
    depthFt: 4.2,
    status: "Road Closed — Too deep for vehicles",
    advice: "Take the broken green detour via J.R. Borja Ext / Hayes St.",
    updated: "3 mins ago",
    detour: [[8.4858, 124.6505], [8.4775, 124.6565], [8.4848, 124.6602]],
    bypasses: [
      [[8.4775, 124.6565]],
      [[8.4730, 124.6510], [8.4775, 124.6585]],
      [[8.4925, 124.6535], [8.4910, 124.6615]]
    ]
  },
  {
    id: "kauswagan",
    name: "Kauswagan Highway (CDO–Iligan Road)",
    coords: [8.4962, 124.6368],
    radius: 240,
    depthFt: 3.5,
    status: "Road Closed — Stalled cars blocking lanes",
    advice: "Use the broken green detour via Carmen / Patag interior roads.",
    updated: "5 mins ago",
    detour: [[8.4930, 124.6425], [8.4845, 124.6290], [8.5010, 124.6285]],
    bypasses: [
      [[8.4845, 124.6290], [8.5010, 124.6285]],
      [[8.4780, 124.6350], [8.4860, 124.6210]]
    ]
  },
  {
    id: "macabalan",
    name: "Macabalan Port & Coastal Road (CDO)",
    coords: [8.4995, 124.6605],
    radius: 350,
    depthFt: 4.8,
    status: "Road Closed — No safe way through",
    advice: "No safe detour available. Stay on higher ground.",
    updated: "2 mins ago",
    detour: null,
    bypasses: []
  },
  {
    id: "mangima",
    name: "Sayre Hwy – Mangima Canyon (Manolo Fortich)",
    coords: [8.3745, 124.8530],
    radius: 300,
    depthFt: 0.8,
    status: "Open with Caution — Slippery & rockfall risk",
    advice: "Drive slowly; watch for fog and falling debris.",
    updated: "4 mins ago",
    detour: null,
    bypasses: []
  },
  {
    id: "malaybalay",
    name: "Sayre Hwy – Sawaga River / Sumpong (Malaybalay)",
    coords: [8.1635, 125.1255],
    radius: 280,
    depthFt: 1.2,
    status: "Open with Caution — Water across highway",
    advice: "Small cars advised to use the broken green Malaybalay bypass.",
    updated: "6 mins ago",
    detour: [[8.1720, 125.1235], [8.1610, 125.1345], [8.1495, 125.1285]],
    bypasses: [
      [[8.1720, 125.1235], [8.1610, 125.1345], [8.1495, 125.1285]],
      [[8.1710, 125.1180], [8.1550, 125.1190]]
    ]
  },
  {
    id: "valencia",
    name: "Sayre Hwy – Batangan / Poblacion Bridge (Valencia)",
    coords: [7.9065, 125.0935],
    radius: 280,
    depthFt: 3.4,
    status: "Road Closed — Pulangi River overflow, flash flood",
    advice: "Take the broken green Valencia diversion road via Bagontaas / Sugod.",
    updated: "4 mins ago",
    detour: [[7.9180, 125.0910], [7.9040, 125.0760], [7.8880, 125.0895]],
    bypasses: [
      [[7.9240, 125.0880], [7.9040, 125.0740], [7.8860, 125.0885]],
      [[7.9220, 125.0980], [7.9050, 125.1060], [7.8890, 125.0960]]
    ]
  },
  {
    id: "maramag",
    name: "Sayre Hwy – Pulangi River / Musuan Bridge (Maramag)",
    coords: [7.8485, 125.0495],
    radius: 320,
    depthFt: 3.6,
    status: "Road Closed — Strong current over bridge approach",
    advice: "Take the broken green Maramag – Valencia interior bypass via Sinangguyan.",
    updated: "4 mins ago",
    detour: [[7.8650, 125.0520], [7.8350, 125.0250], [7.7720, 125.0080]],
    bypasses: [
      [[7.8820, 125.0680], [7.8450, 125.0120], [7.7850, 124.9980]],
      [[7.8750, 125.0750], [7.8300, 125.0820], [7.7750, 125.0350]]
    ]
  },
  {
    id: "mandulog",
    name: "Mandulog Bridge / Hinaplanon Hwy (Iligan)",
    coords: [8.2464, 124.2535],
    radius: 260,
    depthFt: 3.9,
    status: "Road Closed — River water covering road",
    advice: "Take the broken green Tubod – Palao – Tambacan interior detour.",
    updated: "5 mins ago",
    detour: [[8.2520, 124.2565], [8.2340, 124.2480], [8.2310, 124.2425]],
    bypasses: [
      [[8.2580, 124.2620], [8.2380, 124.2680], [8.2220, 124.2540]],
      [[8.2550, 124.2420], [8.2340, 124.2360]]
    ]
  }
];

let primaryLine = null, detourLine = null, altLines = [], destMarker = null, simCoords = [], simTimer = null, routeToken = 0, lastDest = null;
const isHigh = (z) => z.depthFt >= 2;
const zoneBadge = (z) => (isHigh(z) ? "⛔ DO NOT PASS — Road Closed" : "⚠️ DRIVE CAREFULLY — Water on Road");
const shortName = (z) => z.name.split("(")[0].trim();
const depthText = (z) => ${z.depthFt >= 4 ? "Chest-deep" : z.depthFt >= 3 ? "Waist-deep" : z.depthFt >= 1 ? "Knee-deep" : "Ankle-deep"} (approx. ${z.depthFt} ft);
const kmFromUser = (z) => (L.latLng(userPos.lat, userPos.lon).distanceTo(z.coords) / 1000).toFixed(1);

floodZones.forEach((z) => {
  const color = isHigh(z) ? "#dc2626" : "#f97316";
  L.circle(z.coords, { color, fillColor: color, fillOpacity: 0.25, radius: z.radius, bubblingMouseEvents: false }).addTo(map);
  const icon = L.divIcon({
    className: "", iconSize: [26, 26], iconAnchor: [13, 13],
    html: <div style="background:${color};color:#fff;width:26px;height:26px;border-radius:50%;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:900;box-shadow:0 2px 5px rgba(0,0,0,.4)">!</div>
  });
  L.marker(z.coords, { icon }).addTo(map)
    function showSummaryCard(z) {
  const card = $("incident-card");
  card.classList.remove("empty", "orange");
  if (!isHigh(z)) card.classList.add("orange");
  card.innerHTML = `
    <h4>${zoneBadge(z)} — ${z.name}</h4>
    <p><strong>Status:</strong> ${z.status}</p>
    <p><strong>How Deep:</strong> ${depthText(z)}</p>
    <p><strong>What to Do:</strong> ${z.advice}</p>
    <p><strong>Distance:</strong> ${kmFromUser(z)} km from you</p>
    ${z.detour
      ? `<button class="text-btn" style="margin-top:6px;background:#16a34a;color:#fff" onclick="previewDetour('${z.id}')">🟢 Show Local Bypass on Map</button>`
      : `<p style="color:#b91c1c;font-weight:700;margin-top:4px">⛔ No detour available here.</p>`}`;
}

window.focusZone = (id) => {
  const z = floodZones.find((f) => f.id === id);
  if (z) {
    map.flyTo(z.coords, 14);
    showSummaryCard(z);
  }
};
});

