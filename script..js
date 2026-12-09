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
