// Map layers: base maps and overlays from free / open sources, plus slope-angle,
// hillshade and sun-and-shade layers computed in the browser from open elevation tiles
// (AWS Terrain Tiles, Terrarium encoding). Pure math is exported for tests.

const RAD = Math.PI / 180;

export const BASES = [
  { id: "dark", name: "Dark", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", max: 19, dark: true,
    attr: "&copy; OpenStreetMap contributors" },
  { id: "streets", name: "Streets", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", max: 19,
    attr: "&copy; OpenStreetMap contributors" },
  { id: "satellite", name: "Satellite", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", max: 19,
    attr: "Imagery &copy; Esri, Maxar, Earthstar Geographics" },
  { id: "topo", name: "Topo", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", max: 17, sub: "abc",
    attr: "&copy; OpenTopoMap (CC-BY-SA), OpenStreetMap contributors, SRTM" },
  { id: "usgs", name: "USGS Topo", url: "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}", max: 16,
    attr: "USGS The National Map" },
  { id: "today", name: "Today from space", daily: true, max: 9,
    url: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/{date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg",
    attr: "NASA GIBS (VIIRS NOAA-20), daily" },
];

export const OVERLAYS = [
  { id: "slope", name: "Slope angle", note: "27° and up, in avalanche bands" },
  { id: "sun", name: "Sun & shade", note: "Shadows for the time you pick" },
  { id: "hillshade", name: "Hillshade" },
  { id: "radar", name: "Weather radar", note: "Latest radar (RainViewer)" },
  { id: "heat", name: "Where people skate" },
];

export const TERRAIN_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const TERRAIN_MAX_ZOOM = 14;

// Terrarium pixel -> metres
export function terrariumElevation(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

// Ground size of one pixel of a 256-px Web Mercator tile at zoom z and latitude lat.
export function metersPerPixel(lat, z) {
  return (40075016.686 * Math.cos(lat * RAD)) / 2 ** z / 256;
}

// Slope (degrees) and aspect (radians, clockwise from north, the way the slope faces)
// from the elevations around a cell: a b c / d e f / g h i (Horn's method).
export function slopeAspect(a, b, c, d, f, g, h, i, cell) {
  const dzdx = ((c + 2 * f + i) - (a + 2 * d + g)) / (8 * cell);
  const dzdy = ((g + 2 * h + i) - (a + 2 * b + c)) / (8 * cell); // y grows southward
  const slope = Math.atan(Math.hypot(dzdx, dzdy)) / RAD;
  const aspect = Math.atan2(-dzdx, dzdy); // downhill direction, clockwise from north
  return { slope, aspect: (aspect + 2 * Math.PI) % (2 * Math.PI) };
}

// Avalanche-terrain colors (as on most backcountry maps): null under 27°.
export function slopeColor(deg) {
  if (deg < 27) return null;
  if (deg < 30) return [242, 230, 80];
  if (deg < 32) return [245, 190, 60];
  if (deg < 35) return [240, 135, 40];
  if (deg < 40) return [225, 50, 30];
  if (deg < 46) return [160, 30, 125];
  if (deg < 51) return [80, 45, 140];
  return [30, 30, 30];
}

// Sun position (SunCalc's formulas): azimuth radians clockwise from north, altitude radians.
export function sunPosition(date, lat, lon) {
  const dayMs = 86400000, J1970 = 2440588, J2000 = 2451545;
  const d = date.valueOf() / dayMs - 0.5 + J1970 - J2000;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const e = RAD * 23.4397;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const lw = RAD * -lon, phi = RAD * lat;
  const H = RAD * (280.16 + 360.9856235 * d) - lw - ra;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const azS = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)); // from south
  return { azimuth: (azS + Math.PI) % (2 * Math.PI), altitude: alt };
}

// How lit a slope is by the sun (0 dark .. 1 full), ignoring cast shadows.
export function illumination(slopeDeg, aspect, sun) {
  if (sun.altitude <= 0) return 0;
  const z = Math.PI / 2 - sun.altitude, s = slopeDeg * RAD;
  return Math.max(0, Math.cos(z) * Math.cos(s) + Math.sin(z) * Math.sin(s) * Math.cos(sun.azimuth - aspect));
}

// ---- browser-only: Leaflet layers built on canvas tiles ----

const tileCache = new Map(); // "z/x/y" -> Promise<Float32Array(256*256) | null>
function loadTerrain(z, x, y) {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  if (y < 0 || y >= n) return Promise.resolve(null);
  const key = `${z}/${x}/${y}`;
  if (!tileCache.has(key)) {
    tileCache.set(key, new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const c = document.createElement("canvas"); c.width = c.height = 256;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, 256, 256).data;
        const out = new Float32Array(256 * 256);
        for (let i = 0; i < out.length; i++) out[i] = terrariumElevation(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
        resolve(out);
      };
      img.onerror = () => resolve(null);
      img.src = TERRAIN_URL.replace("{z}", z).replace("{x}", x).replace("{y}", y);
    }));
    if (tileCache.size > 400) tileCache.delete(tileCache.keys().next().value);
  }
  return tileCache.get(key);
}

// The 3x3 block of elevation tiles around (x, y) as one 768x768 grid (edges repeat
// the centre tile where a neighbour is missing).
async function terrainBlock(z, x, y) {
  const tiles = await Promise.all([-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => loadTerrain(z, x + dx, y + dy))));
  if (!tiles[4]) return null;
  const W = 768, grid = new Float32Array(W * W);
  for (let ty = 0; ty < 3; ty++) for (let tx = 0; tx < 3; tx++) {
    const t = tiles[ty * 3 + tx] || tiles[4];
    for (let r = 0; r < 256; r++) grid.set(t.subarray(r * 256, r * 256 + 256), (ty * 256 + r) * W + tx * 256);
  }
  return grid;
}

function tileLat(z, y) {
  const n = Math.PI - (2 * Math.PI * (y + 0.5)) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

// mode: "slope" | "hillshade" | "sun"; getTime() -> Date (for "sun")
export function terrainLayer(L, mode, getTime) {
  const Layer = L.GridLayer.extend({
    createTile(coords, done) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const tz = Math.min(coords.z, TERRAIN_MAX_ZOOM);
      const scale = 2 ** (coords.z - tz); // overzoom: draw a part of a coarser tile
      const tx = Math.floor(coords.x / scale), ty = Math.floor(coords.y / scale);
      const ox = (coords.x % scale) * (256 / scale), oy = (coords.y % scale) * (256 / scale);
      terrainBlock(tz, tx, ty).then((grid) => {
        if (!grid) { done(null, canvas); return; }
        const lat = tileLat(tz, ty);
        const cell = metersPerPixel(lat, tz);
        const W = 768, g = canvas.getContext("2d"), img = g.createImageData(256, 256), o = img.data;
        const sun = mode === "sun" ? sunPosition(getTime(), lat, ((tx + 0.5) / 2 ** tz) * 360 - 180) : null;
        const lightSun = { azimuth: 315 * RAD, altitude: 45 * RAD }; // classic hillshade light
        const E = (cx, cy) => grid[cy * W + cx];
        // cast shadows: march from each pixel toward the sun across the 3x3 block
        const shadowAt = (cx, cy, h) => {
          if (!sun || sun.altitude <= 0) return true;
          const sx = Math.sin(sun.azimuth), sy = -Math.cos(sun.azimuth), rise = Math.tan(sun.altitude) * cell;
          for (let step = 2; step < 256; step += 2) {
            const px = Math.round(cx + sx * step), py = Math.round(cy + sy * step);
            if (px < 0 || py < 0 || px >= W || py >= W) return false;
            if (E(px, py) > h + rise * step) return true;
          }
          return false;
        };
        for (let py = 0; py < 256; py++) for (let px = 0; px < 256; px++) {
          const cx = 256 + Math.floor(ox + px / scale), cy = 256 + Math.floor(oy + py / scale);
          const { slope, aspect } = slopeAspect(E(cx - 1, cy - 1), E(cx, cy - 1), E(cx + 1, cy - 1), E(cx - 1, cy),
            E(cx + 1, cy), E(cx - 1, cy + 1), E(cx, cy + 1), E(cx + 1, cy + 1), cell);
          const k = (py * 256 + px) * 4;
          if (mode === "slope") {
            const col = slopeColor(slope);
            if (col) { o[k] = col[0]; o[k + 1] = col[1]; o[k + 2] = col[2]; o[k + 3] = 150; }
          } else if (mode === "hillshade") {
            const v = illumination(slope, aspect, lightSun);
            const dark = Math.max(0, 0.75 - v); // shade only, flat ground stays clear
            o[k + 3] = Math.round(dark * 220);
          } else {
            const lit = shadowAt(cx, cy, E(cx, cy)) ? 0 : illumination(slope, aspect, sun);
            if (lit < 0.35) { o[k] = 10; o[k + 1] = 20; o[k + 2] = 60; o[k + 3] = Math.round((0.35 - lit) / 0.35 * 170); }
            else { o[k] = 255; o[k + 1] = 210; o[k + 2] = 90; o[k + 3] = Math.round(Math.min(1, (lit - 0.35) * 1.6) * 70); }
          }
        }
        g.putImageData(img, 0, 0);
        done(null, canvas);
      });
      return canvas;
    },
  });
  return new Layer({ minZoom: mode === "slope" ? 9 : 6, maxZoom: 19, opacity: 1, updateWhenZooming: false,
    attribution: "Elevation: AWS Terrain Tiles (Mapzen, USGS 3DEP and others)" });
}

// Latest radar frame from RainViewer's free API.
export async function radarLayer(L) {
  const r = await fetch("https://api.rainviewer.com/public/weather-maps.json").then((x) => x.json());
  const frame = r.radar.past[r.radar.past.length - 1];
  return L.tileLayer(`${r.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: 0.7, maxNativeZoom: 7, maxZoom: 19,
    attribution: `Radar &copy; RainViewer, ${new Date(frame.time * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` });
}

export function baseLayer(L, base, date = new Date()) {
  const day = new Date(date.getTime() - 86400000).toISOString().slice(0, 10); // yesterday: today's pass may not be in yet
  return L.tileLayer(base.url.replace("{date}", day), {
    maxZoom: 19, maxNativeZoom: base.max, subdomains: base.sub || "abc", attribution: base.attr,
    className: base.dark ? "tiles-dark" : "tiles-plain",
  });
}
