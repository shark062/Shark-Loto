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
  // Identidade visual das modalidades alternativas.
  super6: "#38BDF8",
  super5: "#FB923C",
  lotinha: "#A3E635",
  chispaloto: "#E879F9",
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
// pro centro. Pétala grande e cheia, ocupando ~76% do tile, como na
// referência aprovada (trevo bem definido, não pequeno nem lavado).
const PETAL_PATH =
  "M0 0 C-5.6 -24 -36 -33 -44 -56 C-50 -79 -31 -98 -15 -91.5 " +
  "C-5.4 -87.4 0 -79 0 -69 C0 -79 5.4 -87.4 15 -91.5 " +
  "C31 -98 50 -79 44 -56 C36 -33 5.6 -24 0 0 Z";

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
  const light = lighten(base, 0.42);
  const petalAlt = isVirada ? "#D9A93B" : light;
  const petalEdge = isVirada ? "rgba(122,90,10,0.45)" : darken(base, 0.28);

  const petals = [45, 135, 225, 315].map((deg, i) => ({
    deg,
    fill: i % 2 === 0 ? `url(#petalLight-${uid})` : `url(#petalWhite-${uid})`,
  }));

  // Identidade exclusiva da +Milionária: trevo verde neon em medalhão de vidro,
  // com aro ciano/roxo e detalhe dourado, alinhado à identidade visual do Shark-Loto.
  if (lotteryId === "maismilionaria") {
    return (
      <svg width={size} height={size} viewBox="0 0 256 256" className={className}
        role="img" aria-hidden="true" shapeRendering="geometricPrecision"
        style={{ flexShrink: 0, display: "block" }} data-lottery-icon={lotteryId}>
        <defs>
          <radialGradient id={`plus-glass-${uid}`} cx="30%" cy="18%" r="85%">
            <stop offset="0%" stopColor="#18334A" />
            <stop offset="58%" stopColor="#071421" />
            <stop offset="100%" stopColor="#020711" />
          </radialGradient>
          <linearGradient id={`plus-ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#22E8F5" />
            <stop offset="48%" stopColor="#8B5CF6" />
            <stop offset="78%" stopColor="#E9B949" />
            <stop offset="100%" stopColor="#22E8F5" />
          </linearGradient>
          <linearGradient id={`plus-leaf-${uid}`} x1="0" y1="0" x2="0.8" y2="1">
            <stop offset="0%" stopColor="#A7FF65" />
            <stop offset="48%" stopColor="#20E65A" />
            <stop offset="100%" stopColor="#008C35" />
          </linearGradient>
        </defs>
        <circle cx="128" cy="128" r="119" fill={`url(#plus-glass-${uid})`} stroke={`url(#plus-ring-${uid})`} strokeWidth="7" />
        <circle cx="128" cy="128" r="108" fill="none" stroke="#A7D9E8" strokeOpacity=".2" strokeWidth="2" />
        <g fill={`url(#plus-leaf-${uid})`} stroke="#8CFF5D" strokeWidth="2.5" style={{ filter: "drop-shadow(0 0 7px rgba(30,255,90,.8))" }}>
          <ellipse cx="94" cy="91" rx="29" ry="38" transform="rotate(-38 94 91)" />
          <ellipse cx="162" cy="91" rx="29" ry="38" transform="rotate(38 162 91)" />
          <ellipse cx="94" cy="151" rx="29" ry="38" transform="rotate(38 94 151)" />
          <ellipse cx="162" cy="151" rx="29" ry="38" transform="rotate(-38 162 151)" />
        </g>
        <path d="M128 119 C121 151 137 177 111 204" fill="none" stroke="#8CFF45" strokeWidth="8" strokeLinecap="round" />
        <path d="M42 54 Q82 20 132 24" fill="none" stroke="#FFFFFF" strokeOpacity=".22" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }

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
          <stop offset="0%" stopColor={lighten(base, 0.2)} />
          <stop offset="35%" stopColor={lighten(base, 0.07)} />
          <stop offset="62%" stopColor={base} />
          <stop offset="100%" stopColor={darken(base, 0.24)} />
        </linearGradient>
        {/* Tom claro saturado: bem distinto do branco, como na referência */}
        <linearGradient id={`petalLight-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={isVirada ? "#F7E08B" : lighten(base, 0.62)} />
          <stop offset="50%" stopColor={isVirada ? "#EBC65E" : lighten(base, 0.42)} />
          <stop offset="100%" stopColor={petalAlt} />
        </linearGradient>
        <linearGradient id={`petalWhite-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="60%" stopColor={isVirada ? "#FFF6DC" : lighten(base, 0.93)} />
          <stop offset="100%" stopColor={isVirada ? "#F6E7BC" : lighten(base, 0.85)} />
        </linearGradient>
        <radialGradient id={`sheen-${uid}`} cx="0.3" cy="0.16" r="0.8">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.26" />
          <stop offset="40%" stopColor="#ffffff" stopOpacity="0.09" />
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
      <g opacity="0.28">
        {petals.map(({ deg }) => (
          <path
            key={`s-${deg}`}
            d={PETAL_PATH}
            fill="#000000"
            transform={`translate(128 135) rotate(${deg})`}
          />
        ))}
      </g>

      {/* Trevo: 4 pétalas-coração com volume e brilho 4D por pétala */}
      {petals.map(({ deg, fill }) => (
        <g key={deg} transform={`translate(128 128) rotate(${deg})`}>
          <path
            d={PETAL_PATH}
            fill={fill}
            stroke={petalEdge}
            strokeOpacity="0.45"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <ellipse cx="-13" cy="-66" rx="13" ry="20" fill="#ffffff" opacity="0.32" transform="rotate(-18 -13 -66)" />
        </g>
      ))}

      {/* Brilho de vidro sobre o tile */}
      <rect x="6" y="6" width="244" height="244" rx="60" fill={`url(#sheen-${uid})`} pointerEvents="none" />
    </svg>
  );
}
