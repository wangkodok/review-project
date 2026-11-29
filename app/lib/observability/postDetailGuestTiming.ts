import "server-only";

type Phase = "rateLimitMs" | "sessionMs" | "supabaseLookupMs";

export type PostDetailGuestTiming = {
  measure<T>(phase: Phase, run: () => PromiseLike<T>): Promise<T>;
  finish(): void;
};

const MAX_WINDOW_MS = 10 * 60 * 1000;
const UTC_SECOND = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

function parseUtcSecond(value: string) {
  if (value.length !== 20 || !UTC_SECOND.test(value)) return NaN;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === `${value.slice(0, -1)}.000Z`
    ? timestamp
    : NaN;
}

function readMonotonicTime() {
  try {
    const time = performance.now();
    return Number.isFinite(time) && time >= 0 ? time : undefined;
  } catch {
    return undefined;
  }
}

function elapsedSince(start: number | undefined) {
  try {
    const end = readMonotonicTime();
    if (start === undefined || end === undefined || end < start) return undefined;
    const elapsed = Math.round((end - start) * 100) / 100;
    return Number.isFinite(elapsed) ? elapsed : undefined;
  } catch {
    return undefined;
  }
}

export function createPostDetailGuestTiming(method: string): PostDetailGuestTiming | undefined {
  if (method !== "GET" || process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV !== "production") {
    return undefined;
  }

  const window = process.env.POST_DETAIL_PROD_TIMING_WINDOW;
  if (!window || window.length !== 41 || window[20] !== "/") return undefined;

  try {
    const start = parseUtcSecond(window.slice(0, 20));
    const end = parseUtcSecond(window.slice(21));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > MAX_WINDOW_MS) {
      return undefined;
    }

    const isInWindow = () => {
      const now = Date.now();
      return now >= start && now < end;
    };
    if (!isInWindow()) return undefined;

    const startedAt = readMonotonicTime();
    if (startedAt === undefined) return undefined;
    const durations: Partial<Record<Phase, number>> = {};
    let finished = false;

    return {
      async measure(phase, run) {
        const phaseStart = readMonotonicTime();
        try {
          return await run();
        } finally {
          durations[phase] = elapsedSince(phaseStart);
        }
      },
      finish() {
        if (finished) return;
        finished = true;
        try {
          const { rateLimitMs, sessionMs, supabaseLookupMs } = durations;
          const handlerMs = elapsedSince(startedAt);
          if (rateLimitMs === undefined || sessionMs === undefined || supabaseLookupMs === undefined ||
            handlerMs === undefined || !isInWindow()) return;

          console.info(JSON.stringify({ event: "post_detail_guest_timing", httpStatus: 200,
            rateLimitMs, sessionMs, supabaseLookupMs, handlerMs }));
        } catch { /* Diagnostics must not change the HTTP response. */ }
      },
    };
  } catch {
    return undefined;
  }
}
