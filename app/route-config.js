// Driving order for the dispatch run sheet.
// No device GPS. Positions come from job site addresses and the depot address.
//
// Default provider (no API key):
//   Geocoding — Nominatim (OpenStreetMap), https://nominatim.openstreetmap.org
//   Routing   — public OSRM demo, https://router.project-osrm.org
// Both accept browser requests from a static site. The OSRM demo is a shared
// server: this screen calls it when an admin asks for a suggestion, and job
// geocodes are cached on the job so addresses are not looked up again.
// Straight-line distance is never used as drive time or drive distance.
//
// Optional provider: OpenRouteService (https://openrouteservice.org).
// The live API host is api.heigit.org. api.openrouteservice.org answers 410.
// Best route does not read orsApiKey. The key stays in the routeProxy function
// (secret ORS_API_KEY). Quote travel and Optimise order still use this config
// only when a key is pasted here, and they must use orsUrl rather than the
// old host. Leave the key blank to stay on OSRM.

export const routeConfig = {
  provider: "osrm",
  routingProvider: "osm",
  orsApiKey: "",
  hereApiKey: "",
  nominatimUrl: "https://nominatim.openstreetmap.org/search",
  osrmUrl: "https://router.project-osrm.org",
  orsUrl: "https://api.heigit.org/openrouteservice",
  overpassUrl: "https://overpass-api.de/api/interpreter",
  hereUrl: "https://router.hereapi.com/v8/routes",
};
