import * as React from "react";
import * as ReactDOM from "react-dom/client";
import { ThemeProvider } from "next-themes";
import App from "./App";
import "./index.css";

// ── Service Worker (1.2) ────────────────────────────────────────────────────
// Registrado no bootstrap do app, em qualquer rota de entrada — não só quando
// a Home monta. Só em produção (em dev o Vite serve os módulos via HMR e o
// SW com cache atrapalharia). O registro é idempotente: registrar o mesmo
// script/escopo duas vezes devolve o mesmo registration.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // Quando um SW novo assume o controle (deploy novo), recarrega uma vez
  // para a página rodar a versão nova — sem isso o usuário fica na versão
  // antiga até fechar e reabrir o app. Só recarrega se já havia um SW
  // controlando (primeira instalação não recarrega).
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.log("[Service Worker] Registro falhou:", error);
    });
  });
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Failed to find the root element");

ReactDOM.createRoot(rootElement).render(
  <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
    <App />
  </ThemeProvider>
);
