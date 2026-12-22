// Lakes with no public access (config.yaml private_lakes): off the map, no forecast or
// reports. Search still finds them, and their page shows the shoreline, the property lines
// and what people say. Data: data/private/ (wildice/access.py). ES module, no DOM;
// tested in node (tests/js/private.test.mjs).

// Kinds of owner around a private lake, in legend order.
export const LAND = {
  private: { fill: "#e0565b", text: "Private" },
  native: { fill: "#f0a92e", text: "Native corporation" },
  public: { fill: "#3f9e46", text: "Public" },
  unclear: { fill: "#8a99a8", text: "Owner not recorded" },
};

// Adds the private lakes to status.lakes (in place of any forecast they still have) and
// returns the map's lakes without them.
export function addPrivate(status, features, index) {
  const ids = new Set();
  for (const p of index || []) {
    ids.add(p.id);
    status.lakes[p.id] = { name: p.name, label: "private", private: true, acres: p.acres, lat: p.lat, lon: p.lon,
      history: [], hazards: [], last_report: null };
  }
  return ids.size ? features.filter((f) => !ids.has(f.properties.id)) : features;
}

// The legend: only the kinds of owner this lake has.
export function landKinds(parcels) {
  const here = new Set((parcels || []).map(([kind]) => kind));
  return Object.keys(LAND).filter((k) => here.has(k));
}
