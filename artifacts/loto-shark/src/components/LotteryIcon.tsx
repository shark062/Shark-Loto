import { useId, useState } from "react";

// Emblemas PNG individuais com transparência, armazenados em /public.
const ICON_FILES: Record<string, string> = {
  megasena: "/megasena.png",
  lotofacil: "/lotofacil.png",
  quina: "/quina.png",
  lotomania: "/lotomania.png",
  timemania: "/timemania.png",
  diadesorte: "/diadesorte.png",
  supersete: "/supersete.png",
  maismilionaria: "/maismilionaria.png",
  super6: "/super6.png",
  super5: "/super5.png",
  lotinha: "/lotinha.png",
  chispaloto: "/chispaloto.png",
  "mega-da-virada": "/mega-da-virada.png",
  duplasena: "/duplasena.png",
};

const ICON_ALIASES: Record<string, string> = {
  "dupla-sena": "duplasena",
  "dupla sena": "duplasena",
  "dupla_sena": "duplasena",
  "mega-sena": "megasena",
  "mega_sena": "megasena",
  "mega-da-virada-2026": "mega-da-virada",
  mega_virada: "mega-da-virada",
  "mega-virada": "mega-da-virada",
  "dia-de-sorte": "diadesorte",
  "dia de sorte": "diadesorte",
  "super-sete": "supersete",
  "super sete": "supersete",
  "mais-milionaria": "maismilionaria",
  "mais milionaria": "maismilionaria",
  "mais milionária": "maismilionaria",
  milionaria: "maismilionaria",
  "super-6": "super6",
  "super-5": "super5",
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
  const [imageFailed, setImageFailed] = useState(false);
  const normalizedId = lotteryId.trim().toLowerCase();
  const iconId = ICON_ALIASES[normalizedId] ?? normalizedId;
  const imageSrc = ICON_FILES[iconId];

  if (imageSrc && !imageFailed) {
    return (
      <img
        src={imageSrc}
        alt={lotteryId}
        aria-label={lotteryId}
        role="img"
        className={className}
        data-lottery-icon={lotteryId}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setImageFailed(true)}
        style={{
          display: "block",
          flexShrink: 0,
          width: size,
          height: size,
          objectFit: "contain",
          background: "transparent",
        }}
      />
    );
  }

  // Modalidades sem PNG próprio mantêm o fallback vetorial existente.
  const base = LEGACY_COLORS[iconId] ?? LEGACY_COLORS[normalizedId] ?? "#009444";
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
