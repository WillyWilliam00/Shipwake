import { connect } from "../src/db.ts";
import type { Entry } from "../src/types.ts";

export const memoryDb = () => connect(":memory:");

export function entry(overrides: Partial<Entry["task"]> = {}, extra: Partial<Entry> = {}): Entry {
  return {
    task: { repo: "acme/shop", ticket: "SHOP-1", title: "Fix the cart total", summary: "The cart total ignored shipping discounts; now it applies them.", ...overrides },
    sources: [{ repo: "acme/shop", kind: "pr", ref: "10", merged_at: "2026-11-02T10:00:00Z", url: "https://github.com/acme/shop/pull/10" }],
    technologies: [{ name: "Demandware", kind: "platform" }, { name: "Node", kind: "platform" }],
    learnings: [{ title: "Shipping discounts apply after tax", body: "The order calculate hook applies shipping promotions after taxes, so totals must be read after calculate.", technologies: ["SFCC"], keywords: ["calculate hook"] }],
    ...extra,
  };
}
