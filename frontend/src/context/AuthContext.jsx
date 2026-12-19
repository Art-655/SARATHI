import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import Cookies from 'js-cookie';
import botApi, {
  getAuthToken,
  setAuthToken,
  clearAuthStorage,
  AUTH_TOKEN_KEY,
} from '../services/botApi';

const AuthContext = createContext(null);

function isTokenStructurallyValid(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (!payload?.sub || !payload?.exp) return false;
    return payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  const validateSession = useCallback(async () => {
    // Always remove legacy plain-JSON session cookie so it can never fake auth
    Cookies.remove('sarathi_session', { path: '/' });

    const token = getAuthToken();
    if (!token || !isTokenStructurallyValid(token)) {
      clearAuthStorage();
      setUser(null);
      setAuthLoading(false);
      return false;
    }

    setAuthLoading(true);
    const result = await botApi.verifySession();
    if (result.valid && result.user) {
      setUser(result.user);
      setAuthError(null);
      setAuthLoading(false);
      return true;
    }

    if (result.reason === 'unauthorized') {
      clearAuthStorage();
      setAuthError(result.message || 'Session expired. Please sign in again.');
    } else if (result.reason === 'network') {
      setAuthError('Unable to reach authentication server.');
    }

    // Never expose user profile or authenticated state unless backend confirms
    setUser(null);
    setAuthLoading(false);
    return false;
  }, []);

  useEffect(() => {
    validateSession();
  }, [validateSession]);

  useEffect(() => {
    let channel = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('sarathi_auth');
      channel.onmessage = (event) => {
        if (event.data?.type === 'LOGOUT') {
          clearAuthStorage();
          setUser(null);
          setAuthLoading(false);
        } else if (event.data?.type === 'LOGIN') {
          validateSession();
        }
      };
    }

    const handleStorage = (event) => {
      if (event.key === AUTH_TOKEN_KEY) {
        if (!event.newValue) {
          setUser(null);
          setAuthLoading(false);
        } else {
          validateSession();
        }
      }
    };

    const handleUnauthorized = (event) => {
      clearAuthStorage();
      setUser(null);
      setAuthLoading(false);
      if (event.detail?.message) {
        setAuthError(event.detail.message);
      }
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('sarathi:unauthorized', handleUnauthorized);

    return () => {
      if (channel) channel.close();
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('sarathi:unauthorized', handleUnauthorized);
    };
  }, [validateSession]);

  const login = useCallback((authData) => {
    if (!authData?.access_token || !authData?.user) {
      return false;
    }
    setAuthToken(authData.access_token);
    setUser(authData.user);
    setAuthError(null);
    setAuthLoading(false);

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('sarathi_auth');
      channel.postMessage({ type: 'LOGIN' });
      channel.close();
    }
    return true;
  }, []);

  const logout = useCallback(async () => {
    clearAuthStorage();
    setUser(null);
    setAuthError(null);
    setAuthLoading(false);

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('sarathi_auth');
      channel.postMessage({ type: 'LOGOUT' });
      channel.close();
    }

    try {
      await botApi.logout();
    } catch (e) {
      console.warn('Backend logout notice:', e);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        authLoading,
        authError,
        login,
        logout,
        validateSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
