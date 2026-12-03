/** Ciudades y países usados como centro de búsqueda por defecto. */

function normalize(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[\s_-]+/g, " ");
}

/**
 * Coordenadas aproximadas. No es una lista exhaustiva: acepta cualquier
 * latitude/longitude explícita para buscar en otra zona.
 */
export const LOCATIONS = {
  spain: { name: "España", latitude: 40.0, longitude: -3.5, country: "ES" },
  espana: { name: "España", latitude: 40.0, longitude: -3.5, country: "ES" },
  madrid: { name: "Madrid", latitude: 40.4168, longitude: -3.7038, country: "ES" },
  barcelona: { name: "Barcelona", latitude: 41.3874, longitude: 2.1686, country: "ES" },
  valencia: { name: "Valencia", latitude: 39.4699, longitude: -0.3763, country: "ES" },
  sevilla: { name: "Sevilla", latitude: 37.3891, longitude: -5.9845, country: "ES" },
  malaga: { name: "Málaga", latitude: 36.7213, longitude: -4.4214, country: "ES" },
  bilbao: { name: "Bilbao", latitude: 43.263, longitude: -2.935, country: "ES" },
  zaragoza: { name: "Zaragoza", latitude: 41.6488, longitude: -0.8891, country: "ES" },
  murcia: { name: "Murcia", latitude: 37.9922, longitude: -1.1307, country: "ES" },
  alicante: { name: "Alicante", latitude: 38.3452, longitude: -0.4815, country: "ES" },
  granada: { name: "Granada", latitude: 37.1773, longitude: -3.5986, country: "ES" },
  palma: { name: "Palma", latitude: 39.5696, longitude: 2.6502, country: "ES" },
  "las palmas": { name: "Las Palmas", latitude: 28.1235, longitude: -15.4363, country: "ES" },
  tenerife: { name: "Tenerife", latitude: 28.2916, longitude: -16.6291, country: "ES" },
  portugal: { name: "Portugal", latitude: 39.3999, longitude: -8.2245, country: "PT" },
  lisboa: { name: "Lisboa", latitude: 38.7223, longitude: -9.1393, country: "PT" },
  porto: { name: "Porto", latitude: 41.1579, longitude: -8.6291, country: "PT" },
  italy: { name: "Italia", latitude: 41.8719, longitude: 12.5674, country: "IT" },
  italia: { name: "Italia", latitude: 41.8719, longitude: 12.5674, country: "IT" },
  roma: { name: "Roma", latitude: 41.9028, longitude: 12.4964, country: "IT" },
  milano: { name: "Milano", latitude: 45.4642, longitude: 9.19, country: "IT" },
  france: { name: "France", latitude: 46.2276, longitude: 2.2137, country: "FR" },
  francia: { name: "Francia", latitude: 46.2276, longitude: 2.2137, country: "FR" },
  paris: { name: "París", latitude: 48.8566, longitude: 2.3522, country: "FR" },
};

export function findLocation(name) {
  if (!name) return undefined;
  return LOCATIONS[normalize(name)];
}

/**
 * Resuelve latitud/longitud a partir de parámetros explícitos o de una ciudad.
 * Devuelve también el país sugerido para `search_country`.
 */
export function resolveLocation({ latitude, longitude, city, country }, config) {
  const hasLat = latitude !== undefined && latitude !== null;
  const hasLng = longitude !== undefined && longitude !== null;

  if (hasLat !== hasLng) {
    const error = new Error("latitude y longitude deben indicarse juntas");
    error.code = "INVALID_LOCATION";
    throw error;
  }

  if (hasLat && hasLng) {
    return {
      latitude: Number(latitude),
      longitude: Number(longitude),
      name: city ?? "coordenadas",
      country: country ? String(country).toUpperCase() : guessCountry(Number(latitude), Number(longitude)),
    };
  }

  if (city) {
    const found = findLocation(city);
    if (!found) {
      const error = new Error(
        `Ciudad desconocida: ${city}. Usa latitude/longitude o una de: ${Object.keys(LOCATIONS).slice(0, 12).join(", ")}…`,
      );
      error.code = "UNKNOWN_CITY";
      throw error;
    }
    return { ...found, country: country ? String(country).toUpperCase() : found.country };
  }

  return {
    latitude: config.defaultLatitude,
    longitude: config.defaultLongitude,
    name: config.defaultCity,
    country: (country ? String(country).toUpperCase() : undefined) ?? config.searchCountry,
  };
}

function guessCountry(latitude, longitude) {
  if (latitude >= 36.8 && latitude <= 42.2 && longitude >= -9.6 && longitude <= -7.0) return "PT";
  if (latitude >= 36.5 && latitude <= 43.8 && longitude >= -9.5 && longitude <= 3.4) return "ES";
  if (latitude >= 36.6 && latitude <= 47.1 && longitude >= 6.6 && longitude <= 18.6) return "IT";
  if (latitude >= 41.3 && latitude <= 51.1 && longitude >= -5.2 && longitude <= 9.6) return "FR";
  return undefined;
}
