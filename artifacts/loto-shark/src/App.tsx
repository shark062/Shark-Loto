import * as React from "react";
import { useEffect } from "react";
import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import NotFound from "@/pages/not-found";
const Home = React.lazy(() => import("@/pages/Home"));
import { useAutoCheckGames } from "@/hooks/useAutoCheckGames";
import Navigation from "@/components/Navigation";
const HeatMap = React.lazy(() => import("@/pages/HeatMap"));
const Generator = React.lazy(() => import("@/pages/Generator"));
const Results = React.lazy(() => import("@/pages/Results"));
const AIAnalysis = React.lazy(() => import("@/pages/AIAnalysis"));
const AIAssistant = React.lazy(() => import("@/pages/AIAssistant"));
const AIMetrics = React.lazy(() => import("@/pages/AIMetrics"));
const Information = React.lazy(() => import("@/pages/Information"));
const Dashboard = React.lazy(() => import("@/pages/Dashboard"));
const History = React.lazy(() => import("@/pages/History"));
const ManualPicker = React.lazy(() => import("@/pages/ManualPicker"));
const Login = React.lazy(() => import("@/pages/Login"));
const Register = React.lazy(() => import("@/pages/Register"));
const AIProviders = React.lazy(() => import("@/pages/AIProviders"));
const Premium = React.lazy(() => import("@/pages/Premium"));
const Sobre = React.lazy(() => import("@/pages/Sobre"));
const Admin = React.lazy(() => import("@/pages/Admin"));
const AdvancedDashboard = React.lazy(() => import("@/components/AdvancedDashboard"));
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
      {/* Menu inferior removido (Alex, 2026-12-12): navegação, tema e
          sair ficam dentro do menu hambúrguer à esquerda. */}
      <div style={{ position: 'relative', zIndex: 1 }} className="pb-[env(safe-area-inset-bottom,0px)]">
        <Toaster />
        {/* Cabeçalho global (Fase 5): antes cada página renderizava <Navigation />; agora o layout o renderiza uma única vez, então Dashboard, Histórico, Admin, Login e 404 também têm menu e troca de tema. */}
        <Navigation />
        <React.Suspense fallback={<div className="py-16 text-center text-sm text-muted-foreground">Carregando…</div>}>
          <Router />
        </React.Suspense>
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
