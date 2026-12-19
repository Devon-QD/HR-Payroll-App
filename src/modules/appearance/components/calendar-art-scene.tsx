/**
 * The drawn pictures built into the Who's Out calendar: one landscape (sky,
 * the Northern Range, near hills, the sea) coloured and dressed for each
 * month and public holiday. Objects and places only, never people or
 * religious figures. An uploaded picture replaces the drawing (see
 * CalendarArt). Drawn 1600 × 160 and cropped to fit, so the middle carries
 * the detail: the wide month strip keeps the full width, the narrow holiday
 * card keeps the centre.
 */

import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";
import {
  calendarArtUrl,
  type CalendarArtIndex,
  type CalendarArtSlot,
  type HolidayArtKey,
} from "@/src/modules/appearance/lib/calendar-art";

type Motif =
  | { kind: "bunting"; colours: string[] }
  | { kind: "lights"; colours: string[] }
  | { kind: "rain" }
  | { kind: "birds" }
  | { kind: "blossoms"; colour: string }
  | { kind: "kites" }
  | { kind: "deyas" }
  | { kind: "moon-lanterns" }
  | { kind: "fireworks"; colours: string[] }
  | { kind: "confetti"; colours: string[] }
  | { kind: "boat" }
  | { kind: "garden" }
  | { kind: "star" };

type Scene = {
  sky: string;
  sun: string;
  far: string;
  near: string;
  sea: string;
  /** Night scenes draw a moon (sun colour) and a few stars. */
  night?: boolean;
  /** The sea comes up the picture (a boat on it). */
  highSea?: boolean;
  /** No sun or full moon (the scene draws its own, like Eid's crescent). */
  noSun?: boolean;
  motifs: Motif[];
};

const FLAG = ["#CE1126", "#FFFFFF", "#111111"];
const MAS = ["#E8336D", "#FFB020", "#2BB3A3", "#7B4FD6", "#F25C2A"];
const XMAS = ["#F25C54", "#FFD166", "#7BD389", "#7FC8F8", "#FFFFFF"];

const MONTHS: Record<number, Scene> = {
  1: { sky: "#CFE6F7", sun: "#FFD66B", far: "#86BFA0", near: "#3E8E63", sea: "#5AA9E6", motifs: [{ kind: "birds" }] },
  2: {
    sky: "#FFE3EC",
    sun: "#FFB020",
    far: "#F49AC1",
    near: "#C2407A",
    sea: "#4CC3C9",
    motifs: [{ kind: "bunting", colours: MAS }, { kind: "confetti", colours: MAS }],
  },
  3: { sky: "#E8F1FA", sun: "#FFD66B", far: "#9CCB9E", near: "#4F8F5C", sea: "#62A8DC", motifs: [{ kind: "blossoms", colour: "#F28CB8" }] },
  4: {
    sky: "#FFF4D6",
    sun: "#FFC94D",
    far: "#A9CF8A",
    near: "#6B9E3F",
    sea: "#5FB2D9",
    motifs: [{ kind: "blossoms", colour: "#F7C531" }, { kind: "kites" }],
  },
  5: { sky: "#DDEBF2", sun: "#FFCF70", far: "#8DBB98", near: "#3C7D4A", sea: "#4E9BCB", motifs: [{ kind: "blossoms", colour: "#E8572A" }] },
  6: { sky: "#C9D6E0", sun: "#F2E6B8", far: "#6F9C8A", near: "#2F6B55", sea: "#4D86A8", motifs: [{ kind: "rain" }] },
  7: { sky: "#D3E2DA", sun: "#F4E2A6", far: "#79A88A", near: "#2E6E4E", sea: "#4F92A8", motifs: [{ kind: "rain" }, { kind: "birds" }] },
  8: { sky: "#DCEBF7", sun: "#FFD66B", far: "#7FB08F", near: "#3A7D55", sea: "#4E9BCB", motifs: [{ kind: "bunting", colours: FLAG }] },
  9: { sky: "#CBD8E3", sun: "#F2E2AE", far: "#7A9DA0", near: "#36685E", sea: "#4A85A6", motifs: [{ kind: "rain" }, { kind: "birds" }] },
  10: {
    sky: "#3D3561",
    sun: "#F4E3B1",
    far: "#5B4F8A",
    near: "#2A2350",
    sea: "#31477A",
    night: true,
    motifs: [{ kind: "deyas" }],
  },
  11: { sky: "#B9C7D6", sun: "#EEE0B5", far: "#6E8FA3", near: "#3D5F72", sea: "#45708E", motifs: [{ kind: "rain" }] },
  12: {
    sky: "#1F2E4D",
    sun: "#F5E9C8",
    far: "#2F4A6B",
    near: "#1B3049",
    sea: "#2B4F7A",
    night: true,
    motifs: [{ kind: "lights", colours: XMAS }, { kind: "star" }],
  },
};

const HOLIDAYS: Record<HolidayArtKey, Scene> = {
  "new-year": {
    sky: "#1D2445",
    sun: "#F3E7C3",
    far: "#2E3A66",
    near: "#18203D",
    sea: "#2A3F73",
    night: true,
    motifs: [{ kind: "fireworks", colours: ["#FFD166", "#F25C54", "#7FC8F8", "#C3A6FF"] }],
  },
  carnival: MONTHS[2]!,
  baptist: {
    sky: "#FBE7D3",
    sun: "#F7B267",
    far: "#C9B79C",
    near: "#7E9A73",
    sea: "#6FA8DC",
    motifs: [{ kind: "bunting", colours: ["#FFFFFF", "#3F7CC9", "#F2C230"] }],
  },
  "good-friday": { sky: "#D9D3E6", sun: "#EBC9A0", far: "#9A90B5", near: "#6B6290", sea: "#7C8DB8", motifs: [] },
  "easter-monday": { sky: "#D7ECFA", sun: "#FFD66B", far: "#9CCB9E", near: "#4F9A5C", sea: "#5AA9E6", motifs: [{ kind: "kites" }] },
  "indian-arrival": {
    sky: "#FDE4C8",
    sun: "#F5A04A",
    far: "#C9A27E",
    near: "#8C7B5A",
    sea: "#5B93C7",
    highSea: true,
    motifs: [{ kind: "boat" }, { kind: "birds" }],
  },
  "corpus-christi": { sky: "#E3F2DC", sun: "#FFD66B", far: "#A6CF8E", near: "#5E9A45", sea: "#5FB2D9", motifs: [{ kind: "garden" }] },
  labour: {
    sky: "#E4EEF7",
    sun: "#FFC94D",
    far: "#8FB3A0",
    near: "#4C7F68",
    sea: "#4E9BCB",
    motifs: [{ kind: "bunting", colours: ["#D93A3A", "#FFFFFF"] }],
  },
  emancipation: {
    sky: "#FCE9C9",
    sun: "#F2A93B",
    far: "#C7A574",
    near: "#7F8F4E",
    sea: "#5B93C7",
    motifs: [{ kind: "bunting", colours: ["#C8102E", "#F2B705", "#2E8B57"] }],
  },
  independence: {
    sky: "#2A2F55",
    sun: "#F3E7C3",
    far: "#3A4677",
    near: "#1F2547",
    sea: "#2C477E",
    night: true,
    motifs: [{ kind: "bunting", colours: FLAG }, { kind: "fireworks", colours: ["#CE1126", "#FFFFFF", "#FFD166"] }],
  },
  republic: MONTHS[8]!,
  divali: MONTHS[10]!,
  eid: {
    sky: "#1E3A4F",
    sun: "#F6EBC6",
    far: "#2D5468",
    near: "#173244",
    sea: "#2A5878",
    night: true,
    noSun: true,
    motifs: [{ kind: "moon-lanterns" }],
  },
  christmas: MONTHS[12]!,
  boxing: { sky: "#DDEBF5", sun: "#FFD66B", far: "#8DBBA0", near: "#3F7F62", sea: "#4E9BCB", motifs: [{ kind: "lights", colours: XMAS }] },
  other: MONTHS[1]!,
};

const QUIET: Scene = { sky: "#DDEFF5", sun: "#FFD66B", far: "#9CCBB0", near: "#4E9573", sea: "#5AB0D6", motifs: [{ kind: "birds" }] };

function sceneFor(slot: CalendarArtSlot): Scene {
  if (slot === "quiet") return QUIET;
  if (slot.startsWith("month-")) return MONTHS[Number(slot.slice(6))] ?? QUIET;
  return HOLIDAYS[slot.slice(8) as HolidayArtKey] ?? QUIET;
}

/** A sagging line between two posts, as a quadratic curve; y at t along it. */
function swag(x0: number, x1: number, y: number, sag: number) {
  const mid = (x0 + x1) / 2;
  return {
    d: `M${x0} ${y} Q${mid} ${y + sag * 2} ${x1} ${y}`,
    at: (t: number) => ({ x: x0 + (x1 - x0) * t, y: y + 2 * sag * 2 * t * (1 - t) }),
  };
}

const SWAGS = [0, 200, 400, 600, 800, 1000, 1200, 1400].map((x) => swag(x, x + 200, 24, 9));

function Bunting({ colours }: { colours: string[] }) {
  let n = 0;
  return (
    <g>
      {SWAGS.map((s, i) => (
        <g key={i}>
          <path d={s.d} stroke="#5E5E5E" strokeOpacity={0.5} strokeWidth={1.2} fill="none" />
          {[0.15, 0.32, 0.5, 0.68, 0.85].map((t) => {
            const p = s.at(t);
            const colour = colours[n++ % colours.length]!;
            return (
              <path
                key={t}
                d={`M${p.x - 8} ${p.y} L${p.x + 8} ${p.y} L${p.x} ${p.y + 18}Z`}
                fill={colour}
                stroke="#000"
                strokeOpacity={0.08}
              />
            );
          })}
        </g>
      ))}
    </g>
  );
}

function Lights({ colours }: { colours: string[] }) {
  let n = 0;
  return (
    <g>
      {SWAGS.map((s, i) => (
        <g key={i}>
          <path d={s.d} stroke="#20262E" strokeOpacity={0.55} strokeWidth={1.2} fill="none" />
          {[0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map((t) => {
            const p = s.at(t);
            const colour = colours[n++ % colours.length]!;
            return (
              <g key={t}>
                <circle cx={p.x} cy={p.y + 6} r={7} fill={colour} opacity={0.25} />
                <circle cx={p.x} cy={p.y + 6} r={3.5} fill={colour} />
              </g>
            );
          })}
        </g>
      ))}
    </g>
  );
}

function Rain() {
  const lines = [];
  for (let i = 0; i < 70; i++) {
    const x = (i * 157) % 1600;
    const y = 22 + ((i * 53) % 90);
    lines.push(<path key={i} d={`M${x} ${y} l-6 14`} stroke="#FFFFFF" strokeOpacity={0.6} strokeWidth={1.5} strokeLinecap="round" />);
  }
  return <g>{lines}</g>;
}

function Birds() {
  return (
    <g stroke="#2C3A3A" strokeOpacity={0.55} strokeWidth={1.6} fill="none" strokeLinecap="round">
      {[
        [690, 58],
        [722, 48],
        [748, 62],
        [1180, 44],
        [1206, 52],
        [330, 50],
      ].map(([x, y]) => (
        <path key={`${x}-${y}`} d={`M${x! - 7} ${y! - 4} Q${x! - 3} ${y! - 6} ${x} ${y} Q${x! + 3} ${y! - 6} ${x! + 7} ${y! - 4}`} />
      ))}
    </g>
  );
}

function Blossoms({ colour }: { colour: string }) {
  return (
    <g>
      {[
        [300, 112, 1],
        [760, 106, 1.2],
        [1260, 110, 1],
        [560, 118, 0.7],
        [1500, 114, 0.8],
      ].map(([x, y, s]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
          <path d="M0 0 L0 -30 M0 -18 L-10 -28 M0 -22 L10 -31" stroke="#5C4632" strokeWidth={3} strokeLinecap="round" />
          <circle cx={-12} cy={-34} r={12} fill={colour} />
          <circle cx={4} cy={-40} r={15} fill={colour} />
          <circle cx={16} cy={-32} r={11} fill={colour} />
          <circle cx={-2} cy={-28} r={10} fill={colour} opacity={0.85} />
        </g>
      ))}
    </g>
  );
}

function Kites() {
  return (
    <g>
      {[
        [640, 50, "#F25C54", "#FFD166"],
        [880, 38, "#2BB3A3", "#FFFFFF"],
        [1080, 58, "#7B4FD6", "#FFB020"],
      ].map(([x, y, a, b]) => (
        <g key={String(x)} transform={`translate(${x} ${y})`}>
          <path d="M0 -16 L12 0 L0 20 L-12 0Z" fill={String(a)} />
          <path d="M0 -16 L12 0 L0 0Z" fill={String(b)} opacity={0.85} />
          <path d="M0 20 q6 10 0 18 q-6 8 2 16" stroke="#5E5E5E" strokeOpacity={0.6} fill="none" strokeWidth={1.2} />
        </g>
      ))}
    </g>
  );
}

function Deyas() {
  const xs = [560, 610, 660, 710, 760, 810, 860, 910, 960, 1010, 1060];
  return (
    <g>
      {xs.map((x, i) => {
        const y = 128 - Math.abs(i - 5) * 1.5;
        return (
          <g key={x} transform={`translate(${x} ${y})`}>
            <circle cx={0} cy={-12} r={12} fill="#FFC857" opacity={0.18} />
            <path d="M-10 0 Q0 10 10 0 Z" fill="#C8693A" />
            <path d="M0 -2 Q-4 -8 0 -16 Q4 -8 0 -2Z" fill="#FFD166" />
          </g>
        );
      })}
    </g>
  );
}

function MoonLanterns({ sky }: { sky: string }) {
  return (
    <g>
      <circle cx={980} cy={56} r={22} fill="#F6EBC6" />
      <circle cx={990} cy={50} r={20} fill={sky} />
      {[620, 700, 1180, 1260, 820].map((x, i) => {
        const drop = 30 + (i % 3) * 10;
        return (
          <g key={x}>
            <path d={`M${x} 18 L${x} ${18 + drop}`} stroke="#E9D9A6" strokeOpacity={0.6} strokeWidth={1} />
            <circle cx={x} cy={18 + drop + 12} r={14} fill="#FFC857" opacity={0.18} />
            <rect x={x - 7} y={18 + drop} width={14} height={22} rx={4} fill="#E8A23A" />
            <rect x={x - 4} y={18 + drop + 5} width={8} height={12} rx={2} fill="#FFE08A" />
          </g>
        );
      })}
    </g>
  );
}

function Fireworks({ colours }: { colours: string[] }) {
  return (
    <g>
      {[
        [640, 52, 26],
        [900, 40, 32],
        [1140, 60, 24],
        [380, 46, 20],
      ].map(([cx, cy, r], i) => {
        const colour = colours[i % colours.length]!;
        return (
          <g key={cx}>
            {Array.from({ length: 12 }, (_, k) => {
              const a = (k / 12) * Math.PI * 2;
              return (
                <circle key={k} cx={cx! + Math.cos(a) * r!} cy={cy! + Math.sin(a) * r!} r={2.4} fill={colour} />
              );
            })}
            <circle cx={cx} cy={cy} r={3} fill={colour} />
          </g>
        );
      })}
    </g>
  );
}

function Confetti({ colours }: { colours: string[] }) {
  return (
    <g>
      {Array.from({ length: 60 }, (_, i) => {
        const x = (i * 263) % 1600;
        const y = 40 + ((i * 71) % 80);
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={6}
            height={3}
            rx={1}
            fill={colours[i % colours.length]}
            transform={`rotate(${(i * 37) % 180} ${x + 3} ${y + 1.5})`}
          />
        );
      })}
    </g>
  );
}

function Boat() {
  return (
    <g transform="translate(820 118)">
      <path d="M-46 0 L46 0 L34 14 L-34 14Z" fill="#6B4A32" />
      <path d="M-4 0 L-4 -58" stroke="#5C4632" strokeWidth={3} />
      <path d="M0 -56 L34 -8 L0 -8Z" fill="#FFF8EC" />
      <path d="M-8 -50 L-36 -10 L-8 -10Z" fill="#F4E6CF" />
      <path d="M-70 18 q10 -4 20 0 t20 0 M40 18 q10 -4 20 0 t20 0" stroke="#FFFFFF" strokeOpacity={0.6} fill="none" />
    </g>
  );
}

function Garden() {
  const sprouts = [];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 14; i++) {
      const x = 520 + i * 42 + row * 14;
      const y = 120 + row * 8;
      sprouts.push(
        <g key={`${row}-${i}`} transform={`translate(${x} ${y})`}>
          <path d="M0 0 L0 -8" stroke="#2F6B2F" strokeWidth={2} />
          <path d="M0 -6 Q-7 -10 -8 -4 Q-3 -3 0 -6Z M0 -7 Q7 -11 8 -5 Q3 -4 0 -7Z" fill="#7CC36B" />
        </g>,
      );
    }
  }
  return <g>{sprouts}</g>;
}

function Star() {
  return (
    <path
      transform="translate(800 52)"
      d="M0 -18 L5 -6 L18 -6 L8 2 L12 15 L0 7 L-12 15 L-8 2 L-18 -6 L-5 -6Z"
      fill="#FFE08A"
    />
  );
}

function NightSky() {
  return (
    <g fill="#FFFFFF">
      {Array.from({ length: 40 }, (_, i) => (
        <circle key={i} cx={(i * 211) % 1600} cy={20 + ((i * 47) % 70)} r={i % 4 === 0 ? 1.6 : 1} opacity={0.75} />
      ))}
    </g>
  );
}

function SceneSvg({ scene }: { scene: Scene }) {
  const seaY = scene.highSea ? 122 : 140;
  return (
    <svg
      viewBox="0 0 1600 160"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
      aria-hidden
      focusable="false"
    >
      <rect width={1600} height={160} fill={scene.sky} />
      {scene.night ? <NightSky /> : null}
      {scene.noSun ? null : (
        <circle cx={scene.night ? 1180 : 960} cy={scene.night ? 46 : 60} r={scene.night ? 18 : 26} fill={scene.sun} />
      )}
      {scene.night || scene.noSun ? null : <circle cx={960} cy={60} r={40} fill={scene.sun} opacity={0.25} />}
      <path d="M0 105 C200 70 380 95 560 80 S900 60 1100 85 S1400 70 1600 90 V160 H0Z" fill={scene.far} />
      <path d="M0 132 C250 110 450 130 700 120 S1150 106 1350 124 S1550 117 1600 120 V160 H0Z" fill={scene.near} />
      <rect y={seaY} width={1600} height={160 - seaY} fill={scene.sea} />
      {scene.motifs.map((motif, i) => {
        switch (motif.kind) {
          case "bunting":
            return <Bunting key={i} colours={motif.colours} />;
          case "lights":
            return <Lights key={i} colours={motif.colours} />;
          case "rain":
            return <Rain key={i} />;
          case "birds":
            return <Birds key={i} />;
          case "blossoms":
            return <Blossoms key={i} colour={motif.colour} />;
          case "kites":
            return <Kites key={i} />;
          case "deyas":
            return <Deyas key={i} />;
          case "moon-lanterns":
            return <MoonLanterns key={i} sky={scene.sky} />;
          case "fireworks":
            return <Fireworks key={i} colours={motif.colours} />;
          case "confetti":
            return <Confetti key={i} colours={motif.colours} />;
          case "boat":
            return <Boat key={i} />;
          case "garden":
            return <Garden key={i} />;
          case "star":
            return <Star key={i} />;
        }
      })}
    </svg>
  );
}

/**
 * The picture for one slot: the organisation's upload when there is one,
 * otherwise the drawing. Decorative (hidden from screen readers); size it
 * with className.
 */
export function CalendarArt({
  index,
  slot,
  className,
  style,
}: {
  index: CalendarArtIndex | null;
  slot: CalendarArtSlot;
  className?: string;
  style?: CSSProperties;
}) {
  const url = index ? calendarArtUrl(index, slot) : null;
  return (
    <div aria-hidden className={cn("wo-art relative overflow-hidden", className)} style={style} data-art-slot={slot}>
      {url ? (
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${url})` }} />
      ) : (
        <SceneSvg scene={sceneFor(slot)} />
      )}
    </div>
  );
}
