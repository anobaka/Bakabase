export type BadgeCornerState = "planned" | "pending" | "syncing" | "failed";

const colors = {
  planned: "#098044",
  pending: "#c27900",
  syncing: "#006fee",
  failed: "#cf3147",
};

export default function PendingBadgeCorner({ state = "planned" }: { state?: BadgeCornerState }) {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute -right-[5px] -top-[5px] block size-4 overflow-visible"
      data-badge-corner={state}
      height="16"
      viewBox="0 0 16 16"
      width="16"
    >
      <circle cx="8" cy="8" fill={colors[state]} r="7.5" stroke="white" />
      <g fill="none" stroke="white" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5">
        {state === "planned" && <path d="M4.8 8h6.4M8 4.8v6.4" />}
        {state === "pending" && (
          <>
            <circle cx="8" cy="8" r="4.35" />
            <path d="M8 5.5V8l1.95 1.15" />
          </>
        )}
        {state === "syncing" && (
          <g className="origin-center motion-safe:animate-spin">
            <circle cx="8" cy="8" opacity=".36" r="4.25" />
            <circle cx="8" cy="8" r="4.25" strokeDasharray="19 7.71" />
          </g>
        )}
        {state === "failed" && (
          <g fill="white" stroke="none">
            <rect height="6" rx=".925" width="1.85" x="7.075" y="3.6" />
            <circle cx="8" cy="11.4" r="1" />
          </g>
        )}
      </g>
    </svg>
  );
}
