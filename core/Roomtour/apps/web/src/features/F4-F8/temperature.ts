/** In its own file with no imports, so that the tests can read it. */
export const temperature = (celsius: number, units: "metric" | "imperial") =>
  units === "metric" ? `${Math.round(celsius)} °C` : `${Math.round(celsius * 1.8 + 32)} °F`;
