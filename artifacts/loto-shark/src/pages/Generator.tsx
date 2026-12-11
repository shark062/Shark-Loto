import { useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Copy, Dice6, Settings, ShieldCheck, Target } from "lucide-react";
import { useLotteryTypes } from "@/hooks/useLotteryData";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import SpecialChoiceSelector from "@/components/SpecialChoiceSelector";
import CheckModeSelector from "@/components/CheckModeSelector";
import UnifiedPanel, { type UnifiedResult } from "@/components/UnifiedPanel";
import {
  getLotteryRule,
  type CheckMode,
} from "@workspace/lottery-engine";

/**
 * Gerador unificado (pedido do Alex, 2026-12-11): análise e fechamento
 * trabalhando JUNTOS num fluxo só — sem botão para cada modo. A análise
 * monta o grupo de dezenas, a cobertura fecha os jogos em cima dele, e
 * um botão só gera tudo. Honestidade: construção otimizada para o
 * prêmio máximo; nenhuma combinação tem chance maior que outra.
 */
export default function Generator() {
  const [location, setLocation] = useLocation();
  const urlParams = new URLSearchParams(location.split("?")[1] || "");
  const [lotteryId, setLotteryId] = useState(urlParams.get("lottery") || "lotofacil");
  const [specialChoice, setSpecialChoice] = useState("");
  const [checkMode, setCheckMode] = useState<CheckMode>("official");
  const [ticketValue, setTicketValue] = useState(1);
  const [gameSize, setGameSize] = useState<number | null>(null);
  const [generated, setGenerated] = useState<UnifiedResult | null>(null);
  const { data: lotteryTypes, isLoading: lotteriesLoading } = useLotteryTypes();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const rule = lotteryId ? getLotteryRule(lotteryId) : undefined;

  const copyGame = (numbers: number[]) => {
    navigator.clipboard.writeText(numbers.join(" - "));
    toast({ title: "Copiado!", description: "Números copiados." });
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="container mx-auto px-4 py-4">
        <div className="text-center mb-4">
          <h2
            className="section-title font-bold neon-text text-primary mb-1"
            data-testid="generator-title"
          >
            Gerador Inteligente 🔮
          </h2>
          <p className="text-sm text-muted-foreground">
            Automático: a análise roda sozinha, pega a melhor opção e os
            jogos já nascem prontos. Você só confirma.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <Card className="sk-card">
            <CardHeader>
              <CardTitle className="text-primary flex items-center">
                <Settings className="h-5 w-5 mr-2" />
                Configurações do Jogo
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              <div>
                <Label className="flex items-center text-sm font-medium text-foreground mb-2">
                  <Target className="h-4 w-4 mr-2 text-primary" />
                  Modalidade
                </Label>
                <Select
                  value={lotteryId}
                  onValueChange={(value) => {
                    setLotteryId(value);
                    setSpecialChoice("");
                    setGenerated(null);
                  }}
                  disabled={lotteriesLoading}
                >
                  <SelectTrigger className="w-full" data-testid="lottery-select">
                    <SelectValue placeholder="Selecione a modalidade" />
                  </SelectTrigger>
                  <SelectContent>
                    {lotteryTypes?.map((lottery) => (
                      <SelectItem key={lottery.id} value={lottery.id}>
                        {lottery.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <SpecialChoiceSelector
                lotteryId={lotteryId}
                value={specialChoice}
                onChange={setSpecialChoice}
              />

              <CheckModeSelector
                lotteryId={lotteryId}
                numbersCount={gameSize}
                value={checkMode}
                onChange={setCheckMode}
                ticketValue={ticketValue}
                onTicketValueChange={setTicketValue}
              />

              <UnifiedPanel
                lotteryId={lotteryId}
                checkMode={checkMode}
                ticketValue={ticketValue}
                specialChoice={specialChoice}
                isAuthenticated={isAuthenticated}
                onNeedLogin={() => setLocation("/login")}
                onGameSizeChange={setGameSize}
                onGenerated={(result) => {
                  setGenerated(result);
                  queryClient.invalidateQueries({ queryKey: ["/api/games"] });
                  queryClient.invalidateQueries({ queryKey: ["/api/user/games"] });
                  queryClient.invalidateQueries({ queryKey: ["/api/users/stats"] });
                }}
              />
            </CardContent>
          </Card>

          {generated && generated.games.length > 0 && (
            <Card className="sk-card">
              <CardHeader>
                <CardTitle className="text-accent flex items-center">
                  <Dice6 className="h-5 w-5 mr-2" />
                  Jogos Gerados ({generated.games.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-4">
                <p className="text-sm text-muted-foreground">
                  Grupo usado:{" "}
                  <span className="text-foreground">
                    {generated.pool.map((n) => String(n).padStart(2, "0")).join(" · ")}
                  </span>
                </p>
                {generated.guaranteeText && (
                  <p className="flex items-start gap-2 text-sm text-foreground">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    {generated.guaranteeText}
                  </p>
                )}
                {generated.games.map((game, index) => (
                  <Card key={index} className="bg-white/[0.04] border-border/50">
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center space-x-2">
                          <span className="text-sm font-medium text-primary">
                            Jogo #{index + 1}
                          </span>
                          <Badge variant="secondary" className="text-xs">
                            Análise + cobertura
                          </Badge>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copyGame(game)}
                          data-testid={`copy-game-${index}-button`}
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {game.map((number) => (
                          <img
                            key={number}
                            src={`/dezenas/dezena_${number.toString().padStart(2, "0")}.svg`}
                            alt={number.toString().padStart(2, "0")}
                            draggable={false}
                            className="w-9 h-9"
                          />
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
