/**
 * Where API requests go. The web app talks to its own origin with a cookie
 * session; the Android app is served from the device and talks to the notes
 * server directly with a bearer token. Workers receive the target in their
 * binding, since they cannot read the main thread's state.
 */
export interface ApiTarget {
  origin: string;
  token: string;
}

let target: ApiTarget | undefined;

export const setApiTarget = (next: ApiTarget | undefined) => {
  target = next;
};
export const apiTarget = () => target;

export const apiUrl = (path: string) =>
  target ? new URL(path, target.origin).href : path;

export const apiAuthorization = (): Record<string, string> =>
  target ? { Authorization: `Bearer ${target.token}` } : {};

export const apiHeaders = (headers?: HeadersInit) => {
  const merged = new Headers(headers);
  if (target) merged.set('Authorization', `Bearer ${target.token}`);
  return merged;
};

export const apiFetch = (path: string, init: RequestInit = {}) => {
  if (!target) return fetch(path, init);
  return fetch(apiUrl(path), {
    ...init,
    headers: apiHeaders(init.headers),
    credentials: 'omit',
  });
};
