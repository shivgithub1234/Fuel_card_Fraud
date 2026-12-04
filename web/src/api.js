export async function api(path, options = {}) {
  const key = sessionStorage.getItem("fuel-write-key");
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(key ? { "X-API-Key": key } : {}),
      ...options.headers,
    },
  });
  const body = await response.json();
  if (!response.ok)
    throw new Error(body.details?.join(", ") || body.error || "Request failed");
  return body;
}
export const labels = {
  location_mismatch: "Location mismatch",
  over_capacity: "Over capacity",
  no_fuel_rise: "No fuel rise",
  wrong_fuel: "Wrong fuel",
};
export const money = (n) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n ?? 0);
export const number = (n) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(n ?? 0);
export const date = (t) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(t));
