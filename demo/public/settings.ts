export const upstreamDesk = 'http://desk:3000';
export const guestEmail = 'besuch@example.test';
export const seedAdminEmail = 'verwaltung@example.test';

export function demoOrigin(value: string | undefined) {
  const url = value && URL.parse(value);
  if (!url || url.origin !== value ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
    throw new Error('DESK_DEMO_ORIGIN als eigene HTTPS-Origin oder lokale HTTP-Origin ohne Pfad angeben.');
  }
  return url.origin;
}
