import type { AppArea } from "@/src/lib/theme/area-colours";

/**
 * The built-in sign-in backdrop: an original vector illustration of what the
 * app does (a team in an org chart, a payslip, a leave calendar and a pay
 * trend), drawn in the organisation's colour and its matched area colours.
 * Decorative: the sign-in form carries all the meaning.
 */
export function LoginIllustration({
  brand,
  areas,
  className,
}: {
  brand: string;
  areas: Record<AppArea, string>;
  className?: string;
}) {
  const paper = "#ffffff";
  const soft = "#eef2f6";
  const ink = "#1c2433";
  const muted = "#6b7484";
  const line = "rgba(255,255,255,0.55)";
  const person = (x: number, y: number, r: number, colour: string) => (
    <g>
      <circle cx={x} cy={y} r={r} fill={paper} opacity={0.95} />
      <circle cx={x} cy={y - r * 0.28} r={r * 0.34} fill={colour} />
      <path d={`M${x - r * 0.6} ${y + r * 0.62} a${r * 0.6} ${r * 0.5} 0 0 1 ${r * 1.2} 0`} fill={colour} />
    </g>
  );

  return (
    <svg
      viewBox="0 0 640 520"
      preserveAspectRatio="xMidYMid meet"
      className={className}
      // Let the soft shapes run past the drawing to the panel's edge.
      style={{ overflow: "visible" }}
      aria-hidden
      focusable="false"
      data-testid="login-illustration"
    >
      {/* Soft shapes for depth */}
      <g fill={paper} opacity={0.06}>
        <circle cx="560" cy="70" r="150" />
        <circle cx="60" cy="500" r="170" />
        <circle cx="330" cy="300" r="90" />
      </g>
      <g fill={paper} opacity={0.18}>
        <circle cx="96" cy="120" r="3" />
        <circle cx="500" cy="210" r="2.5" />
        <circle cx="420" cy="470" r="3" />
        <circle cx="250" cy="90" r="2" />
        <circle cx="600" cy="380" r="2.5" />
      </g>

      {/* Org chart: a team */}
      <g stroke={line} strokeWidth="2" fill="none" strokeLinecap="round">
        <path d="M170 196 V222 H100 V244 M170 222 H240 V244 M100 280 V296 H66 V312 M100 296 H134 V312 M240 280 V296 H240 V312" />
      </g>
      {person(170, 176, 22, brand)}
      {person(100, 262, 19, areas.hr)}
      {person(240, 262, 19, areas.assets)}
      {person(66, 328, 15, areas.payroll)}
      {person(134, 328, 15, areas.payroll)}
      {person(240, 328, 15, areas.hr)}

      {/* Payslip */}
      <g transform="translate(330 150) rotate(-4)">
        <rect width="200" height="236" rx="14" fill={paper} />
        <rect x="18" y="20" width="84" height="10" rx="5" fill={brand} />
        <rect x="18" y="38" width="128" height="7" rx="3.5" fill={soft} />
        <rect x="18" y="62" width="164" height="1.5" fill={soft} />
        <g fontFamily="inherit" fontSize="11" fill={muted}>
          <text x="18" y="84">Basic salary</text>
          <text x="18" y="106">Allowances</text>
          <text x="18" y="128">PAYE · NIS</text>
          <text x="18" y="166">Net pay</text>
        </g>
        <g fontFamily="inherit" fontSize="11" fill={ink} textAnchor="end">
          <text x="182" y="84">12,400.00</text>
          <text x="182" y="106">850.00</text>
          <text x="182" y="128">−2,310.00</text>
        </g>
        <rect x="18" y="142" width="164" height="1.5" fill={soft} />
        <text x="182" y="168" fontFamily="inherit" fontSize="17" fontWeight="600" fill={brand} textAnchor="end">
          10,940.00
        </text>
        <rect x="18" y="190" width="164" height="28" rx="8" fill={soft} />
        <circle cx="38" cy="204" r="6" fill={areas.payroll} />
        <text x="52" y="208" fontFamily="inherit" fontSize="11" fill={ink}>
          Paid
        </text>
      </g>

      {/* Leave calendar */}
      <g transform="translate(470 330)">
        <rect width="124" height="108" rx="12" fill={paper} />
        <path d="M0 12 a12 12 0 0 1 12 -12 h100 a12 12 0 0 1 12 12 v14 h-124 z" fill={areas.hr} />
        <g fill={soft}>
          {[0, 1, 2, 3, 4].map((col) =>
            [0, 1, 2].map((row) => (
              <rect key={`${col}-${row}`} x={12 + col * 21} y={38 + row * 21} width="16" height="14" rx="3" />
            )),
          )}
        </g>
        <rect x="33" y="59" width="58" height="14" rx="3" fill={areas.hr} opacity="0.55" />
      </g>

      {/* Pay trend */}
      <g transform="translate(48 390)">
        <rect width="250" height="92" rx="14" fill={paper} opacity="0.12" />
        <polyline
          points="18,70 62,58 106,60 150,40 194,32 232,16"
          fill="none"
          stroke={paper}
          strokeOpacity="0.85"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="232" cy="16" r="5" fill={paper} />
      </g>
    </svg>
  );
}
