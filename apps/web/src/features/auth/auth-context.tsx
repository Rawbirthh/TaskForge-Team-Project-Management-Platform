import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, configureAuthHooks, setAccessToken } from '@/lib/api-client';
import type { AuthResponse, PublicUser } from '@/types/auth';

interface AuthContextValue {
  accessToken: string | null;
  user: PublicUser | null;
  isLoading: boolean;
  isRestoring: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName?: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [accessToken, setAccessTokenState] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const restoreStarted = useRef(false);

  const refreshAccessToken = useCallback(async () => {
    try {
      const response = await apiRequest<{ accessToken: string }>('/auth/refresh', {
        method: 'POST',
      });
      setAccessTokenState(response.accessToken);
      setAccessToken(response.accessToken);
      return response.accessToken;
    } catch {
      setAccessTokenState(null);
      setAccessToken(null);
      return null;
    }
  }, []);

  useEffect(() => {
    configureAuthHooks({
      getAccessToken: () => accessToken,
      refreshAccessToken,
    });
  }, [accessToken, refreshAccessToken]);

  useEffect(() => {
    // StrictMode re-runs mount effects in development. A second refresh would
    // replay the rotated cookie and revoke the session, so restore only once.
    if (restoreStarted.current) return;
    restoreStarted.current = true;

    void (async () => {
      await refreshAccessToken();
      setIsRestoring(false);
    })();
  }, [refreshAccessToken]);

  useEffect(() => {
    setAccessToken(accessToken);
  }, [accessToken]);

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: () => apiRequest<{ user: PublicUser }>('/me').then((data) => data.user),
    enabled: Boolean(accessToken),
  });

  const clearSessionCaches = useCallback(() => {
    // Prevent stale data from a previous user leaking into the new session
    // (e.g. workspace lists showing the previous user's workspaces).
    queryClient.clear();
    try {
      window.localStorage.removeItem('taskforge:selectedWorkspaceId');
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'taskforge:selectedWorkspaceId', newValue: null }),
      );
    } catch {
      // ignore
    }
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string) => {
      clearSessionCaches();
      const response = await apiRequest<AuthResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setAccessTokenState(response.accessToken);
      setAccessToken(response.accessToken);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    [queryClient, clearSessionCaches],
  );

  const register = useCallback(
    async (email: string, password: string, displayName?: string) => {
      clearSessionCaches();
      const response = await apiRequest<AuthResponse>('/auth/register', {
        method: 'POST',
        body: { email, password, displayName },
      });
      setAccessTokenState(response.accessToken);
      setAccessToken(response.accessToken);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    [queryClient, clearSessionCaches],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest<void>('/auth/logout', { method: 'POST' });
    } finally {
      setAccessTokenState(null);
      setAccessToken(null);
      clearSessionCaches();
    }
  }, [clearSessionCaches]);

  // Defensive: tolerate either /me response shape ({ user } or flat user) so
  // identity-dependent UI (e.g. chat "own message" alignment) never sees a
  // wrapped object where a user is expected.
  const meData = meQuery.data as PublicUser | { user: PublicUser } | undefined;
  const resolvedUser: PublicUser | null = meData ? ('user' in meData ? meData.user : meData) : null;

  const value = useMemo<AuthContextValue>(
    () => ({
      accessToken,
      user: resolvedUser,
      isLoading: meQuery.isLoading && Boolean(accessToken),
      isRestoring,
      login,
      register,
      logout,
    }),
    [accessToken, resolvedUser, meQuery.isLoading, isRestoring, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
