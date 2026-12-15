import { useId } from "react";

type ReferenceIcon = {
  color: string;
  symbol: "clover" | "grid" | "5" | "6" | "T" | "star" | "7" | "+M" | "horseshoe";
};

// Símbolos e cores seguem a referência visual enviada: cada modalidade tem
// um emblema próprio. O restante da interface (cards, títulos e navegação)
// permanece inalterado.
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

function LotterySymbol({ symbol, uid, color }: { symbol: ReferenceIcon["symbol"]; uid: string; color: string }) {
  const shine = lighten(color, 0.72);
  if (symbol === "clover") {
    return (
      <g fill={shine} stroke="#D7FFE3" strokeWidth="3" strokeOpacity=".8">
        <ellipse cx="103" cy="91" rx="29" ry="43" transform="rotate(-38 103 91)" />
        <ellipse cx="153" cy="91" rx="29" ry="43" transform="rotate(38 153 91)" />
        <ellipse cx="103" cy="141" rx="29" ry="43" transform="rotate(38 103 141)" />
        <ellipse cx="153" cy="141" rx="29" ry="43" transform="rotate(-38 153 141)" />
        <path d="M128 119 C119 151 138 174 111 204" fill="none" stroke="#A7FFB9" strokeWidth="8" strokeLinecap="round" />
      </g>
    );
  }
  if (symbol === "grid") {
    return (
      <g transform="rotate(-12 128 128)">
        <rect x="48" y="69" width="160" height="118" rx="9" fill="#FFF9FF" stroke="#4A145B" strokeWidth="7" />
        {Array.from({ length: 15 }, (_, i) => {
          const col = i % 5;
          const row = Math.floor(i / 5);
          return (
            <g key={i}>
              <rect x={54 + col * 30} y={75 + row * 36} width="28" height="33" rx="3" fill="#FFFFFF" stroke="#6D3A7A" strokeWidth="1.5" />
              <text x={68 + col * 30} y={98 + row * 36} textAnchor="middle" fontSize="20" fontWeight="900" fill="#29122F">{i + 1}</text>
            </g>
          );
        })}
      </g>
    );
  }
  if (symbol === "star") {
    return (
      <g>
        <path d="M128 34 L151 91 L213 95 L165 135 L181 197 L128 163 L75 197 L91 135 L43 95 L105 91 Z"
          fill={shine} stroke="#FFF2B2" strokeWidth="8" strokeLinejoin="round" />
        <path d="M128 62 L145 105 L190 108 L155 137 L166 179 L128 155 L90 179 L101 137 L66 108 L111 105 Z"
          fill="none" stroke="#FFFFFF" strokeOpacity=".55" strokeWidth="4" />
        <g fill="#20E65A" stroke="#B7FF83" strokeWidth="2">
          <ellipse cx="115" cy="118" rx="13" ry="19" transform="rotate(-35 115 118)" />
          <ellipse cx="141" cy="118" rx="13" ry="19" transform="rotate(35 141 118)" />
          <ellipse cx="115" cy="143" rx="13" ry="19" transform="rotate(35 115 143)" />
          <ellipse cx="141" cy="143" rx="13" ry="19" transform="rotate(-35 141 143)" />
        </g>
      </g>
    );
  }
  if (symbol === "horseshoe") {
    return (
      <g>
        <path d="M72 55 C55 55 45 68 49 88 L69 181 C73 201 91 214 111 208 L111 176 C102 178 96 173 94 164 L78 91 C77 85 80 81 86 81 L170 81 C176 81 179 85 178 91 L162 164 C160 173 154 178 145 176 L145 208 C165 214 183 201 187 181 L207 88 C211 68 201 55 184 55 Z"
          fill={shine} stroke="#FFF0A6" strokeWidth="8" strokeLinejoin="round" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <g key={i} fill="#9A5A00" stroke="#FFE7A0" strokeWidth="3">
            <circle cx={68 + i * 3} cy={89 + i * 16} r="5" />
            <circle cx={188 - i * 3} cy={89 + i * 16} r="5" />
          </g>
        ))}
        <g fill="#20E65A">
          <ellipse cx="115" cy="116" rx="13" ry="19" transform="rotate(-35 115 116)" />
          <ellipse cx="141" cy="116" rx="13" ry="19" transform="rotate(35 141 116)" />
          <ellipse cx="115" cy="142" rx="13" ry="19" transform="rotate(35 115 142)" />
          <ellipse cx="141" cy="142" rx="13" ry="19" transform="rotate(-35 141 142)" />
        </g>
      </g>
    );
  }
  const label = symbol === "T" ? "T" : symbol;
  return (
    <g>
      <text x="132" y="163" textAnchor="middle" fontSize={symbol === "+M" ? "104" : "154"}
        fontWeight="900" fontStyle="italic" letterSpacing="-7"
        fill={shine} stroke="#FFFFFF" strokeWidth="4" paintOrder="stroke"
        style={{ filter: `drop-shadow(5px 8px 2px ${darken(color, 0.65)})` }}>{label}</text>
      <path d="M67 75 Q105 49 174 62" fill="none" stroke="#FFFFFF" strokeOpacity=".7" strokeWidth="7" strokeLinecap="round" />
      <g fill="#20E65A" stroke="#A7FF7B" strokeWidth="2">
        <ellipse cx="172" cy="166" rx="13" ry="18" transform="rotate(35 172 166)" />
        <ellipse cx="195" cy="166" rx="13" ry="18" transform="rotate(-35 195 166)" />
        <ellipse cx="172" cy="189" rx="13" ry="18" transform="rotate(-35 172 189)" />
        <ellipse cx="195" cy="189" rx="13" ry="18" transform="rotate(35 195 189)" />
      </g>
    </g>
  );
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
  const reference = REFERENCE_ICONS[lotteryId];

  // As 12 modalidades da referência usam esferas e símbolos próprios.
  // Mantém os ícones legados das demais modalidades sem alterar seus IDs.
  if (reference) {
    const color = reference.color;
    return (
      <svg width={size} height={size} viewBox="0 0 256 256" className={className}
        role="img" aria-label={lotteryId} shapeRendering="geometricPrecision"
        style={{ flexShrink: 0, display: "block" }} data-lottery-icon={lotteryId}>
        <defs>
          <radialGradient id={`orb-${uid}`} cx="30%" cy="17%" r="86%">
            <stop offset="0%" stopColor={lighten(color, 0.55)} />
            <stop offset="42%" stopColor={color} />
            <stop offset="100%" stopColor={darken(color, 0.62)} />
          </radialGradient>
          <linearGradient id={`rim-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".95" />
            <stop offset="28%" stopColor={lighten(color, 0.7)} />
            <stop offset="62%" stopColor={darken(color, 0.12)} />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity=".72" />
          </linearGradient>
          <radialGradient id={`glass-${uid}`} cx="28%" cy="15%" r="78%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".62" />
            <stop offset="35%" stopColor="#FFFFFF" stopOpacity=".13" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="128" cy="128" r="119" fill={`url(#orb-${uid})`} stroke={`url(#rim-${uid})`} strokeWidth="8" />
        <circle cx="128" cy="128" r="108" fill="none" stroke="#FFFFFF" strokeOpacity=".25" strokeWidth="3" />
        <ellipse cx="91" cy="48" rx="48" ry="15" fill="#FFFFFF" opacity=".18" transform="rotate(-28 91 48)" />
        <g><LotterySymbol symbol={reference.symbol} uid={uid} color={color} /></g>
        <circle cx="128" cy="128" r="115" fill={`url(#glass-${uid})`} pointerEvents="none" />
        <path d="M43 75 Q58 35 112 25" fill="none" stroke="#FFFFFF" strokeOpacity=".72" strokeWidth="7" strokeLinecap="round" />
        <path d="M164 225 Q211 205 225 158" fill="none" stroke="#FFFFFF" strokeOpacity=".2" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }

  const isVirada = lotteryId === "mega-da-virada";
  const legacyColors: Record<string, string> = {
    megasena: "#009444", lotofacil: "#930089", quina: "#260085",
    lotomania: "#F78100", duplasena: "#A61324", timemania: "#00A859",
    diadesorte: "#CB852B", supersete: "#8DC63F", milionaria: "#2E3078",
    maismilionaria: "#2E3078", loteca: "#009444",
  };
  const base = isVirada ? "#009444" : legacyColors[lotteryId] ?? FALLBACK_COLOR;
  const light = lighten(base, 0.42);
  const petals = [45, 135, 225, 315];

  return (
    <svg width={size} height={size} viewBox="0 0 256 256" className={className}
      role="img" aria-hidden="true" shapeRendering="geometricPrecision"
      style={{ flexShrink: 0, display: "block" }} data-lottery-icon={lotteryId}>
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
