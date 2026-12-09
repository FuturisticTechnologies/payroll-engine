/** Builds an unsigned JWT-shaped token whose `exp` is `secondsFromNow` away (negative = expired). */
export function fakeJwt(secondsFromNow: number): string {
  const b64 = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const exp = Math.floor(Date.now() / 1000) + secondsFromNow;
  return `${b64({ alg: 'none' })}.${b64({ exp })}.signature`;
}
