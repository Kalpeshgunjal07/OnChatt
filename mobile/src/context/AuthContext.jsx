import { createContext, useContext, useMemo, useState } from 'react';
import { configureApiClient } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children, initialToken = '', initialUser = null }) {
  const [token, setToken] = useState(initialToken);
  const [user, setUser] = useState(initialUser);

  const value = useMemo(
    () => ({
      token,
      user,
      setAuth: (nextToken, nextUser, refreshToken) => {
        setToken(nextToken || '');
        setUser(nextUser || null);
        configureApiClient({ accessToken: nextToken || '', refreshToken });
      },
      clearAuth: () => {
        setToken('');
        setUser(null);
        configureApiClient({ accessToken: '', refreshToken: '' });
      },
    }),
    [token, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
