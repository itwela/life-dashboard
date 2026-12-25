import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { isLost, LOST } from "@/convex/assistantLogic";
import { coverAmounts } from "../bank/logic";

export type Row = FunctionReturnType<typeof api.assistant.thread>[number];

/** A message from this page, kept here until it has arrived, and its photos for as long as the page is open. */
export interface Sent { key: string; said: string; photos: string[]; state: "waiting" | "sent" | "failed"; why?: string }

/** A message and what came of it. */
export interface Turn {
  key: string;
  said: string;
  photos: number;
  /** The photos themselves, when they were sent from here. */
  thumbs: string[];
  busy: boolean;
  doing?: string;
  did: Row["did"];
  reply?: string;
  /** Why it didn't send. */
  failed?: string;
}

/** The chat as it is kept, followed by what is still on its way there. */
export function turnsOf(rows: Row[], sent: Sent[], now: number): Turn[] {
  return [
    ...rows.map((row) => {
      const reply = row.reply ?? (isLost(row, now) ? LOST : undefined);
      return { key: row.key ?? row._id, said: row.said, photos: row.photos, thumbs: sent.find((s) => s.key === row.key)?.photos ?? [], busy: reply === undefined, doing: row.doing, did: row.did, reply };
    }),
    ...sent
      .filter((s) => s.state !== "sent" && !rows.some((row) => row.key === s.key))
      .map((s) => ({ key: s.key, said: s.said, photos: s.photos.length, thumbs: s.photos, busy: s.state === "waiting", did: [], failed: s.why })),
  ];
}

/** The one to send next: in order, and only once the one before it has arrived. There, each waits for its turn. */
export const nextToSend = (rows: Row[], sent: Sent[]) => sent.find((s) => s.state === "waiting" && !rows.some((row) => row.key === s.key));

/** The connection went away while it was being sent, so it may have arrived or not. It can go again: the same key is never acted on twice. */
export const wasCutOff = (e: unknown) => e instanceof Error && e.message.includes("Connection lost");

/** The end of the chat, for the home screen. Balances stay covered there like everywhere else. */
export function lastWords(turns: Turn[], shown: boolean): string | undefined {
  const last = turns.at(-1);
  const words = last && (last.reply ?? last.said);
  return words && !shown ? coverAmounts(words) : words;
}

const ADDRESS = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)])/;
/** Text cut up so that each web address stands alone: every second piece is one. */
export const aroundLinks = (text: string) => text.split(ADDRESS);

/** The most the model looks at along one side. */
const LONGEST = 1568;

/** Four go up in one message, and the server takes 5 MB. */
const ROOM = 1_250_000;

/** The sharpest version that still fits. */
export function squeeze(encode: (quality: number) => string): string {
  let photo = "";
  for (const quality of [0.8, 0.6, 0.4, 0.2]) {
    photo = encode(quality);
    if (photo.length <= ROOM) break;
  }
  return photo;
}

/** A photo small enough to send. */
export async function shrink(file: File): Promise<string> {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    const by = Math.min(1, LONGEST / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * by);
    canvas.height = Math.round(image.naturalHeight * by);
    const paper = canvas.getContext("2d")!;
    // See-through parts of a screenshot would come out black.
    paper.fillStyle = "#fff";
    paper.fillRect(0, 0, canvas.width, canvas.height);
    paper.drawImage(image, 0, 0, canvas.width, canvas.height);
    return squeeze((quality) => canvas.toDataURL("image/jpeg", quality));
  } finally {
    URL.revokeObjectURL(image.src);
  }
}
