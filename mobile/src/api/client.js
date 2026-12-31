import AsyncStorage from '@react-native-async-storage/async-storage';

let _baseUrl = '';
let _accessToken = '';
let _refreshToken = '';
let _onAuthFailure = null;
let _refreshingPromise = null;

export function configureApiClient({ baseUrl, accessToken, refreshToken, onAuthFailure }) {
  if (baseUrl !== undefined) _baseUrl = String(baseUrl || '').replace(/\/+$/, '');
  if (accessToken !== undefined) _accessToken = accessToken || '';
  if (refreshToken !== undefined) _refreshToken = refreshToken || '';
  if (onAuthFailure !== undefined) _onAuthFailure = onAuthFailure;
}

async function tryRefreshToken() {
  if (!_refreshToken || !_baseUrl) return false;
  if (_refreshingPromise) return _refreshingPromise;
  _refreshingPromise = (async () => {
    try {
      const res = await fetch(`${_baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: _refreshToken }),
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (!data?.access_token) return false;
      _accessToken = data.access_token;
      if (data.refresh_token) _refreshToken = data.refresh_token;
      await AsyncStorage.setItem('onchatt_auth_token', _accessToken).catch(() => {});
      if (_refreshToken) {
        await AsyncStorage.setItem('onchatt_refresh_token', _refreshToken).catch(() => {});
      }
      return true;
    } catch {
      return false;
    } finally {
      _refreshingPromise = null;
    }
  })();
  return _refreshingPromise;
}

export async function apiFetch(pathOrUrl, options = {}) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${_baseUrl}${pathOrUrl}`;
  const headers = { ...(options.headers || {}) };
  if (_accessToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${_accessToken}`;
  }
  let res = await fetch(url, { ...options, headers });
  if (res.status === 401 && _refreshToken) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      headers.Authorization = `Bearer ${_accessToken}`;
      res = await fetch(url, { ...options, headers });
    } else {
      _onAuthFailure?.();
    }
  }
  return res;
}
