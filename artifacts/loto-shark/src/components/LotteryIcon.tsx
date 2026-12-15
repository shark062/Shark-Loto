import { useId, useState } from "react";

// Ordem fixa da arte original em alta resolução (grade 4 × 3).
// Cada célula tem 256 × 256 px; o CSS reduz a imagem para o tamanho do card.
const ICON_ORDER = [
  "megasena",
  "lotofacil",
  "quina",
  "lotomania",
  "timemania",
  "diadesorte",
  "supersete",
  "maismilionaria",
  "super6",
  "super5",
  "lotinha",
  "chispaloto",
] as const;

const ICON_ALIASES: Record<string, (typeof ICON_ORDER)[number]> = {
  "mega-da-virada": "megasena",
  "mega-da-virada-2026": "megasena",
  "mega_virada": "megasena",
  "mega-virada": "megasena",
  "super-sete": "supersete",
  "super sete": "supersete",
};

const LEGACY_COLORS: Record<string, string> = {
  megasena: "#009444",
  lotofacil: "#930089",
  quina: "#260085",
  lotomania: "#F78100",
  duplasena: "#A61324",
  timemania: "#00A859",
  diadesorte: "#CB852B",
  supersete: "#8DC63F",
  milionaria: "#2E3078",
  maismilionaria: "#2E3078",
  loteca: "#009444",
  "mega-da-virada": "#009444",
};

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
  const normalizedId = lotteryId.trim().toLowerCase();
  const iconId = ICON_ALIASES[normalizedId] ?? normalizedId;
  const index = ICON_ORDER.indexOf(iconId as (typeof ICON_ORDER)[number]);

  if (index >= 0 && !spriteFailed) {
    const col = index % 4;
    const row = Math.floor(index / 4);
    return (
      <>
        <img
          src="/Grade%20de%20%C3%8Dcones%20das%20Loterias%20Brasileiras.png"
          alt=""
          aria-hidden="true"
          style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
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
            backgroundImage: "url(/Grade%20de%20%C3%8Dcones%20das%20Loterias%20Brasileiras.png)",
            backgroundRepeat: "no-repeat",
            backgroundSize: "400% 300%",
            backgroundPosition: `${(col / 3) * 100}% ${(row / 2) * 100}%`,
            imageRendering: "auto",
          }}
        />
      </>
    );
  }

  // Dupla Sena e modalidades sem emblema próprio continuam com o fallback vetorial.
  const base = LEGACY_COLORS[normalizedId] ?? "#009444";
  const light = lighten(base, 0.42);
  const petals = [45, 135, 225, 315];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      className={className}
      role="img"
      aria-label={lotteryId}
      shapeRendering="geometricPrecision"
      style={{ flexShrink: 0, display: "block" }}
      data-lottery-icon={lotteryId}
    >
      <defs>
        <linearGradient id={`legacy-tile-${uid}`} x1="0" y1="0" x2=".65" y2="1">
          <stop offset="0%" stopColor={lighten(base, 0.2)} />
          <stop offset="55%" stopColor={base} />
          <stop offset="100%" stopColor={darken(base, 0.24)} />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="244" height="244" rx="60" fill={`url(#legacy-tile-${uid})`} stroke="#D4AF37" strokeWidth="5" />
      <g transform="translate(128 128)" fill={light} stroke="#FFFFFF" strokeOpacity=".65" strokeWidth="3">
        {petals.map((deg) => (
          <path key={deg} d="M0 0 C-5 -24 -36 -33 -44 -56 C-50 -79 -31 -98 -15 -91 C-5 -87 0 -79 0 -69 C0 -79 5 -87 15 -91 C31 -98 50 -79 44 -56 C36 -33 5 -24 0 0 Z" transform={`rotate(${deg})`} />
        ))}
      </g>
      <ellipse cx="82" cy="48" rx="45" ry="12" fill="#FFFFFF" opacity=".24" transform="rotate(-25 82 48)" />
    </svg>
  );
}
