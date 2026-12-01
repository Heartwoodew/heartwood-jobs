// Latest Sentinel-2 scene for a lot. Element84 Earth Search is a public STAC
// index of Copernicus Sentinel-2 COGs on AWS. No key. Copernicus licence.

export const STAC_SEARCH = "https://earth-search.aws.element84.com/v1/search";
export const COPERNICUS_CREDIT = "Contains modified Copernicus Sentinel data";

export function lotBox(lat, lng, rings) {
  const pts = [];
  for (const ring of rings || []) for (const pair of ring || []) {
    if (pair && pair.length >= 2) pts.push(pair);
  }
  if (!pts.length && Number.isFinite(+lat) && Number.isFinite(+lng)) {
    const d = 0.0015;
    return { west: +lng - d, south: +lat - d, east: +lng + d, north: +lat + d };
  }
  if (!pts.length) return null;
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const [la, ln] of pts) {
    west = Math.min(west, ln); east = Math.max(east, ln);
    south = Math.min(south, la); north = Math.max(north, la);
  }
  const pad = 0.0004;
  return { west: west - pad, south: south - pad, east: east + pad, north: north + pad };
}

export function searchBody(box) {
  if (!box) return null;
  return {
    collections: ["sentinel-2-l2a"],
    bbox: [box.west, box.south, box.east, box.north],
    limit: 8,
    query: { "eo:cloud_cover": { lt: 40 } },
    sortby: [{ field: "properties.datetime", direction: "desc" }],
  };
}

export function pickScene(json) {
  const features = (json && json.features) || [];
  const ranked = features.filter(f => f && f.properties && f.assets).slice().sort((a, b) => {
    return String(b.properties.datetime || "").localeCompare(String(a.properties.datetime || ""));
  });
  const scene = ranked.find(f => Number(f.properties["eo:cloud_cover"]) <= 30) || ranked[0];
  if (!scene) return null;
  const assets = scene.assets || {};
  const preview = (assets.thumbnail && assets.thumbnail.href) || (assets.rendered_preview && assets.rendered_preview.href) || "";
  return {
    id: String(scene.id || ""),
    datetime: String(scene.properties.datetime || "").slice(0, 10),
    cloud: Math.round(Number(scene.properties["eo:cloud_cover"]) || 0),
    preview,
  };
}
