/** It says what it is doing at least every three minutes (aiAssistant.ts), so one that is quiet for longer has stopped. */
const LOST_AFTER = 3.5 * 60_000;
export const LOST = "That one never finished. Anything it saved is listed here. Send it again if you still need it.";

interface Asked { reply?: string; /** When it last showed that it was being worked on. */ at?: number; _creationTime: number }
/** A message whose answer never came, like when the server stopped halfway. */
export const isLost = (row: Asked, now: number) => row.reply === undefined && now - (row.at ?? row._creationTime) >= LOST_AFTER;
/** One that is still being answered, or waiting for its turn. */
export const isBusy = (row: Asked, now: number) => row.reply === undefined && !isLost(row, now);
