import { useLocation, Link } from "wouter";
import { Home, Dice6, Flame, History, BarChart3 } from "lucide-react";

// Navegação inferior em barra flutuante de vidro fosco (identidade da
// imagem de referência do Alex). Ícones, rótulos e rotas são os originais
// do app — só a aparência da barra muda.
const navItems = [
  { href: "/",           label: "Início",    icon: Home      },
  { href: "/generator",  label: "Jogar",     icon: Dice6     },
  { href: "/heat-map",   label: "Calor",     icon: Flame     },
  { href: "/results",    label: "Resultados",icon: History   },
  { href: "/ai-analysis",label: "Análise",   icon: BarChart3 },
];

export default function BottomNav() {
  const [location] = useLocation();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 lg:hidden">
      {/* barra flutuante em vidro fosco com glow neon */}
      <div className="sk-bottom-nav flex items-stretch">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = location === href;
          return (
            <Link
              key={href}
              href={href}
              className={`sk-bottom-nav__item flex flex-col items-center justify-center flex-1 py-3 gap-1 text-[11px] font-semibold transition-colors ${
                active ? "sk-bottom-nav__item--active" : ""
              }`}
            >
              <Icon
                className="h-6 w-6 transition-colors"
                strokeWidth={active ? 2.4 : 1.9}
              />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
