import confetti from "canvas-confetti";

const CONFETTI_COLORS = ["#f5a524", "#facc15", "#fb7185", "#38bdf8", "#a78bfa", "#34d399"];
const STREAK_WINDOW_MS = 900;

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
      colors: CONFETTI_COLORS,
      decay: 0.9,
      disableForReducedMotion: true,
      gravity: 0.95,
      origin,
      particleCount: 22 + streak * 4,
      scalar: 0.78,
      shapes: ["square", "circle", "star"],
      spread: (nearTop ? 115 : 72) + streak * 6,
      startVelocity: (nearTop ? 18 : 24) + streak * 2,
      ticks: 110,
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
