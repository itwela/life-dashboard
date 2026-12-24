/** Where a key takes you in a grid of `count` tiles, `columns` to a row. */
export function step(at: number, key: string, columns: number, count: number): number {
  const last = Math.max(0, count - 1);
  const row = (i: number) => Math.floor(i / columns);
  switch (key) {
    case "ArrowRight": return Math.min(last, at + 1);
    case "ArrowLeft": return Math.max(0, at - 1);
    case "ArrowDown": return row(at) === row(last) ? at : Math.min(last, at + columns);
    case "ArrowUp": return row(at) === 0 ? at : at - columns;
    case "Home": return 0;
    case "End": return last;
    default: return at;
  }
}

/** The tab `by` places along, going round at the ends. */
export function turn(tabs: string[], current: string, by: number): string {
  return tabs[(tabs.indexOf(current) + by + tabs.length) % tabs.length];
}
