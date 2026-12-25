// @vitest-environment node
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { ChatLog } from "../app/dashboard/components/AIAssistant";
import { APP } from "../app/dashboard/os/apps";
import { KINDS } from "../convex/lib/agent/things";
import { lastWords, nextToSend, squeeze, turnsOf, wasCutOff, type Row, type Sent } from "../app/dashboard/components/sayless/logic";

const NOW = Date.parse("2030-05-20T15:00:00Z");
const row = (more: Partial<Row> = {}): Row => ({ _id: "r1" as Row["_id"], _creationTime: NOW - 5_000, key: "a", said: "pottery at 6", photos: 0, doing: undefined, at: undefined, reply: undefined, did: [], ...more });
const did = (app: string, text: string, undone?: boolean) => ({ app, text, undone });
const sent = (more: Partial<Sent> = {}): Sent => ({ key: "a", said: "pottery at 6", photos: [], state: "waiting", ...more });
const draw = (rows: Row[], mine: Sent[] = [], offline = false) => renderToStaticMarkup(h(ChatLog, { turns: turnsOf(rows, mine, NOW), offline, open: () => {}, retry: () => {} }));

describe("the chat", () => {
  test("a message shows the moment it is sent, and only once when it has arrived", () => {
    expect(turnsOf([], [sent()], NOW)).toMatchObject([{ said: "pottery at 6", busy: true }]);
    expect(turnsOf([row()], [sent()], NOW)).toMatchObject([{ said: "pottery at 6", busy: true }]);
    expect(turnsOf([row({ reply: "It's on." })], [sent({ state: "sent" }), sent({ key: "b", said: "and ballet" })], NOW).map((t) => [t.said, t.busy])).toEqual([["pottery at 6", false], ["and ballet", true]]);
    // A chat that was put away doesn't come back from what this page still remembers.
    expect(turnsOf([], [sent({ state: "sent" })], NOW)).toEqual([]);
  });

  test("while it works it says what it is at, and what it has saved so far", () => {
    const page = draw([row({ doing: "Adding to your calendar", did: [did("calendar", "Added 🏺 Pottery, Mon May 20")] })]);
    expect(page).toContain("Adding to your calendar");
    expect(page).toContain("Added 🏺 Pottery, Mon May 20");
  });

  test("one that waits for the one before it says that it is next", () => {
    const page = draw([row(), row({ _id: "r2" as Row["_id"], key: "b", said: "make it 7" })], [sent({ key: "c", said: "and ballet" })]);
    expect(page.match(/Thinking/g)).toHaveLength(1);
    expect(page.indexOf("Thinking")).toBeLessThan(page.indexOf("make it 7"));
    expect(page.match(/Up next/g)).toHaveLength(2);
  });

  test("without a connection it doesn't pretend to be thinking", () => {
    expect(draw([], [sent()])).toContain("Thinking");
    expect(draw([], [sent()], true)).toMatch(/Waiting for a connection/);
    expect(draw([], [sent()], true)).not.toContain("Thinking");
    expect(draw([row({ reply: "It's on." })], [], true)).not.toContain("Waiting");
  });

  test("what it saved is under the answer, each with its app, and what was undone is crossed out", () => {
    const page = draw([row({ reply: "Pottery is on today.\nHave fun!", did: [did("calendar", "Added 🏺 Pottery, Mon May 20", true), did("fitness", "Added Running, Mon May 20")] })]);
    expect(page).toMatch(/<p>Pottery is on today\.<\/p><p>Have fun!<\/p>/);
    expect(page).toMatch(/<s>Added 🏺 Pottery, Mon May 20<\/s>/);
    expect(page).not.toMatch(/<s>Added Running/);
    expect(page.match(/<button[^>]*aria-label="[^"]*Open (Calendar|Fitness)"/g)).toHaveLength(2);
  });

  test("everything it can save belongs to an app that can be opened", () => {
    for (const { app } of Object.values(KINDS)) expect(Object.keys(APP)).toContain(app);
  });

  test("one that has gone quiet for minutes never finished, however long the others take", () => {
    const [turn] = turnsOf([row({ _creationTime: NOW - 4 * 60_000 })], [], NOW);
    expect(turn.busy).toBe(false);
    expect(turn.reply).toMatch(/never finished/);
    expect(turnsOf([row({ _creationTime: NOW - 6 * 60_000, at: NOW - 60_000 })], [], NOW)).toMatchObject([{ busy: true, reply: undefined }]);
  });

  test("one that didn't send says why and can be tried again, unless it got there after all", () => {
    const lost = sent({ state: "failed", why: "That didn't send." });
    expect(draw([], [lost])).toMatch(/That didn(&#x27;|')t send\..*Try again/);
    expect(draw([row({ reply: "It's on." })], [lost])).not.toContain("Try again");
  });

  test("photos show from this phone, and are counted anywhere else", () => {
    const photos = ["data:image/jpeg;base64,AAAA"];
    expect(draw([row({ photos: 1 })], [sent({ photos })])).toContain('src="data:image/jpeg;base64,AAAA"');
    const later = draw([row({ photos: 2, said: "" })]);
    expect(later).not.toContain("<img");
    expect(later).toContain("2 photos");
  });

  test("a web address in an answer opens, and nothing else does", () => {
    const page = draw([row({ reply: "It's https://meet.example.com/sam?a=1. Not javascript:alert(1) or <b>this</b>." })]);
    expect(page).toContain('href="https://meet.example.com/sam?a=1"');
    expect(page.match(/<a /g)).toHaveLength(1);
    expect(page).not.toContain("<b>");
  });
});

describe("sending", () => {
  const [a, b, c] = ["a", "b", "c"].map((key) => sent({ key, said: key }));

  test("the next one goes as soon as the one before it has arrived, and not before", () => {
    expect(nextToSend([], [a, b])).toBe(a);
    expect(nextToSend([row({ key: "a", reply: undefined })], [a, b, c])).toBe(b);
    expect(nextToSend([row({ key: "a" }), row({ key: "b" })], [a, b])).toBeUndefined();
    expect(nextToSend([], [])).toBeUndefined();
  });

  test("one that couldn't be sent doesn't hold up the rest, and goes first when he tries it again", () => {
    expect(nextToSend([], [{ ...a, state: "failed", why: "Too long" }, b])).toBe(b);
    expect(nextToSend([], [a, b])).toBe(a);
    expect(nextToSend([], [{ ...a, state: "sent" }, b])).toBe(b);
  });

  test("only a connection that went away on the way means that nobody knows if it arrived", () => {
    expect(wasCutOff(new Error("[CONVEX A(aiAssistant:chat)] Connection lost while action was in flight\n  Called by client"))).toBe(true);
    expect(wasCutOff(new Error("[CONVEX A(aiAssistant:chat)] Server Error"))).toBe(false);
    expect(wasCutOff("gone")).toBe(false);
  });

  test("a very detailed photo gets coarser until four of them fit in one message", () => {
    const photo = (size: (quality: number) => number) => squeeze((quality) => "x".repeat(size(quality))).length;
    expect(photo(() => 500_000)).toBe(500_000);
    expect(photo((quality) => Math.round(quality * 2_500_000))).toBeLessThanOrEqual(1_250_000);
    expect(4 * photo((quality) => Math.round(quality * 2_500_000))).toBeLessThan(5 * 1024 * 1024);
  });
});

test("the home screen covers amounts until he shows them", () => {
  const rows = [row({ reply: "You owe $320.50 on the card." })];
  expect(lastWords(turnsOf(rows, [], NOW), false)).toBe("You owe •••• on the card.");
  expect(lastWords(turnsOf(rows, [], NOW), true)).toBe("You owe $320.50 on the card.");
  expect(lastWords(turnsOf([row({ said: "put 75 bucks and $90 in" })], [], NOW), false)).toBe("put 75 bucks and •••• in");
  expect(lastWords([], false)).toBeUndefined();
});
