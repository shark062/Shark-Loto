import { useId } from "react";

/**
 * Ícone oficial das modalidades da Caixa: o trevo de 4 pétalas em forma de
 * coração (pontas voltadas pro centro, alternando branco e tom claro da cor
 * da modalidade) sobre tile na cor oficial dela, renderizado em estilo 4D
 * (volume, sombra e brilho).
 *
 * Qualidade máxima em qualquer tamanho/densidade:
 * - Vetor puro em grade fina (viewBox 256) com curvas de alta precisão —
 *   nítido de 18px a telas retina, sem serrilhado nem borrão.
 * - Sem filtros SVG (feDropShadow rasteriza e "treme"/borra no celular):
 *   sombra e volume são formas vetoriais (silhuetas deslocadas + brilhos).
 * - shapeRendering="geometricPrecision" e gradientes multi-stop suaves.
 *
 * Mega da Virada: trevo verde da Mega-Sena com pétalas douradas.
 */

const OFFICIAL_COLORS: Record<string, string> = {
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
};

const FALLBACK_COLOR = "#009444";

/** Mistura a cor com branco (amt 0..1) para o tom claro da pétala. */
function lighten(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * amt);
  const g = Math.round(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * amt);
  const b = Math.round((n & 255) + (255 - (n & 255)) * amt);
  return `rgb(${r},${g},${b})`;
}

/** Escurece a cor (amt 0..1) para a base do gradiente do tile. */
function darken(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amt));
  const g = Math.round(((n >> 8) & 255) * (1 - amt));
  const b = Math.round((n & 255) * (1 - amt));
  return `rgb(${r},${g},${b})`;
}

// Pétala-coração com a ponta na origem e o corpo subindo (-y), em grade
// fina de 256; girada em 45°/135°/225°/315° forma o trevo com as pontas
// pro centro.
const PETAL_PATH =
  "M0 0 C-4.8 -22 -32 -30 -39.2 -51.2 C-44.8 -71.2 -28 -87.2 -13.6 -81.6 " +
  "C-4.8 -78 0 -70.4 0 -61.6 C0 -70.4 4.8 -78 13.6 -81.6 " +
  "C28 -87.2 44.8 -71.2 39.2 -51.2 C32 -30 4.8 -22 0 0 Z";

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
  const isVirada = lotteryId === "mega-da-virada";
  const base = isVirada ? OFFICIAL_COLORS.megasena : OFFICIAL_COLORS[lotteryId] ?? FALLBACK_COLOR;
  const light = lighten(base, 0.55);
  const petalAlt = isVirada ? "#E9C766" : light;
  const petalEdge = isVirada ? "rgba(122,90,10,0.35)" : darken(base, 0.15);

  const petals = [45, 135, 225, 315].map((deg, i) => ({
    deg,
    fill: i % 2 === 0 ? `url(#petalLight-${uid})` : `url(#petalWhite-${uid})`,
  }));

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      className={className}
      role="img"
      aria-hidden="true"
      shapeRendering="geometricPrecision"
      style={{ flexShrink: 0, display: "block" }}
      data-lottery-icon={lotteryId}
    >
      <defs>
        <linearGradient id={`tile-${uid}`} x1="0" y1="0" x2="0.65" y2="1">
          <stop offset="0%" stopColor={lighten(base, 0.34)} />
          <stop offset="28%" stopColor={lighten(base, 0.16)} />
          <stop offset="55%" stopColor={base} />
          <stop offset="82%" stopColor={darken(base, 0.18)} />
          <stop offset="100%" stopColor={darken(base, 0.34)} />
        </linearGradient>
        <linearGradient id={`petalLight-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={lighten(isVirada ? "#E9C766" : base, 0.78)} />
          <stop offset="45%" stopColor={lighten(isVirada ? "#E9C766" : base, 0.45)} />
          <stop offset="100%" stopColor={petalAlt} />
        </linearGradient>
        <linearGradient id={`petalWhite-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor={isVirada ? "#FBF3D9" : lighten(base, 0.9)} />
          <stop offset="100%" stopColor={isVirada ? "#F3E3B3" : lighten(base, 0.8)} />
        </linearGradient>
        <radialGradient id={`sheen-${uid}`} cx="0.3" cy="0.16" r="0.8">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.4" />
          <stop offset="38%" stopColor="#ffffff" stopOpacity="0.14" />
          <stop offset="70%" stopColor="#ffffff" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`goldRing-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F6E27A" />
          <stop offset="45%" stopColor="#D4AF37" />
          <stop offset="75%" stopColor="#B8912A" />
          <stop offset="100%" stopColor="#F1D97E" />
        </linearGradient>
      </defs>

      {/* Tile na cor oficial, com aro dourado fino */}
      <rect x="6" y="6" width="244" height="244" rx="60" fill={`url(#tile-${uid})`} />
      <rect
        x="6" y="6" width="244" height="244" rx="60" fill="none"
        stroke={`url(#goldRing-${uid})`} strokeOpacity="0.9" strokeWidth="5"
      />
      <rect
        x="13" y="13" width="230" height="230" rx="54" fill="none"
        stroke="#ffffff" strokeOpacity="0.22" strokeWidth="2.4"
      />

      {/* Sombra vetorial do trevo (sem filtro: nada rasteriza nem treme) */}
      <g opacity="0.3">
        {petals.map(({ deg }) => (
          <path
            key={`s-${deg}`}
            d={PETAL_PATH}
            fill="#000000"
            transform={`translate(128 134) rotate(${deg})`}
          />
        ))}
      </g>

      {/* Trevo: 4 pétalas-coração com volume */}
      {petals.map(({ deg, fill }) => (
        <path
          key={deg}
          d={PETAL_PATH}
          fill={fill}
          stroke={petalEdge}
          strokeOpacity="0.4"
          strokeWidth="2"
          strokeLinejoin="round"
          transform={`translate(128 128) rotate(${deg})`}
        />
      ))}

      {/* Brilho de vidro sobre o tile */}
      <rect x="6" y="6" width="244" height="244" rx="60" fill={`url(#sheen-${uid})`} pointerEvents="none" />
    </svg>
  );
}
