/**
 * The yellow wooden school ruler every Indian classroom has, laid along the
 * line between the two halves of the sign-in page (owner's idea, 2026-12-21).
 * Centimetres down the right edge with numbers 1–30, inches down the left
 * edge, black print, and the maker's mark: here, mSkool.
 *
 * Real sizes (1 cm = 37.8 CSS px, 1 in = 96 px), so it is a true 30 cm ruler
 * on a screen at normal zoom. Pure SVG and CSS: no image to download, no
 * script, one path for all ~400 ticks. It is drawn once and never moves.
 */

const CM = 37.795;
const INCH = 96;
const ZERO = 14; // blank wood before the 0 line, as on the real thing
const WIDTH = 52;
const LENGTH = Math.round(ZERO * 2 + CM * 30); // 30 cm plus both ends

/** Half-pixel positions keep 1px ticks crisp. */
const at = (y: number) => Math.round(y) + 0.5;

function ticks(): string {
  let d = "";
  // Millimetres from the right edge: 5 px, half-centimetre 8 px, centimetre 13 px.
  for (let mm = 0; mm <= 300; mm += 1) {
    const y = at(ZERO + (mm * CM) / 10);
    const len = mm % 10 === 0 ? 13 : mm % 5 === 0 ? 8.5 : 5;
    d += `M${WIDTH} ${y}h-${len}`;
  }
  // Eighths of an inch from the left edge.
  for (let e = 0; ZERO + (e * INCH) / 8 <= LENGTH - ZERO + 0.5; e += 1) {
    const y = at(ZERO + (e * INCH) / 8);
    const len = e % 8 === 0 ? 13 : e % 4 === 0 ? 9.5 : e % 2 === 0 ? 7 : 4.5;
    d += `M0 ${y}h${len}`;
  }
  // The two zero lines run right across, like the printed end mark.
  return d;
}

const TICKS = ticks();

export function Ruler({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={className}
      style={{
        width: WIDTH,
        height: LENGTH,
        borderRadius: 3,
        // Yellow paint over wood: long grain streaks, a lighter worn middle,
        // and a bevel (bright left edge, dark right edge).
        backgroundColor: "#E7B51E",
        backgroundImage: [
          "linear-gradient(90deg, rgb(255 255 255 / 0.38) 0, rgb(255 255 255 / 0) 3px, rgb(0 0 0 / 0) calc(100% - 4px), rgb(110 62 0 / 0.42) 100%)",
          "repeating-linear-gradient(90deg, rgb(150 92 0 / 0.07) 0 1px, transparent 1px 5px, rgb(255 236 170 / 0.10) 5px 6px, transparent 6px 9px, rgb(150 92 0 / 0.05) 9px 11px, transparent 11px 16px)",
          "linear-gradient(90deg, transparent 18%, rgb(255 230 140 / 0.22) 30%, transparent 44%, rgb(170 105 0 / 0.10) 62%, transparent 74%)",
          "linear-gradient(180deg, rgb(255 255 255 / 0.10), rgb(120 70 0 / 0.08) 35%, rgb(255 240 190 / 0.10) 60%, rgb(120 70 0 / 0.10))",
        ].join(","),
        boxShadow:
          "0 0 0 1px rgb(90 55 0 / 0.45), -1px 0 0 rgb(0 0 0 / 0.35), 6px 0 18px -4px rgb(16 24 40 / 0.35), -6px 0 18px -4px rgb(0 0 0 / 0.55)",
      }}
    >
      <svg width={WIDTH} height={LENGTH} viewBox={`0 0 ${WIDTH} ${LENGTH}`} className="block">
        <g opacity={0.92}>
          <path d={TICKS} stroke="#1E1607" strokeWidth={1} shapeRendering="crispEdges" fill="none" />
          {/* Centimetre numbers, upright, just inside the long ticks. */}
          <g
            fill="#1E1607"
            fontSize={11}
            fontWeight={600}
            textAnchor="end"
            dominantBaseline="middle"
            style={{ fontFamily: "Arial, Helvetica, sans-serif", letterSpacing: "-0.04em" }}
          >
            {Array.from({ length: 30 }, (_, i) => (
              <text key={i} x={WIDTH - 14.5} y={ZERO + (i + 1) * CM}>
                {i + 1}
              </text>
            ))}
          </g>
          {/* Inch numbers, turned on their side as on the real ruler. */}
          <g
            fill="#1E1607"
            fontSize={10.5}
            fontWeight={600}
            textAnchor="middle"
            style={{ fontFamily: "Arial, Helvetica, sans-serif" }}
          >
            {Array.from({ length: 12 }, (_, i) => {
              const y = ZERO + (i + 1) * INCH;
              return y < LENGTH - ZERO ? (
                <text key={i} x={19} y={y} transform={`rotate(90 19 ${y})`} dominantBaseline="middle">
                  {i + 1}
                </text>
              ) : null;
            })}
          </g>
          {/* The maker's mark, between 2 and 3 inches. */}
          <text
            x={19}
            y={ZERO + INCH * 2.5}
            transform={`rotate(90 19 ${ZERO + INCH * 2.5})`}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#1E1607"
            fontSize={8}
            fontWeight={700}
            style={{ fontFamily: "Arial, Helvetica, sans-serif", letterSpacing: "0.02em" }}
          >
            mSkool
          </text>
        </g>
      </svg>
    </div>
  );
}
