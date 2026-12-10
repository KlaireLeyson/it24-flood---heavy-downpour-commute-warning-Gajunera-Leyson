/* ================= 1. CONFIG ================= */
const OPENWEATHER_API_KEY = "PASTE_YOUR_OPENWEATHER_KEY_HERE";
const FALLBACK = { lat: 8.4810, lon: 124.7185 };       // Puerto Jct, used when GPS is blocked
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

/* ================= 2. MAP, LEGEND & FLOATING ETA CARD ================= */
/* ================= Uses Open Street Map================= */
const map = L.map("map", { zoomControl: false }).setView([8.22, 124.78], 9);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors | Routing: OSRM"
}).addTo(map);
L.control.zoom({ position: "topright" }).addTo(map);
setTimeout(() => map.invalidateSize(), 250);
window.addEventListener("resize", () => map.invalidateSize());

const legendEl = document.querySelector(".map-legend");
if (legendEl) {
  legendEl.innerHTML = `
    <div class="legend-title">Map Legend</div>
    <div><span class="dot gps"></span> Your Live Position</div>
    <div><span class="dot red"></span> Do Not Pass / Road Closed</div>
    <div><span class="dot orange"></span> Slow Down / Pass w/ Caution</div>
    <div><span class="line blue"></span> Clear Primary Route</div>
    <div><span style="display:inline-block;width:18px;border-top:3px dashed #dc2626;margin-right:5px;vertical-align:middle"></span> Blocked Flooded Route</div>
    <div><span style="display:inline-block;width:18px;border-top:3px dashed #16a34a;margin-right:5px;vertical-align:middle"></span> Safe Alternative Detour</div>
  `;
}

let etaDiv = null;
const etaControl = L.control({ position: "topright" });
etaControl.onAdd = () => {
  etaDiv = L.DomUtil.create("div", "eta-card");
  etaDiv.style.cssText = CARD + ";display:none;max-width:250px;border:2px solid #0b3d6b";
  return etaDiv;
};
etaControl.addTo(map);
const showEta = (html) => { etaDiv.innerHTML = html || ""; etaDiv.style.display = html ? "block" : "none"; };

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
/* ================= Uses OpenWeather Current Weather) ================= */
const owURL = (lat, lon) => `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&appid=${OPENWEATHER_API_KEY}`;
let weatherLoc = { ...FALLBACK, name: "Puerto Jct, CDO" };
let currentRain = 0;

async function updateWeather(lat, lon, placeName) {
  weatherLoc = { lat, lon, name: placeName };
  const body = $("weather-body"), banner = $("top-banner"), sub = $("banner-subtext");
  $("weather-loc-name").textContent = placeName;
  body.innerHTML = `<div class="loader-row"><span class="spinner"></span> Loading weather...</div>`;

  if (!hasKey()) {
    body.innerHTML = `<div class="weather-error">Using default flood advisories (add OpenWeather API key in <code>script.js</code> for live rain data).</div>`;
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
    if (sub) sub.textContent = `${city}: ${w.description} (${rain.toFixed(1)} mm/h rain).`;
  } catch (err) {
    body.innerHTML = `<div class="weather-error">Weather unavailable: ${esc(err.message)}</div>`;
  }
}

/* ================= 4. LIVE GPS & CONTINUOUS MAP FOLLOW ================= */
/* =================Browser Geolocation (navigator.geolocation) is built into the web browser (not Nominatim). It asks the device/browser for your raw GPS or network coordinates (latitude and longitude). ================= */
/* =================Nominatim Reverse Geocoding (nominatim.openstreetmap.org/reverse) is an external OpenStreetMap web service. ================= */
let userPos = { ...FALLBACK }, watchId = null, hasFix = false, followUser = true, isProgrammaticMove = false;

const userMarker = L.marker([userPos.lat, userPos.lon], {
  zIndexOffset: 1000,
  icon: L.divIcon({
    className: "", iconSize: [32, 32], iconAnchor: [16, 16],
    html: `<div style="background:#1d4ed8;color:#fff;width:32px;height:32px;border-radius:50%;border:3px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.45)">🚗</div>`
  })
}).addTo(map).bindPopup("Your Live Location");
const accuracyRing = L.circle([userPos.lat, userPos.lon], { radius: 80, color: "#1d4ed8", weight: 1, bubblingMouseEvents: false }).addTo(map);

map.on("dragstart", () => {
  followUser = false;
  if ($("btn-recenter")) $("btn-recenter").textContent = "Center on Me (Paused)";
});

function setFollowMode(enabled) {
  followUser = enabled;
  if ($("btn-recenter")) {
    $("btn-recenter").textContent = enabled ? "Following Live GPS ✓" : "Center on Me";
  }
}

const GPS_ERRORS = {
  1: "Location permission denied. Allow location access in your browser settings, then tap Refresh GPS.",
  2: "Your device could not determine its position. Make sure GPS / Location is turned on.",
  3: "Locating took too long. Move to an open area and try again."
};

function showFix(pos, fly) {
  const prev = { ...userPos };
  userPos = { lat: pos.coords.latitude, lon: pos.coords.longitude };
  hasFix = true;

  userMarker.setLatLng([userPos.lat, userPos.lon]);
  accuracyRing.setLatLng([userPos.lat, userPos.lon]).setRadius(Math.min(pos.coords.accuracy, 500));
  $("gps-title").textContent = `Live GPS Active (±${Math.round(pos.coords.accuracy)}m)`;

  if (fly) {
    isProgrammaticMove = true;
    map.flyTo([userPos.lat, userPos.lon], 16);
    userMarker.bindPopup("📍 You are here").openPopup();
    setTimeout(() => { isProgrammaticMove = false; }, 1000);
  } else if (followUser && !isProgrammaticMove) {
    map.panTo([userPos.lat, userPos.lon], { animate: true, duration: 0.6 });
  }

  if (lastDest && kmBetween([prev.lat, prev.lon], [userPos.lat, userPos.lon]) > 0.06) {
    planRoute(lastDest.name, lastDest.lat, lastDest.lon, true);
  }
}

async function describeLocation() {
  const addr = $("gps-address"), at = `(${userPos.lat.toFixed(4)}, ${userPos.lon.toFixed(4)})`;
  addr.textContent = `${userPos.lat.toFixed(5)}, ${userPos.lon.toFixed(5)}`;
  try {
    const a = (await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&lat=${userPos.lat}&lon=${userPos.lon}`)).address || {};
    const place = a.road || a.neighbourhood || a.suburb || a.city || a.town || "Northern Mindanao";
    const area = a.suburb || a.city || a.town || a.county || "";
    addr.textContent = `${place}${area && area !== place ? ", " + area : ""} ${at}`;
    updateWeather(userPos.lat, userPos.lon, place);
  } catch { updateWeather(userPos.lat, userPos.lon, "Current Location"); }
}

function locateMe(highAccuracy = true) {
  const title = $("gps-title"), addr = $("gps-address");
  setFollowMode(true);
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
    watchId = navigator.geolocation.watchPosition(
      (p) => { if (!simTimer) showFix(p, false); },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }
    );
  }, (err) => {
    if (highAccuracy && (err.code === 2 || err.code === 3)) return locateMe(false);
    title.textContent = hasFix ? "Could not refresh location" : err.code === 1 ? "GPS Blocked (Using Puerto Jct)" : "Location unavailable (Using Puerto Jct)";
    addr.textContent = (GPS_ERRORS[err.code] || err.message);
    if (!hasFix) updateWeather(userPos.lat, userPos.lon, "Puerto Jct, CDO");
  }, { enableHighAccuracy: highAccuracy, maximumAge: 0, timeout: highAccuracy ? 15000 : 10000 });
}
$("btn-locate").onclick = () => locateMe();
$("btn-recenter").onclick = () => {
  setFollowMode(true);
  if (hasFix) {
    map.flyTo([userPos.lat, userPos.lon], 16);
    userMarker.openPopup();
  } else {
    locateMe();
  }
};

/* ================= 5. FLOOD ZONES & MULTI-POINT BYPASS CORRIDORS ================= */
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
const depthText = (z) => `${z.depthFt >= 4 ? "Chest-deep" : z.depthFt >= 3 ? "Waist-deep" : z.depthFt >= 1 ? "Knee-deep" : "Ankle-deep"} (approx. ${z.depthFt} ft)`;
const kmFromUser = (z) => (L.latLng(userPos.lat, userPos.lon).distanceTo(z.coords) / 1000).toFixed(1);

floodZones.forEach((z) => {
  const color = isHigh(z) ? "#dc2626" : "#f97316";
  L.circle(z.coords, { color, fillColor: color, fillOpacity: 0.25, radius: z.radius, bubblingMouseEvents: false }).addTo(map);
  const icon = L.divIcon({
    className: "", iconSize: [26, 26], iconAnchor: [13, 13],
    html: `<div style="background:${color};color:#fff;width:26px;height:26px;border-radius:50%;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:900;box-shadow:0 2px 5px rgba(0,0,0,.4)">!</div>`
  });
  L.marker(z.coords, { icon }).addTo(map)
    .bindPopup(`<b>${zoneBadge(z)}</b><br>${z.name}<br><b>Depth:</b> ${depthText(z)}<br><b>Tip:</b> ${z.advice}<br><small>Updated ${z.updated}</small>`)
    .on("click", () => { showSummaryCard(z); updateWeather(z.coords[0], z.coords[1], shortName(z)); });
});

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

window.previewDetour = async (id) => {
  const z = floodZones.find((f) => f.id === id);
  if (!z?.detour) return;
  const start = [userPos.lat, userPos.lon];
  const v = vehicle();

  let routeToUserDest = false;
  if (lastDest) {
    const end = [lastDest.lat, lastDest.lon];
    const directTrip = kmBetween(start, end);
    const viaFlood = kmBetween(start, z.coords) + kmBetween(z.coords, end);
    if (viaFlood <= directTrip * 1.45 + 3) {
      routeToUserDest = true;
    }
  }

  try {
    if (routeToUserDest) {
      const end = [lastDest.lat, lastDest.lon];
      const candidates = (z.bypasses?.length ? z.bypasses : [[z.detour[1]]]).map((wpts) => [start, ...wpts, end]);
      let safeRoute = null;
      for (const pts of candidates) {
        const r = await getRoute(pts, true);
        if (r && !assess(r.coords, v, end).blocked.length) {
          safeRoute = r;
          break;
        }
      }
      if (!safeRoute) {
        const found = await findSafeRoutes(start, end, [z], v, routeToken);
        if (found.length) safeRoute = found[0].r;
      }
      if (!safeRoute) {
        return $("incident-card").insertAdjacentHTML("beforeend", `<p style="color:#b91c1c;margin-top:6px"><b>⛔ No flood-free detour found to ${esc(lastDest.name)}.</b></p>`);
      }
      if (detourLine) map.removeLayer(detourLine);
      const m = mins({ r: safeRoute, caution: [] }, v);
      detourLine = L.polyline(safeRoute.coords, { color: "#16a34a", weight: 6, dashArray: "12, 8" }).addTo(map)
        .bindPopup(`<b>Safe Detour to ${esc(lastDest.name)}</b><br>📏 ${safeRoute.km} km · ⏱️ <b>${fmtTime(m)} away</b>`).openPopup();
      setFollowMode(false);
      map.fitBounds(detourLine.getBounds(), { padding: [50, 50] });
    } else {
      const bypassRoute = await getRoute(z.detour, true);
      if (!bypassRoute) return;
      if (detourLine) map.removeLayer(detourLine);
      detourLine = L.polyline(bypassRoute.coords, { color: "#16a34a", weight: 6, dashArray: "12, 8" }).addTo(map)
        .bindPopup(`<b>Local Bypass Around ${esc(shortName(z))}</b><br>${z.advice}${lastDest ? `<br><small>✅ Note: Not on your route to ${esc(lastDest.name)}.</small>` : ""}`).openPopup();
      setFollowMode(false);
      map.fitBounds(detourLine.getBounds(), { padding: [60, 60] });
    }
  } catch (err) {
    $("incident-card").insertAdjacentHTML("beforeend", `<p>Detour unavailable: ${esc(err.message)}</p>`);
  }
};

window.focusZone = (id) => {
  const z = floodZones.find((f) => f.id === id);
  if (z) {
    setFollowMode(false);
    map.flyTo(z.coords, 14);
    showSummaryCard(z);
  }
};

/* ================= 6. DRIVER VS COMMUTER ================= */
function setMode(commuter) {
  $("btn-commuter").classList.toggle("active", commuter);
  $("btn-driver").classList.toggle("active", !commuter);
  $("commuter-panel").classList.toggle("hidden", !commuter);
  if (commuter) renderTransit($("corridor-filter").value);
}
$("btn-driver").onclick = () => setMode(false);
$("btn-commuter").onclick = () => setMode(true);

const transitRoutes = [
  { group: "bukidnon",   name: "Maramag – Valencia – Malaybalay – CDO Bus", status: "REROUTED (+45m)", color: "#b91c1c", note: "Pulangi River overflow at Valencia (Batangan) & Musuan; buses taking bypass.", zone: "valencia" },
  { group: "bukidnon",   name: "Malaybalay – Manolo Fortich – Agora Bus",   status: "CAUTION (+20m)",  color: "#d97706", note: "Riverbank water at Sumpong (Malaybalay) & runoff at Mangima Canyon.",          zone: "malaybalay" },
  { group: "cdo-city",   name: "Agora – Limketkai – Divisoria Jeep",        status: "REROUTED",        color: "#b91c1c", note: "CM Recto closed; diverting via Hayes St.",                                      zone: "recto" },
  { group: "iligan",     name: "Bulua – Iligan Bus",                        status: "DELAYED",         color: "#b91c1c", note: "Kauswagan Hwy & Mandulog Bridge flooded.",                                      zone: "kauswagan" },
  { group: "misor-east", name: "Puerto – Tagoloan Jeep",                    status: "CAUTION",         color: "#d97706", note: "Monitor Tagoloan River bridge levels.",                                         zone: "recto" }
];

function renderTransit(filter) {
  const items = filter === "all" ? transitRoutes : transitRoutes.filter((t) => t.group === filter);
  $("transit-list").innerHTML = items.map((t) => `
    <div class="transit-item" onclick="focusZone('${t.zone}')">
      <div style="display:flex;justify-content:space-between;font-weight:700"><span>${t.name}</span><span style="color:${t.color}">${t.status}</span></div>
      <p style="font-size:12px;color:#556;margin-top:3px">${t.note}</p>
    </div>`).join("") || `<p>No reports for this corridor.</p>`;
}
$("corridor-filter").onchange = (e) => renderTransit(e.target.value);

/* ================= 7. STRICT FLOOD-FREE ROUTING & BROKEN GREEN DETOURS ================= */
/* =================Uses OSRM Routing engine ================= */
/* =================Section 7 (Finish Route Drawing) ================= */
async function getRoutes(points, { alt = false, steps = false } = {}) {
  const q = points.map((p) => `${p[1]},${p[0]}`).join(";");
  const data = await fetchJSON(`https://router.project-osrm.org/route/v1/driving/${q}?overview=full&geometries=geojson&alternatives=${alt}&steps=${steps}`);
  return (data.routes || []).map((r) => ({
    pts: points,
    coords: r.geometry.coordinates.map((c) => [c[1], c[0]]),
    km: Math.round(r.distance / 100) / 10,
    mins: Math.max(1, Math.round(r.duration / 60)),
    steps: steps ? r.legs.flatMap((l, i) => l.steps.filter((s) => s.maneuver.type !== "arrive" || i === r.legs.length - 1)) : null
  }));
}
const getRoute = async (points, steps = false) => (await getRoutes(points, { steps }))[0] || null;

const kmBetween = (a, b) => L.latLng(a).distanceTo(L.latLng(b)) / 1000;

function densifyCoords(coords, stepMeters = 25) {
  const dense = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const a = L.latLng(coords[i]), b = L.latLng(coords[i + 1]);
    const dist = a.distanceTo(b);
    const steps = Math.max(1, Math.ceil(dist / stepMeters));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push([a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t]);
    }
  }
  if (coords.length) dense.push(coords[coords.length - 1]);
  return dense;
}

function assess(coords, v, destEnd = null) {
  const dense = densifyCoords(coords, 25);
  const hits = floodZones.filter((z) => {
    const zCenter = L.latLng(z.coords);
    if (destEnd && zCenter.distanceTo(L.latLng(destEnd)) <= z.radius - 15) return true;
    return dense.some((pt) => zCenter.distanceTo(pt) <= z.radius + 10);
  });
  return {
    blocked: hits.filter((z) => z.depthFt > v.maxFt).sort((a, b) => b.depthFt - a.depthFt),
    caution: hits.filter((z) => z.depthFt <= v.maxFt)
  };
}

const inAnyZone = (p) => floodZones.some((z) => L.latLng(z.coords).distanceTo(L.latLng(p)) <= z.radius + 30);

function offsetPoint([lat, lon], km, bearing) {
  const R = 6371, rad = Math.PI / 180, b = bearing * rad, la = lat * rad, d = km / R;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lon * rad + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [la2 / rad, lo2 / rad];
}

async function findSafeRoutes(start, end, blockedZones, v, token) {
  const direct = kmBetween(start, end);
  const candidatePaths = [];

  blockedZones.forEach((z) => {
    if (z.bypasses?.length) {
      z.bypasses.forEach((wpts) => {
        if (!wpts.some(inAnyZone)) candidatePaths.push([start, ...wpts, end]);
      });
    }
  });

  const vias = [];
  blockedZones.slice(0, 3).forEach((z) => {
    RING_KM.forEach((extra) => {
      for (let b = 0; b < 360; b += 30) {
        vias.push(offsetPoint(z.coords, z.radius / 1000 + extra, b));
      }
    });
  });

  vias.filter((p) => !inAnyZone(p))
    .map((p) => ({ p, cost: kmBetween(start, p) + kmBetween(p, end) }))
    .filter((c) => c.cost <= direct * 2.8 + 6)
    .sort((a, b) => a.cost - b.cost)
    .slice(0, MAX_CANDIDATES)
    .forEach((c) => candidatePaths.push([start, c.p, end]));

  const results = await Promise.allSettled(candidatePaths.map((pts) => getRoute(pts)));
  if (token !== routeToken) return [];

  const found = [];
  results.forEach((res) => {
    const r = res.status === "fulfilled" && res.value;
    if (!r) return;
    const a = { r, ...assess(r.coords, v, end) };
    if (!a.blocked.length && !found.some((f) => Math.abs(f.r.km - r.km) < 0.35)) {
      found.push(a);
    }
  });
  return found.sort((a, b) => a.r.km - b.r.km).slice(0, MAX_SAFE);
}

/* ----- Time & ETA helpers ----- */
const rainFactor = () => (currentRain >= HEAVY_RAIN_MM ? 1.3 : currentRain >= 2.5 ? 1.15 : 1);
const mins = (a, v) => Math.max(1, Math.round((v.kmh ? (a.r.km / v.kmh) * 60 : a.r.mins * v.speedFactor) * rainFactor() + a.caution.length * 5));
const fmtTime = (m) => (m >= 60 ? `${Math.floor(m / 60)} hr${m >= 120 ? "s" : ""}${m % 60 ? ` ${m % 60} min${m % 60 > 1 ? "s" : ""}` : ""}` : `${m} min${m > 1 ? "s" : ""}`);
const arriveAt = (m) => new Date(Date.now() + m * 60000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

const TURNS = { left: "Turn left", right: "Turn right", "slight left": "Bear left", "slight right": "Bear right", "sharp left": "Sharp left", "sharp right": "Sharp right", straight: "Continue straight", uturn: "Make a U-turn" };
const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
function stepText(s) {
  const m = s.maneuver, road = s.name ? ` onto ${esc(s.name)}` : "";
  if (m.type === "depart") return `Head ${COMPASS[Math.round(m.bearing_after / 45) % 8]}${s.name ? ` on ${esc(s.name)}` : ""}`;
  if (m.type === "arrive") return "Arrive at your destination";
  if (m.type === "roundabout" || m.type === "rotary") return `At the roundabout, take exit ${m.exit || ""}${road}`;
  return (TURNS[m.modifier] || "Continue") + road;
}
const directionsHTML = (r) => r.steps?.length
  ? `<details style="margin-top:8px"><summary style="cursor:pointer"><b>🧭 Directions (${r.steps.length} steps)</b></summary>
      <ol style="margin:6px 0 0 18px;padding:0;max-height:160px;overflow:auto">${r.steps.map((s) => `<li>${stepText(s)} <small>(${fmtDist(s.distance)})</small></li>`).join("")}</ol></details>`
  : "";

const draw = (coords, color, weight, dash) => L.polyline(coords, { color, weight, dashArray: dash }).addTo(map);

function showArrival(name, end, a, v) {
  const m = a && mins(a, v);
  const label = a ? `⏱️ <b>${fmtTime(m)} away</b> · ETA ${arriveAt(m)}` : "⛔ No safe route";
  destMarker = L.marker(end, {
    icon: L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 26], html: `<div style="font-size:26px;filter:drop-shadow(0 2px 2px rgba(0,0,0,.4))">📍</div>` })
  }).addTo(map).bindTooltip(`<b>${esc(name)}</b><br>${label}`, { permanent: true, direction: "top", offset: [0, -26] });
  showEta(`<b>${esc(name)}</b><br>${a ? `📏 ${a.r.km} km<br>⏱️ <b>${fmtTime(m)} away</b> (${v.icon})<br>🕒 Arrive around <b>${arriveAt(m)}</b>` : label}`);
}

function stopSim(reset = true) {
  clearInterval(simTimer);
  simTimer = null;
  $("btn-simulate").textContent = SIM_LABEL;
  if (reset) {
    userMarker.setLatLng([userPos.lat, userPos.lon]);
    accuracyRing.setLatLng([userPos.lat, userPos.lon]);
  }
}

async function planRoute(name, lat, lon, silentReroute = false) {
  const token = ++routeToken, v = vehicle(), box = $("route-summary"), safeName = esc(name);
  const start = [userPos.lat, userPos.lon], end = [lat, lon];
  lastDest = { name, lat, lon };

  if (!silentReroute) {
    box.className = "route-summary";
    box.classList.remove("hidden");
    box.innerHTML = `Finding safest route & travel time to <b>${safeName}</b>...`;
  }

  stopSim();
  [primaryLine, detourLine, destMarker, ...altLines].forEach((l) => l && map.removeLayer(l));
  primaryLine = detourLine = destMarker = null; altLines = []; simCoords = [];
  if (!silentReroute) showEta("");
  $("btn-simulate").classList.add("hidden");

  if (!silentReroute) {
    await updateWeather(lat, lon, name);
    if (token !== routeToken) return;
  }

  try {
    const routes = await getRoutes([start, end], { alt: true, steps: true });
    if (token !== routeToken) return;
    if (!routes.length) throw new Error("No driving route found.");

    const scored = routes.map((r) => ({ r, ...assess(r.coords, v, end) }));
    const main = scored[0], flood = main.blocked[0];
    const etaLine = (a) => {
      const m = mins(a, v);
      return `<div style="background:#fff;padding:8px 10px;border-radius:6px;margin-bottom:6px;border-left:4px solid #16a34a">
        <div style="font-size:15px;font-weight:800;color:#0f172a">⏱️ ${fmtTime(m)} away</div>
        <div style="font-size:12px;color:#475569">📏 ${a.r.km} km · ${v.icon} ${v.label} · 🕒 ETA <b>${arriveAt(m)}</b></div>
      </div>`;
    };
    const tail = hasFix ? "" : `<br><small>Starting from Puerto Jct — tap "Refresh GPS" to route from your live location.</small>`;
    let layers, arrival = null;

    if (!flood) {
      const warn = main.caution[0];
      simCoords = main.r.coords; arrival = main;
      primaryLine = draw(simCoords, warn ? "#f97316" : "#2563eb", 5);
      layers = [primaryLine];
      if (warn) showSummaryCard(warn);
      box.className = warn ? "route-summary warn" : "route-summary ok";
      box.innerHTML = etaLine(main) + (warn
        ? `⚠️ <b>Passable with caution:</b> ${shortName(warn)}. ${warn.advice}`
        : `✅ <b>Route Clear:</b> Safe route drawn to <b>${safeName}</b>.`) + tail + directionsHTML(main.r);
    } else {
      showSummaryCard(flood);
      primaryLine = draw(main.r.coords, "#dc2626", 5, "8,8");
      layers = [primaryLine];

      let safes = scored.slice(1).filter((a) => !a.blocked.length);
      if (!safes.length) safes = await findSafeRoutes(start, end, main.blocked, v, token);
      if (token !== routeToken) return;

      if (safes.length) {
        const best = safes[0];
        if (!best.r.steps) best.r.steps = (await getRoute(best.r.pts, true).catch(() => null))?.steps;
        if (token !== routeToken) return;
        simCoords = best.r.coords; arrival = best;

        detourLine = draw(simCoords, "#16a34a", 6, "12, 8")
          .bindPopup(`<b>Safest Detour (Flood-Free)</b><br>📏 ${best.r.km} km · ⏱️ ${fmtTime(mins(best, v))} away`);

        altLines = safes.slice(1).map((a, i) =>
          draw(a.r.coords, "#15803d", 5, "6, 10")
            .bindPopup(`<b>Alternative Safe Route ${i + 2}</b><br>📏 ${a.r.km} km · ⏱️ ${fmtTime(mins(a, v))} away`)
        );

        layers.push(detourLine, ...altLines);
        box.className = "route-summary ok";
        box.innerHTML = etaLine(best) +
          `⚠️ <b>${flood.name}</b> (${depthText(flood)}) is blocked.<br><b>Safe flood-free detour shown in broken green</b> (${best.r.km} km vs ${main.r.km} km direct).` +
          (altLines.length ? `<br>🟢 <b>${altLines.length} more safe route option${altLines.length > 1 ? "s" : ""}</b> also shown in broken green.` : "") +
          tail + directionsHTML(best.r);
      } else {
        box.className = "route-summary warn";
        box.innerHTML = `⛔ <b>No safe route:</b> ${flood.name} is flooded (${depthText(flood)}).<br>${flood.advice}${tail}`;
      }
    }
    showArrival(name, end, arrival, v);
    layers.push(destMarker, userMarker);
    if (!silentReroute) {
      setFollowMode(false);
      map.fitBounds(L.featureGroup(layers).getBounds(), { padding: [60, 60] });
    }
    if (simCoords.length) $("btn-simulate").classList.remove("hidden");
  } catch (err) {
    if (token !== routeToken) return;
    box.className = "route-summary warn";
    box.innerHTML = `<b>Routing Error:</b> ${esc(err.message)}`;
  }
}

/* ================= 8. SEARCH BAR, CHIPS & MAP CLICK ================= */

const form = $("route-form"), input = $("destination-input"), errBox = $("input-error");
const showError = (msg) => { input.classList.add("invalid"); errBox.textContent = msg; errBox.classList.remove("hidden"); };
const clearError = () => { input.classList.remove("invalid"); errBox.classList.add("hidden"); suggestBox.classList.add("hidden"); };

const suggestBox = document.createElement("div");
suggestBox.className = "suggestions hidden";
errBox.after(suggestBox);

async function searchRegion10(q) {
  const all = await fetchJSON(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=8&countrycodes=ph&viewbox=${R10_VIEWBOX}&bounded=1&q=${encodeURIComponent(q)}`);
  const unique = all.filter((r, i) => all.findIndex((x) => x.display_name === r.display_name) === i);
  const r10 = unique.filter((r) => { const c = r.address?.["ISO3166-2-lvl3"]; return !c || c === "PH-10"; });
  return r10.length ? r10 : unique;
}

const pickPlace = (r) => {
  clearError();
  const label = r.display_name.split(",")[0];
  input.value = label;
  planRoute(label, parseFloat(r.lat), parseFloat(r.lon));
};

form.onsubmit = async (e) => {
  e.preventDefault();
  clearError();
  const q = input.value.trim();
  const hub = HUBS.find((h) => h[0].toLowerCase().startsWith(q.toLowerCase()));
  if (q.length >= 3 && hub) return planRoute(hub[0], hub[1], hub[2]);
  if (q.length < 3 || /^[^a-zA-Z]+$/.test(q)) return showError("Please enter a destination in Northern Mindanao (e.g. Valencia, Malaybalay, Iligan).");

  try {
    const res = await searchRegion10(q);
    if (!res.length) throw new Error(`"${q}" not found in Region 10. Try adding the city, e.g. "${q}, Cagayan de Oro".`);
    if (res.length === 1) return pickPlace(res[0]);
    suggestBox.innerHTML = `<p style="font-size:12px;color:#556">Did you mean:</p>` + res.map((r, i) => {
      const p = r.display_name.split(",");
      return `<button type="button" class="suggestion" data-i="${i}"><b>${esc(p[0])}</b><small>${esc(p.slice(1, 4).join(","))}</small></button>`;
    }).join("");
    suggestBox.classList.remove("hidden");
    suggestBox.onclick = (ev) => { const b = ev.target.closest(".suggestion"); if (b) pickPlace(res[+b.dataset.i]); };
  } catch (err) { showError(err.message); }
};

map.on("click", async (e) => {
  const { lat, lng } = e.latlng;
  if (!inRegion10(lat, lng)) return showError("That spot is outside Region 10 (Northern Mindanao).");
  clearError();
  let name = `Pinned spot (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  try {
    const g = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=16&lat=${lat}&lon=${lng}`);
    name = g.name || g.display_name?.split(",")[0] || name;
  } catch {}
  input.value = name;
  planRoute(name, lat, lng);
});

document.querySelectorAll(".chip").forEach((btn) => {
  btn.onclick = (e) => {
    e.preventDefault();
    clearError();
    input.value = btn.dataset.dest;
    planRoute(btn.dataset.dest, parseFloat(btn.dataset.lat), parseFloat(btn.dataset.lon));
  };
});

/* ================= 9. ROUTE SIMULATION/Driving Simulation ================= */
$("btn-simulate").onclick = () => {
  if (simTimer) return stopSim();
  if (!simCoords.length) return;
  let i = 0;
  const step = Math.max(1, Math.floor(simCoords.length / 40));
  $("btn-simulate").textContent = "⏹ Stop Simulation";
  simTimer = setInterval(() => {
    if (i >= simCoords.length) return stopSim(false);
    const p = simCoords[i];
    userMarker.setLatLng(p);
    accuracyRing.setLatLng(p);
    map.panTo(p);
    i += step;
  }, 350);
};

/* ================= 10. INIT,Loads the commuter bus and jeepney list, Finds your GPS location, Refreshes the weather every 10 mins================= */
renderTransit("all");
locateMe();
setInterval(() => updateWeather(weatherLoc.lat, weatherLoc.lon, weatherLoc.name), WEATHER_REFRESH_MS);
