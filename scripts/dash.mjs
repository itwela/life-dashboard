// Run a backend function from the terminal as the owner.
//
//   npm run -s dash -- dashboard:addCalendarEvent '{"date":"2026-12-20","title":"Call"}'
//
// The dashboard's functions refuse callers without the owner's sign-in, and a plain
// `npx convex run` has none. This adds it. It only works for someone already logged in
// to the Convex project on this machine, who has full access anyway.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "convex/lib/ownerId.ts"), "utf8");
const value = (name) => source.match(new RegExp(`${name} = "([^"]+)"`))[1];
// `terminal` gets past the PIN (convex/lib/owner.ts): there is no lock screen here to type it on.
const identity = JSON.stringify({ subject: value("OWNER_CLERK_USER_ID"), issuer: value("CLERK_ISSUER"), terminal: true });

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Usage: npm run -s dash -- <module>:<function> '<json arguments>'");
  process.exit(1);
}
const { status } = spawnSync("npx", ["convex", "run", ...args, "--identity", identity], { cwd: root, stdio: "inherit" });
process.exit(status ?? 1);
