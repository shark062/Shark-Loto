import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/queryClient";
import { authClient, type AuthUser } from "@/lib/authClient";

export interface SessionUser {
  id: number;
  name: string | null;
  email: string;
  isPremium: boolean;
}

/**
 * Sessão real (2.1): valida o JWT no servidor via GET /api/auth/user.
 * Sem token → deslogado. Token inválido/expirado (401) → sessão local limpa.
 */
export function useAuth() {
  const token = authClient.getToken();

  const { data: user, isLoading } = useQuery<SessionUser | null>({
    queryKey: ["/api/auth/user"],
    enabled: !!token,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const res = await apiFetch("/api/auth/user");
      if (res.status === 401) {
        authClient.logout();
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as SessionUser;
      authClient.setUser(data as unknown as AuthUser);
      return data;
    },
  });

  return {
    user: user ?? null,
    isLoading: !!token && isLoading,
    isAuthenticated: !!token && !!user,
  };
}
