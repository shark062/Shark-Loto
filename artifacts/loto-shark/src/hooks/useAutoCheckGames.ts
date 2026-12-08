import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/queryClient";
import { api } from "@shared/routes";

const CHECK_INTERVAL_MS = 60 * 60 * 1000;

export function useAutoCheckGames() {
  const queryClient = useQueryClient();
  const lastCheckRef = useRef<number>(0);

  const runCheck = async () => {
    const now = Date.now();
    if (now - lastCheckRef.current < 60_000) return;
    lastCheckRef.current = now;

    try {
      // Rotas protegidas (2.2): apiFetch anexa o JWT; sem login, 401 → sai.
      const gamesRes = await apiFetch(api.userGames.list.path);
      if (!gamesRes.ok) return;
      const games: any[] = await gamesRes.json();
      const hasPending = games.some((g: any) => g.status === "pending");
      if (!hasPending) return;

      const checkRes = await apiFetch(api.userGames.check.path, {
        method: api.userGames.check.method,
      });
      if (checkRes.ok) {
        queryClient.invalidateQueries({ queryKey: [api.userGames.list.path] });
      }
    } catch {
    }
  };

  useEffect(() => {
    const interval = setInterval(runCheck, CHECK_INTERVAL_MS);
    return () => {
      clearInterval(interval);
    };
  }, []);
}
