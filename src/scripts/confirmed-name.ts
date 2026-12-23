// Carries a new member's name from /join/confirm/ to the wall on /join/, once. sessionStorage
// keeps it in this tab and out of the URL, history and server logs.
const KEY = 'cseed-confirmed-name';

// The API's own limits: two names of up to 100 characters, plain text.
function usable(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.trim() !== '' &&
    name.length <= 201 &&
    !/[<>\p{Cc}\u200b\u202a-\u202e\u2066-\u2069\ufeff]/u.test(name)
  );
}

export function keepConfirmedName(name: unknown): boolean {
  if (!usable(name)) return false;
  try {
    sessionStorage.setItem(KEY, name);
    return true;
  } catch {
    return false;
  }
}

export function takeConfirmedName(): string | null {
  try {
    const name = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return usable(name) ? name : null;
  } catch {
    return null;
  }
}
