/** What the Business app works out from what is saved. Nothing here touches the database. */

/** Best first. */
export const GRADES = ["excellent", "good", "fair", "broken"] as const;
export type Grade = (typeof GRADES)[number];
export type Price = { item: string } & Partial<Record<Grade, number>>;

export const isGrade = (g: string): g is Grade => (GRADES as readonly string[]).includes(g);
export const gradeName = (g: Grade) => g[0].toUpperCase() + g.slice(1);
export const sameItem = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const priceOf = (prices: Price[] | undefined, item: string) => prices?.find((p) => sameItem(p.item, item));

export type Level = "high" | "medium" | "low" | "very low";
/** How a price stands next to the best one anybody pays. */
export function levelOf(share: number): Level {
  return share >= 0.9 ? "high" : share >= 0.75 ? "medium" : share >= 0.65 ? "low" : "very low";
}

/**
 * Whether what one buyer pays for an item is high or low next to all the others. It compares the best
 * condition that this buyer and someone else both have a price for. Null when nobody else has one.
 */
export function standing(mine: Price[] | undefined, others: (Price[] | undefined)[], item: string): { level: Level; share: number } | null {
  const own = priceOf(mine, item);
  if (!own) return null;
  for (const g of GRADES) {
    const theirs = others.map((o) => priceOf(o, item)?.[g]).filter((n) => n !== undefined);
    if (own[g] === undefined || !theirs.length) continue;
    const best = Math.max(own[g], ...theirs);
    return best > 0 ? { level: levelOf(own[g] / best), share: own[g] / best } : null;
  }
  return null;
}

/**
 * The most to pay for a phone: what the buyer gives one condition lower than it looks, so a buyer who
 * marks it down still pays that much. Null when the list has nothing lower.
 */
export function payUpTo(price: Price | undefined, grade: Grade): number | null {
  if (price?.[grade] === undefined) return null;
  for (const g of GRADES.slice(GRADES.indexOf(grade) + 1)) if (price[g] !== undefined) return price[g];
  return null;
}

export interface Phone { model: string; grade: string; paid?: number; soldFor?: number; soldOn?: string }

/** The buyer who pays most for a phone in its condition. */
export function bestBuyer<T extends { prices?: Price[] }>(buyers: T[], phone: Pick<Phone, "model" | "grade">): { buyer: T; price: number } | null {
  let best: { buyer: T; price: number } | null = null;
  for (const buyer of buyers) {
    const price = isGrade(phone.grade) ? priceOf(buyer.prices, phone.model)?.[phone.grade] : undefined;
    if (price !== undefined && (!best || price > best.price)) best = { buyer, price };
  }
  return best;
}

/** What the phones come to. One with no price written down is counted apart, so a total never pretends. */
export function phoneSums(phones: Phone[]) {
  const sold = phones.filter((p) => p.soldOn), onHand = phones.filter((p) => !p.soldOn);
  const whole = sold.filter((p) => p.paid !== undefined && p.soldFor !== undefined);
  return {
    onHand: onHand.length,
    sold: sold.length,
    tiedUp: onHand.reduce((n, p) => n + (p.paid ?? 0), 0),
    made: whole.reduce((n, p) => n + p.soldFor! - p.paid!, 0),
    unknown: onHand.filter((p) => p.paid === undefined).length + sold.length - whole.length,
  };
}

/** Two letters for a pin: "Blue Door" is BD, "PhonePlace" is PP, "Kodak" is KO. */
export function codeOf(name: string): string {
  const words = name.replace(/^the /i, "").replace(/([a-z])([A-Z])/g, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

export type Spot = { lng: number; lat: number };
const rad = Math.PI / 180;
/** Miles in a straight line. */
export function milesApart(a: Spot, b: Spot): number {
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Places are towns, so nothing closer than ten miles is claimed. */
export function sayFar(miles: number): string {
  return miles < 10 ? "Near you" : `${(Math.round(miles / 10) * 10).toLocaleString("en-US")} mi`;
}
