import { Moon, Sun, Monitor } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

/**
 * ThemeToggle — alternância Claro / Escuro / Sistema.
 * Padrão do app: dark cyberpunk. O tema é aplicado como classe
 * (.dark / .light) no <html> pelo next-themes (ThemeProvider em main.tsx).
 */
export default function ThemeToggle() {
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

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={cycle}
      title={label}
      aria-label={label}
      data-testid="theme-toggle"
      className="text-foreground hover:bg-foreground/10"
    >
      <Icon className="h-5 w-5" />
    </Button>
  );
}
