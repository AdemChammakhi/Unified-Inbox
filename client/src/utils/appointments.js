export function appointmentsUrl(params = {}) {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  const query = new URLSearchParams({ ...params, dayEnd: midnight.toISOString() });
  return "/api/analytics/appointments?" + query;
}
