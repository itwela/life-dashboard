// The lock's rules, shared by the page and the server (convex/lock.ts).

const MINUTE = 60_000;

/** The page locks itself after this long without use. */
export const IDLE_MS = 60 * MINUTE;
/** While he is using it, it tells the server so, at most this often. */
export const STAY_EVERY_MS = 4 * MINUTE;
/** A tab that nobody has used for that long may lock the browser, if no other tab of it was heard from in this time. */
export const QUIET_MS = 59 * MINUTE;
/** This long after the last word from the page, the server takes it that nobody is there. */
export const OPEN_MS = 65 * MINUTE;

export const PIN_LENGTH = 4;
/** Wrong tries before there is a wait. */
export const TRIES = 5;

/** How long that many wrong tries cost: a quarter of an hour, then twice as long each time, up to a day. */
export const waitAfter = (misses: number) => (misses < TRIES ? 0 : Math.min(24 * 60, 15 * 2 ** (misses - TRIES)) * MINUTE);

/** What is wrong with a new PIN, or null when it will do. */
export const pinTrouble = (pin: string): string | null => (/^\d+$/.test(pin) && pin.length === PIN_LENGTH ? null : `It has to be ${PIN_LENGTH} numbers.`);

/** Keeps time on one open page: when to lock it, and when to tell the server he is still there. */
export function idleWatch(lock: () => void, stay: () => void, now: () => number = Date.now) {
  let used = now();
  let told = -Infinity;
  const look = () => {
    if (now() - used < IDLE_MS) return;
    used = now();
    lock();
  };
  return {
    look,
    /** Something was pressed, typed or moved. After a long time away that is waking the page up, so it locks. */
    use() {
      if (now() - used >= IDLE_MS) return look();
      used = now();
      if (used - told < STAY_EVERY_MS) return;
      told = used;
      stay();
    },
  };
}
