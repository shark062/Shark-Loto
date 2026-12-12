import { Moon, Sun, Monitor } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

/**
 * ThemeToggle — alternância Claro / Escuro / Sistema.
 * Padrão do app: dark cyberpunk. O tema é aplicado como classe
 * (.dark / .light) no <html> pelo next-themes (ThemeProvider em main.tsx).
 */
export default function ThemeToggle({ variant = "icon" }: { variant?: "icon" | "menu" }) {
  const { theme, setTheme } = useTheme();

  const cycle = () => {
    if (theme === "dark") setTheme("light");
    else if (theme === "light") setTheme("system");
    else setTheme("dark");
  };

  const label =
    theme === "dark"
      ? "Tema escuro — tocar para tema claro"
      : theme === "light"
        ? "Tema claro — tocar para seguir o sistema"
        : "Tema do sistema — tocar para tema escuro";

  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;

  if (variant === "menu") {
    return (
      <button
        type="button"
        onClick={cycle}
        title={label}
        aria-label={label}
        data-testid="theme-toggle"
        className="flex w-full items-center justify-between p-4 rounded-3xl text-foreground/80 hover:text-primary hover:bg-primary/10 border border-foreground/10 hover:border-primary/30"
      >
        <span className="flex items-center space-x-4">
          <span className="w-10 h-10 rounded-3xl flex items-center justify-center border bg-foreground/10 text-foreground/70 border-foreground/20">
            <Icon className="h-5 w-5" />
          </span>
          <span className="text-left">
            <span className="block font-medium text-lg">{theme === "dark" ? "Tema escuro" : theme === "light" ? "Tema claro" : "Tema do sistema"}</span>
            <span className="block text-xs opacity-70">Toque para alternar o tema</span>
          </span>
        </span>
        <span className="text-xs">→</span>
      </button>
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={cycle}
      title={label}
      aria-label={label}
      data-testid="theme-toggle"
      className="sk-header-btn"
    >
      <Icon className="h-5 w-5" />
    </Button>
  );
}
