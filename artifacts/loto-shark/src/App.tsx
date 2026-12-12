import * as React from "react";
import { useEffect } from "react";
import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import NotFound from "@/pages/not-found";
import Home from "@/pages/Home";
import HeatMap from "@/pages/HeatMap";
import Generator from "@/pages/Generator";
import Results from "@/pages/Results";
import AIAnalysis from "@/pages/AIAnalysis";
import AIAssistant from "@/pages/AIAssistant";
import AIMetrics from "@/pages/AIMetrics";
import Information from "@/pages/Information";
import AdvancedDashboard from "@/components/AdvancedDashboard";
import Dashboard from "@/pages/Dashboard";
import History from "@/pages/History";
import ManualPicker from "@/pages/ManualPicker";
import Login from "@/pages/Login";
import Register from "@/pages/Register";
import AIProviders from "@/pages/AIProviders";
import Premium from "@/pages/Premium";
import Sobre from "@/pages/Sobre";
import Admin from "@/pages/Admin";
import { useAutoCheckGames } from "@/hooks/useAutoCheckGames";
import BottomNav from "@/components/BottomNav";
import Navigation from "@/components/Navigation";
function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/login" component={Login} />
      <Route path="/register" component={Register} />
      <Route path="/premium" component={Premium} />
      <Route path="/heat-map" component={HeatMap} />
      <Route path="/generator" component={Generator} />
      <Route path="/results" component={Results} />
      <Route path="/ai-analysis" component={AIAnalysis} />
      <Route path="/ai-assistant" component={AIAssistant} />
      <Route path="/ai-metrics" component={AIMetrics} />
      <Route path="/information" component={Information} />
      <Route path="/advanced-dashboard" component={AdvancedDashboard} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/history" component={History} />
      <Route path="/manual-picker" component={ManualPicker} />
      <Route path="/ai-providers" component={AIProviders} />
      <Route path="/sobre" component={Sobre} />
      <Route path="/admin" component={Admin} />
      <Route component={NotFound} />
    </Switch>
  );
}
function AppContent() {
  useAutoCheckGames();
  useEffect(() => {
    console.log('🦈 Shark Loterias initialized - Premium Edition');
  }, []);
  return (
    <div className="min-h-screen text-foreground" style={{ position: 'relative' }}>
      <div
        className="app-bg"
        style={{
        position: 'fixed',
        inset: 0,
        backgroundImage: "url('/bg-futurista.webp')",
        backgroundSize: 'cover',
        backgroundPosition: 'center center',
        backgroundRepeat: 'no-repeat',
        zIndex: 0,
      }} />
      {/* Véu sobre o fundo (dark): o bg fixo é claro e movimentado; sem véu,
          selos, títulos e subtítulos perdem contraste e parecem sobrepostos à
          imagem. No tema claro ele some — o fundo já é suavizado. */}
      <div className="app-scrim" aria-hidden="true" />
      {/* (3.1) Navegação inferior mobile — BottomNav era código morto; agora é renderizado no layout. O respiro inferior (6rem + safe-area) é maior que a altura total do menu flutuante (~4.5rem com a margem), para o último card de cada página aparecer inteiro acima do menu, sem ficar coberto (Alex, 2026-12-12). */}
      <div style={{ position: 'relative', zIndex: 1 }} className="pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
        <Toaster />
        {/* Cabeçalho global (Fase 5): antes cada página renderizava <Navigation />; agora o layout o renderiza uma única vez, então Dashboard, Histórico, Admin, Login e 404 também têm menu e troca de tema. */}
        <Navigation />
        <Router />
        <BottomNav />
      </div>
    </div>
  );
}
function App() {
  
  return (
    <QueryClientProvider client={queryClient}>
      <AppContent />
    </QueryClientProvider>
  );
}
export default App;
