// Makes the key convex/mcp.ts signs with, and puts both halves in Convex's settings. Nothing is
// shown or written to a file. Run it once: node scripts/mcp-key.mjs
// Again only to replace the key. AIs that are connected stay connected.
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "mcp", alg: "RS256", use: "sig" }] };
const settings = {
  MCP_SIGNING_KEY: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
  MCP_JWKS: `data:application/json;base64,${Buffer.from(JSON.stringify(jwks)).toString("base64")}`,
};
for (const [name, value] of Object.entries(settings)) {
  // Given on stdin, so it never shows up in the list of running programs.
  const { status } = spawnSync("npx", ["convex", "env", "set", name], { input: value, stdio: ["pipe", "ignore", "inherit"] });
  if (status !== 0) process.exit(status ?? 1);
  console.log(`${name} is set`);
}
