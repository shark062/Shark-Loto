import { useId, useState } from "react";

type ReferenceIcon = {
  color: string;
  symbol: "clover" | "grid" | "5" | "6" | "T" | "star" | "7" | "+M" | "horseshoe";
};

// Os 12 emblemas da arte de referência. Dupla Sena mantém o ícone legado,
// pois não existe uma 13ª célula nessa composição.
const REFERENCE_ICONS: Record<string, ReferenceIcon> = {
  megasena: { color: "#00C853", symbol: "clover" },
  lotofacil: { color: "#A000D8", symbol: "grid" },
  quina: { color: "#087BFF", symbol: "5" },
  lotomania: { color: "#F58A00", symbol: "6" },
  timemania: { color: "#00C7D4", symbol: "T" },
  diadesorte: { color: "#F6B900", symbol: "star" },
  supersete: { color: "#22C55E", symbol: "7" },
  maismilionaria: { color: "#5724D8", symbol: "+M" },
  super6: { color: "#F01822", symbol: "6" },
  super5: { color: "#087BFF", symbol: "5" },
  lotinha: { color: "#E81791", symbol: "star" },
  chispaloto: { color: "#E8A000", symbol: "horseshoe" },
};

const FALLBACK_COLOR = "#009444";

function lighten(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * amount);
  const g = Math.round(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * amount);
  const b = Math.round((n & 255) + (255 - (n & 255)) * amount);
  return `rgb(${r},${g},${b})`;
}

function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amount));
  const g = Math.round(((n >> 8) & 255) * (1 - amount));
  const b = Math.round((n & 255) * (1 - amount));
  return `rgb(${r},${g},${b})`;
}

export default function LotteryIcon({
  lotteryId,
  size = 44,
  className,
}: {
  lotteryId: string;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [spriteFailed, setSpriteFailed] = useState(false);
  const reference = REFERENCE_ICONS[lotteryId];

  // Pré-carrega o mesmo arquivo usado no sprite CSS. Diferente de
  // background-image isolado, <img> permite detectar 404/arquivo inválido
  // e trocar para o SVG visível em vez de deixar o espaço do emblema vazio.
  if (reference && !spriteFailed) {
    const index = Object.keys(REFERENCE_ICONS).indexOf(lotteryId);
    const col = index % 4;
    const row = Math.floor(index / 4);
    return (
      <>
        <img
          src="/lottery-icons-sprite.webp"
          alt=""
          aria-hidden="true"
          style={{ display: "none" }}
          onError={() => setSpriteFailed(true)}
        />
        <span
          role="img"
          aria-label={lotteryId}
          className={className}
          data-lottery-icon={lotteryId}
          style={{
            display: "inline-block",
            flexShrink: 0,
            width: size,
            height: size,
            backgroundImage: "url(/lottery-icons-sprite.webp)",
            backgroundRepeat: "no-repeat",
            backgroundSize: "400% 300%",
            backgroundPosition: `${(col / 3) * 100}% ${(row / 2) * 100}%`,
          }}
        />
      </>
    );
  }

  const isVirada = lotteryId === "mega-da-virada";
  const legacyColors: Record<string, string> = {
    megasena: "#009444", lotofacil: "#930089", quina: "#260085",
    lotomania: "#F78100", duplasena: "#A61324", timemania: "#00A859",
    diadesorte: "#CB852B", supersete: "#8DC63F", milionaria: "#2E3078",
    maismilionaria: "#2E3078", loteca: "#009444",
  };
  const base = isVirada ? "#009444" : legacyColors[lotteryId] ?? reference?.color ?? FALLBACK_COLOR;
  const light = lighten(base, 0.42);
  const petals = [45, 135, 225, 315];
  const symbol = reference?.symbol;

  return (
    <svg width={size} height={size} viewBox="0 0 256 256" className={className}
      role="img" aria-label={lotteryId} shapeRendering="geometricPrecision"
      style={{ flexShrink: 0, display: "block" }} data-lottery-icon={lotteryId}>
      <defs>
        <linearGradient id={`legacy-tile-${uid}`} x1="0" y1="0" x2=".65" y2="1">
          <stop offset="0%" stopColor={lighten(base, 0.2)} />
          <stop offset="55%" stopColor={base} />
          <stop offset="100%" stopColor={darken(base, 0.24)} />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="244" height="244" rx="60" fill={`url(#legacy-tile-${uid})`} stroke="#D4AF37" strokeWidth="5" />
      {symbol === "clover" || !symbol ? (
        <g transform="translate(128 128)" fill={light} stroke="#FFFFFF" strokeOpacity=".65" strokeWidth="3">
          {petals.map((deg) => (
            <path key={deg} d="M0 0 C-5 -24 -36 -33 -44 -56 C-50 -79 -31 -98 -15 -91 C-5 -87 0 -79 0 -69 C0 -79 5 -87 15 -91 C31 -98 50 -79 44 -56 C36 -33 5 -24 0 0 Z" transform={`rotate(${deg})`} />
          ))}
        </g>
      ) : (
        <g fill="#FFFFFF" stroke="#FFFFFF" strokeWidth="2" textAnchor="middle" dominantBaseline="central">
          <text x="128" y="132" fontSize={symbol === "+M" ? 82 : symbol.length > 1 ? 86 : 112} fontWeight="900">{symbol === "star" ? "★" : symbol === "horseshoe" ? "U" : symbol}</text>
        </g>
      )}
      <ellipse cx="82" cy="48" rx="45" ry="12" fill="#FFFFFF" opacity=".24" transform="rotate(-25 82 48)" />
    </svg>
  );
}
