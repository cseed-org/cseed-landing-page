/** Is `Authorization` exactly `Bearer <token>`? Compared in constant time. */
export async function hasBearerToken(request, token) {
  const digest = async (value) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [actual, expected] = await Promise.all([
    digest(request.headers.get('Authorization') || ''),
    digest(`Bearer ${token}`),
  ]);
  let different = 0;
  for (let i = 0; i < actual.length; i++) different |= actual[i] ^ expected[i];
  return different === 0;
}
