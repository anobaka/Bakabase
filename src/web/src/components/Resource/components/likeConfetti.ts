import confetti from "canvas-confetti";

// Material Design filled thumb_up (24x24 viewBox, bounds x: 1..23, y: 1..21).
const THUMB_UP_PATH =
  "M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z";
const THUMB_COLORS = ["#f5a524", "#facc15", "#fbbf24", "#f59e0b", "#fde047"];
const STREAK_WINDOW_MS = 900;

function makeThumbShape(angleDeg: number): confetti.Shape {
  const rad = (angleDeg * Math.PI) / 180;
  const scale = 10 / 22;
  const cos = Math.cos(rad) * scale;
  const sin = Math.sin(rad) * scale;
  const cx = 12;
  const cy = 11;
  const matrix = [cos, sin, -sin, cos, -(cos * cx - sin * cy), -(sin * cx + cos * cy)];

  return {
    type: "path",
    path: THUMB_UP_PATH,
    // canvas-confetti expects a 6-number affine matrix array so it can serialize to workers.
    matrix: matrix as unknown as DOMMatrix,
  };
}

const THUMB_SHAPES: confetti.Shape[] = [-14, 0, 14].map(makeThumbShape);

let lastBurstAt = 0;
let streak = 0;

function resolveOrigin(target?: EventTarget | null) {
  if (typeof window === "undefined" || window.innerWidth <= 0 || window.innerHeight <= 0) {
    return undefined;
  }

  if (target instanceof Element) {
    const rect = target.getBoundingClientRect();

    if (rect.width > 0 || rect.height > 0) {
      const clamp = (value: number) => Math.min(1, Math.max(0, value));

      return {
        x: clamp((rect.left + rect.width / 2) / window.innerWidth),
        y: clamp((rect.top + rect.height / 2) / window.innerHeight),
      };
    }
  }

  return undefined;
}

export function burstLikeConfetti(target?: EventTarget | null) {
  const origin = resolveOrigin(target);

  if (!origin) return;

  const now = Date.now();

  streak = now - lastBurstAt <= STREAK_WINDOW_MS ? Math.min(streak + 1, 5) : 0;
  lastBurstAt = now;

  // Keep particles visible when the clicked button sits near a viewport edge.
  const nearTop = origin.y < 0.14;
  const baseAngle = origin.x < 0.12 ? 75 : origin.x > 0.88 ? 105 : 90;
  const jitter = (Math.random() - 0.5) * 18;

  try {
    void confetti({
      angle: baseAngle + jitter,
      colors: THUMB_COLORS,
      decay: 0.9,
      disableForReducedMotion: true,
      flat: true,
      gravity: 0.85,
      origin,
      particleCount: 12 + streak * 3,
      scalar: 1.65,
      shapes: THUMB_SHAPES,
      spread: (nearTop ? 115 : 76) + streak * 6,
      startVelocity: (nearTop ? 19 : 25) + streak * 2,
      ticks: 105,
      zIndex: 9999,
    });
  } catch {
    // Ignore environments without 2D canvas support.
  }
}

export function resetLikeConfettiState() {
  lastBurstAt = 0;
  streak = 0;
}
