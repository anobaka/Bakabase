import { LuPlus } from "react-icons/lu";

export default function PendingBadgeCorner() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -right-1 -top-1 flex size-3 items-center justify-center rounded-full bg-current ring-1 ring-content1"
    >
      <LuPlus className="size-2.5 text-content1" strokeWidth={3.5} />
    </span>
  );
}
