// The web UI's copy helper (web/clipboard.js), run with a fake document: Clipboard API, execCommand fallback, failure.
import assert from "node:assert/strict";
import { test } from "node:test";

const { copyText } = await import("../web/clipboard.js" as string);

/** A document whose execCommand("copy") answers `works`; records what happened to the hidden textarea. */
function fakeDocument(works: boolean | "throws") {
  const log: string[] = [];
  const field: any = {
    value: "", style: {}, setAttribute: () => {}, select: () => log.push(`select ${field.value}`), remove: () => log.push("remove"),
  };
  const doc = {
    body: { append: () => log.push("append") },
    activeElement: { focus: () => log.push("refocus") },
    createElement: (tag: string) => (assert.equal(tag, "textarea"), field),
    execCommand: (cmd: string) => {
      log.push(`exec ${cmd}`);
      if (works === "throws") throw new Error("not allowed");
      return works;
    },
  };
  return { doc, log };
}

test("copy uses the Clipboard API when it exists", async () => {
  const written: string[] = [];
  const { doc, log } = fakeDocument(true);
  assert.equal(await copyText("devlog doctor", { navigator: { clipboard: { writeText: async (s: string) => void written.push(s) } }, document: doc }), true);
  assert.deepEqual(written, ["devlog doctor"]);
  assert.deepEqual(log, []);
});

test("without the Clipboard API (plain http) copy falls back to execCommand, synchronously", async () => {
  const { doc, log } = fakeDocument(true);
  const result = copyText("http://devbox:8790/", { navigator: {}, document: doc });
  // execCommand must run inside the click handler, before any await
  assert.deepEqual(log, ["append", "select http://devbox:8790/", "exec copy", "remove", "refocus"]);
  assert.equal(await result, true);
});

test("a rejected Clipboard API write also falls back to execCommand", async () => {
  const { doc, log } = fakeDocument(true);
  const nav = { clipboard: { writeText: async () => { throw new Error("NotAllowedError"); } } };
  assert.equal(await copyText("x", { navigator: nav, document: doc }), true);
  assert.ok(log.includes("exec copy"));
});

test("when both fail, copy reports it (the UI then selects the text and asks for Ctrl+C)", async () => {
  for (const works of [false, "throws"] as const) {
    const { doc, log } = fakeDocument(works);
    assert.equal(await copyText("x", { navigator: {}, document: doc }), false);
    assert.ok(log.includes("remove"), "the hidden textarea is always removed");
  }
  assert.equal(await copyText("x", { navigator: {}, document: {} }), false);
});
