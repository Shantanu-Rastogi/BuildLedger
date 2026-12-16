import { cn } from "@/lib/cn";

/** Three rising slabs: a building going up, and payments stacking with it. */
export function LogoMark({
  size = 36,
  inverted = false,
  className,
}: {
  size?: number;
  /** Light tile for dark backgrounds. */
  inverted?: boolean;
  className?: string;
}) {
  const tile = inverted ? "#FFFFFF" : "#141311";
  const slab = inverted ? "#141311" : "#FFFFFF";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="10" fill={tile} />
      <rect x="8" y="22.5" width="20" height="4.2" rx="1.4" fill={slab} />
      <rect x="11" y="16" width="14" height="4.2" rx="1.4" fill={slab} fillOpacity="0.82" />
      <rect x="14" y="9.5" width="8" height="4.2" rx="1.4" fill="#EE5A1F" />
    </svg>
  );
}
