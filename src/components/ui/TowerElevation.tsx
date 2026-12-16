"use client";

import { useId, type CSSProperties, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import type { StageStatus } from "@/lib/types";

export interface TowerStage {
  id: string;
  code: string;
  name: string;
  percent: number;
  status: StageStatus;
}

const VB_W = 240;
const VB_H = 320;
const GROUND = 280;
const BODY_X = 78;
const BODY_W = 84;
const PODIUM = 12;
const TOWER_H = 214;
const GAP = 3;
const MIN_BAND = 16;

interface Palette {
  doneFill: string;
  doneStroke: string;
  buildFill: string;
  buildStroke: string;
  hatch: string;
  pendingFill: string;
  pendingStroke: string;
  windowLit: string;
  windowOff: string;
  ground: string;
  shadow: string;
  shrub: string;
  shrubSoft: string;
  label: string;
  labelDone: string;
  labelStrong: string;
  crane: string;
  flagPole: string;
}

const PALETTES: Record<"light" | "dark", Palette> = {
  // Day: warm architectural charcoal silhouette with warm lit windows and orange active slab.
  light: {
    doneFill: "#1C1A17",
    doneStroke: "#1C1A17",
    buildFill: "#FFF5F0",
    buildStroke: "#EE5A1F",
    hatch: "#FFC9AD",
    pendingFill: "rgba(255,255,255,0.7)",
    pendingStroke: "#DFDAD0",
    windowLit: "#FBBF24",
    windowOff: "rgba(255,255,255,0.16)",
    ground: "#DFDAD0",
    shadow: "rgba(20,19,17,0.06)",
    shrub: "#EAE6DF",
    shrubSoft: "#F4F2EE",
    label: "#9B958B",
    labelDone: "#524E47",
    labelStrong: "#141311",
    crane: "#524E47",
    flagPole: "#141311",
  },
  // Night: warm charcoal tower with golden windows and bright orange active stage.
  dark: {
    doneFill: "#26231F",
    doneStroke: "#3B3731",
    buildFill: "rgba(238,90,31,0.16)",
    buildStroke: "#F9763C",
    hatch: "rgba(249,118,60,0.34)",
    pendingFill: "rgba(255,255,255,0.03)",
    pendingStroke: "rgba(255,255,255,0.2)",
    windowLit: "#FBBF24",
    windowOff: "rgba(255,255,255,0.08)",
    ground: "rgba(255,255,255,0.2)",
    shadow: "rgba(0,0,0,0.4)",
    shrub: "rgba(255,255,255,0.09)",
    shrubSoft: "rgba(255,255,255,0.05)",
    label: "rgba(255,255,255,0.4)",
    labelDone: "rgba(255,255,255,0.68)",
    labelStrong: "#FFFFFF",
    crane: "rgba(255,255,255,0.65)",
    flagPole: "rgba(255,255,255,0.75)",
  },
};

interface Band {
  stage: TowerStage;
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Stacks one band per stage from the ground up. Band height follows the stage's share of the payment plan. */
function layoutBands(stages: TowerStage[]): Band[] {
  const total = stages.reduce((sum, s) => sum + Math.max(s.percent, 0), 0) || 1;
  const raw = stages.map((s) => Math.max(MIN_BAND, (Math.max(s.percent, 0) / total) * TOWER_H));
  const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
  let cursor = GROUND;

  return stages.map((stage, index) => {
    const full = (raw[index] / rawSum) * TOWER_H;
    const bottom = cursor;
    cursor -= full;
    const podium = index === 0;
    return {
      stage,
      index,
      x: podium ? BODY_X - PODIUM : BODY_X,
      w: podium ? BODY_W + PODIUM * 2 : BODY_W,
      y: bottom - full + GAP / 2,
      h: full - GAP,
    };
  });
}

function windowsFor(band: Band): Array<{ key: string; x: number; y: number; lit: boolean; delay: number }> {
  const cols = band.index === 0 ? 8 : 6;
  const rows = Math.max(1, Math.floor((band.h - 4) / 11));
  const padX = 8;
  const stepX = (band.w - padX * 2) / cols;
  const stepY = band.h / rows;
  const out: Array<{ key: string; x: number; y: number; lit: boolean; delay: number }> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out.push({
        key: `${r}-${c}`,
        x: band.x + padX + c * stepX + (stepX - 7) / 2,
        y: band.y + r * stepY + (stepY - 5) / 2,
        lit: (band.index * 7 + r * 3 + c * 5) % 5 !== 0,
        delay: band.index * 80 + 500 + ((r * 5 + c * 3) % 7) * 45,
      });
    }
  }
  return out;
}

const STATUS_WORD: Record<StageStatus, string> = {
  COMPLETED: "complete",
  IN_PROGRESS: "under construction",
  PENDING: "not started",
};

/**
 * The tower as a living chart: each band is a payment stage, its height is that stage's
 * share of the agreement value, and it fills in as construction is certified.
 */
export function TowerElevation({
  stages,
  selectedId,
  onSelect,
  showLabels = true,
  tone = "light",
  className,
}: {
  stages: TowerStage[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  showLabels?: boolean;
  tone?: "light" | "dark";
  className?: string;
}) {
  const hatchId = `hatch-${useId().replace(/:/g, "")}`;
  const p = PALETTES[tone];
  const bands = layoutBands(stages);
  const interactive = Boolean(onSelect);
  const selected = bands.find((b) => b.stage.id === selectedId) ?? null;
  const active = bands.find((b) => b.stage.status === "IN_PROGRESS") ?? null;
  const completedCount = stages.filter((s) => s.status === "COMPLETED").length;
  const allDone = stages.length > 0 && completedCount === stages.length;
  const top = bands.length > 0 ? bands[bands.length - 1] : null;

  const handleKey = (event: KeyboardEvent<SVGGElement>, id: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect?.(id);
    }
  };

  return (
    <svg
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      className={cn("h-auto w-full select-none", className)}
      role={interactive ? "group" : "img"}
      aria-label={`${completedCount} of ${stages.length} construction stages complete`}
    >
      <defs>
        <pattern id={hatchId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke={p.hatch} strokeWidth="2.4" />
        </pattern>
      </defs>

      {/* Ground */}
      <ellipse cx="120" cy={GROUND + 7} rx="94" ry="5" fill={p.shadow} />
      <line
        x1="16"
        y1={GROUND + 0.75}
        x2="224"
        y2={GROUND + 0.75}
        stroke={p.ground}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="34" cy={GROUND - 5} r="6" fill={p.shrub} />
      <circle cx="44" cy={GROUND - 3.5} r="4" fill={p.shrubSoft} />
      <circle cx="204" cy={GROUND - 4.5} r="5.5" fill={p.shrub} />

      {bands.map((band) => {
        const { stage } = band;
        const isSelected = stage.id === selectedId;
        const done = stage.status === "COMPLETED";
        const building = stage.status === "IN_PROGRESS";
        const label = `${stage.code} ${stage.name}, ${STATUS_WORD[stage.status]}, ${stage.percent}% of the agreement value`;

        return (
          <g key={stage.id} className="tw-band" style={{ "--d": `${band.index * 80}ms` } as CSSProperties}>
            <g
              className={interactive ? "tw-hit" : undefined}
              role={interactive ? "button" : undefined}
              tabIndex={interactive ? 0 : undefined}
              aria-label={interactive ? label : undefined}
              aria-pressed={interactive ? isSelected : undefined}
              onClick={interactive ? () => onSelect?.(stage.id) : undefined}
              onKeyDown={interactive ? (event) => handleKey(event, stage.id) : undefined}
            >
              <rect
                className={cn("tw-body", building && "tw-hatch")}
                x={band.x}
                y={band.y}
                width={band.w}
                height={band.h}
                rx="3"
                fill={done ? p.doneFill : building ? p.buildFill : p.pendingFill}
                stroke={done ? p.doneStroke : building ? p.buildStroke : p.pendingStroke}
                strokeWidth={building ? 1.5 : 1.2}
                strokeDasharray={done ? undefined : building ? "6 4" : "3 4"}
              />
              {building && (
                <rect
                  x={band.x + 1}
                  y={band.y + 1}
                  width={band.w - 2}
                  height={band.h - 2}
                  rx="2.5"
                  fill={`url(#${hatchId})`}
                  opacity="0.75"
                  pointerEvents="none"
                />
              )}
              {done &&
                windowsFor(band).map((w) => (
                  <rect
                    key={w.key}
                    className="tw-window"
                    style={{ "--d": `${w.delay}ms` } as CSSProperties}
                    x={w.x}
                    y={w.y}
                    width="7"
                    height="5"
                    rx="1.2"
                    fill={w.lit ? p.windowLit : p.windowOff}
                    pointerEvents="none"
                  />
                ))}
              {interactive && (
                <rect x="22" y={band.y - GAP / 2} width="196" height={band.h + GAP} fill="transparent" />
              )}
            </g>

            {showLabels && (
              <>
                <text
                  x={BODY_X - PODIUM - 12}
                  y={band.y + band.h / 2 + 3}
                  textAnchor="end"
                  fontSize="9"
                  className="font-mono"
                  fill={isSelected ? p.labelStrong : p.label}
                  fontWeight={isSelected ? 600 : 400}
                  pointerEvents="none"
                >
                  {String(band.index + 1).padStart(2, "0")}
                </text>
                <text
                  x={BODY_X + BODY_W + PODIUM + 12}
                  y={band.y + band.h / 2 + 3}
                  textAnchor="start"
                  fontSize="9"
                  className="num"
                  fill={isSelected ? p.labelStrong : done ? p.labelDone : p.label}
                  fontWeight={isSelected ? 600 : 500}
                  pointerEvents="none"
                >
                  {stage.percent}%
                </text>
              </>
            )}
          </g>
        );
      })}

      {/* One ring that glides between bands as the selection changes */}
      {selected && (
        <rect
          className="tw-select"
          style={{
            x: selected.x - 4,
            y: selected.y - 4,
            width: selected.w + 8,
            height: selected.h + 8,
          }}
          rx="6"
          fill="none"
          stroke="#EE5A1F"
          strokeWidth="1.8"
          pointerEvents="none"
        />
      )}

      {/* Tower crane working on the stage that is under construction */}
      {active && (
        <g className="animate-fade" style={{ "--d": "900ms" } as CSSProperties} pointerEvents="none">
          <g className="tw-crane">
            {(() => {
              const mastX = active.x + active.w - 16;
              const base = active.y;
              const jib = base - 30;
              return (
                <>
                  <line x1={mastX} y1={base} x2={mastX} y2={base - 36} stroke={p.crane} strokeWidth="1.7" />
                  <line
                    x1={mastX - 46}
                    y1={jib}
                    x2={mastX + 15}
                    y2={jib}
                    stroke={p.crane}
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                  <line x1={mastX} y1={base - 36} x2={mastX - 24} y2={jib} stroke={p.crane} strokeWidth="0.9" />
                  <line x1={mastX} y1={base - 36} x2={mastX + 12} y2={jib} stroke={p.crane} strokeWidth="0.9" />
                  <rect x={mastX + 8} y={jib} width="7" height="5.5" rx="1" fill={p.crane} />
                  <line x1={mastX - 36} y1={jib} x2={mastX - 36} y2={jib + 15} stroke="#EE5A1F" strokeWidth="1.1" />
                  <rect x={mastX - 40.5} y={jib + 15} width="9" height="5.5" rx="1" fill="#EE5A1F" />
                </>
              );
            })()}
          </g>
        </g>
      )}

      {/* Handover flag once every stage is complete */}
      {allDone && top && (
        <g className="animate-fade" style={{ "--d": "1000ms" } as CSSProperties} pointerEvents="none">
          <line x1="120" y1={top.y} x2="120" y2={top.y - 24} stroke={p.flagPole} strokeWidth="1.6" />
          <path d={`M120 ${top.y - 24} l16 5 l-16 5 z`} fill="#EE5A1F" />
        </g>
      )}
    </svg>
  );
}
