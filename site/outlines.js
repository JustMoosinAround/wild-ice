// Lake outlines, fetched in tiles as the map needs them (wildice/catalog.py write_map_catalog):
// the map starts from lakes.points.json (no outlines), so a slow connection gets the map
// up first. A tile is 1 degree of latitude by 2 of longitude; lakes of 5,000+ acres share
// the "big" tile. A ring is a flat list of integers, x and y times SCALE, the first point
// whole and each next one as the change from the one before.
export const SCALE = 20000;

export function decodeRing(flat) {
  const pts = [];
  let x = 0, y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x = i ? x + flat[i] : flat[i];
    y = i ? y + flat[i + 1] : flat[i + 1];
    pts.push([x / SCALE, y / SCALE]);
  }
  return pts;
}

// One lake's encoded polygons -> a GeoJSON geometry.
export function decodeOutline(enc) {
  const polys = enc.map((poly) => poly.map(decodeRing));
  return polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys };
}

// Tile keys covering a box (south, west, north, east in degrees).
export function tilesFor(s, w, n, e) {
  const keys = [];
  for (let lat = Math.floor(s); lat <= Math.floor(n); lat++) {
    for (let lon = Math.floor(w / 2) * 2; lon <= Math.floor(e / 2) * 2; lon += 2) keys.push(`${lat}_${lon}`);
  }
  return keys;
}

const tiles = new Map(); // key -> Promise<{id: encoded}>, one fetch per tile
export function loadTile(key, base = "data/outlines/") {
  if (!tiles.has(key)) {
    tiles.set(key, fetch(base + key + ".json")
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => { tiles.delete(key); return {}; })); // no signal: try again next time
  }
  return tiles.get(key);
}
