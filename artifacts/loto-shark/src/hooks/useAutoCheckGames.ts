import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { runGamesCheck } from "@/lib/autoCheck";
import { useLiveStatus } from "@/hooks/useLiveStatus";

// Conferência automática dos jogos pendentes contra o último resultado real.
// - Roda na montagem do app (antes só rodava 1x/hora, nunca ao abrir).
// - Repete a cada 5 min DURANTE a janela de sorteio e a cada 60 min fora dela.
// - A conferência imediata ao aparecer um concurso novo é feita pela página
//   Resultados (detecta o concurso novo e chama runGamesCheck com force).
// Sem login, o helper sai quieto (401).
const CHECK_INTERVAL_IN_WINDOW_MS = 5 * 60 * 1000;
const CHECK_INTERVAL_IDLE_MS = 60 * 60 * 1000;

export function useAutoCheckGames() {
  const queryClient = useQueryClient();
  const { inWindow } = useLiveStatus();

  useEffect(() => {
    // Na montagem: confere logo (jogos de um sorteio que já aconteceu).
    void runGamesCheck(queryClient);

    const interval = setInterval(
      () => void runGamesCheck(queryClient),
      inWindow ? CHECK_INTERVAL_IN_WINDOW_MS : CHECK_INTERVAL_IDLE_MS,
    );
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inWindow]);
}
