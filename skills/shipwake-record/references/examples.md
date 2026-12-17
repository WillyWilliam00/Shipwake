# Extraction examples

All examples are invented. To record one, write it to a file in your own temporary folder and pass the file
to `shipwake add` (no heredoc or pipe: agent permissions often block them), then delete the file, since it
holds the owner's work data. At the end remove the folder by its exact path, never with a pattern: other
agents may be recording at the same time in folders of their own.

```sh
mktemp -d "${TMPDIR:-/tmp}/shipwake-XXXXXX"     # once per run; prints e.g. /tmp/shipwake-k3Jd9Q
# file written with the agent's file tool: /tmp/shipwake-k3Jd9Q/NW-482.json
shipwake add /tmp/shipwake-k3Jd9Q/NW-482.json --json
rm /tmp/shipwake-k3Jd9Q/NW-482.json
rm -r /tmp/shipwake-k3Jd9Q                       # when the queue is done
```

## 1. Task vs learning

Source: PR #512 "NW-482 fix double promo after login" in `northwind-shop/storefront`. The diff removes
a `PromotionMgr.applyDiscounts()` call from the login hook; the description says customers saw the
discount twice.

Bad (the learning repeats the task, technologies are vague, no keywords):

```json
{
  "task": {"repo": "northwind-shop/storefront", "ticket": "NW-482", "title": "Bug fix",
           "summary": "Fixed a bug in the cart."},
  "sources": [{"repo": "northwind-shop/storefront", "kind": "pr", "ref": "512"}],
  "technologies": [{"name": "Salesforce"}, {"name": "JS"}, {"name": "Git"}],
  "learnings": [{"title": "Fixed the promotions bug", "body": "I fixed the promotions bug in the cart after login."}]
}
```

Good:

```json
{
  "task": {
    "repo": "northwind-shop/storefront", "ticket": "NW-482",
    "title": "Fix duplicated promotions in the cart after login",
    "summary": "Merging the guest basket into the customer basket applied product promotions twice. The merge now recalculates the basket once, after all line items are moved.",
    "problem": "After logging in during checkout, customers saw the same discount twice. Logs showed PromotionMgr.applyDiscounts called from both the login merge hook and the calculate hook.",
    "solution": "Removed the explicit applyDiscounts call from the app.post.auth merge hook; dw.order.calculate now runs once at the end of the merge inside Transaction.wrap.",
    "keywords": ["double discount", "basket merge", "guest to registered", "sconto doppio"]
  },
  "sources": [{"repo": "northwind-shop/storefront", "kind": "pr", "ref": "512", "merged_at": "2026-12-14T15:30:00Z",
               "url": "https://github.com/northwind-shop/storefront/pull/512", "branch": "develop", "additions": 46, "deletions": 12}],
  "technologies": [
    {"name": "SFRA", "kind": "framework", "parent": "Salesforce Commerce Cloud"},
    {"name": "Salesforce Commerce Cloud", "kind": "platform"},
    {"name": "JavaScript", "kind": "language"}
  ],
  "learnings": [{
    "title": "Basket merge must recalculate exactly once",
    "body": "In SFRA the app.post.auth hooks can run before the basket calculate hook. Calling PromotionMgr.applyDiscounts yourself and then letting dw.order.calculate run applies promotions twice. Move line items first, then run the calculate hook a single time inside Transaction.wrap.",
    "technologies": ["SFRA"],
    "keywords": ["PromotionMgr.applyDiscounts", "promotion applied twice", "Transaction.wrap"]
  }]
}
```

Why: the task says what was done for the ticket; the learning is the reusable rule that would help on
another SFRA project. "Salesforce" is ambiguous (Sales Cloud? Commerce Cloud?), "JS" is fine but the
canonical name is clearer, Git is noise.

## 2. No learning is a valid answer

PR "NW-460 add JSON-LD to PDP": routine work following documentation. Record the task with
keywords (`JSON-LD`, `schema.org`, `rich results`, `structured data`) and no learnings. Do not invent
a learning to fill the field.

## 3. Canonical technology names

| Seen in the PR | Write |
|---|---|
| SFCC, Demandware, B2C Commerce | Salesforce Commerce Cloud (or the name already in `shipwake tech list`) |
| node 20, nodejs | Node.js |
| postgres, psql | PostgreSQL |
| k8s | Kubernetes |
| "the payments SDK" | the real product name, e.g. Adyen |
| eslint-plugin-foo (one config line) | nothing: too small to matter |

When unsure whether two names are the same technology, write the one you see; the owner merges
duplicates in the Technologies page (`shipwake tech merge`).

## 4. Involved is not used: technologies vs keywords

PR #548 "NW-512 checkout no longer crashes when the tax service rejects the address" in
`northwind-shop/storefront`. The PR body says the external tax provider, Levyline, returns
`ADDRESS_UNRESOLVABLE` for some saved addresses. The diff wraps the tax call in the checkout loader in a
try/catch and shows an inline "check your address" message. Nothing in Levyline was integrated,
configured or changed.

Bad (Levyline tagged as a technology of the task and the learning, as if the owner had worked on it):

```json
{
  "technologies": [{"name": "Levyline", "kind": "service"}, {"name": "SFRA", "kind": "framework", "parent": "Salesforce Commerce Cloud"}],
  "learnings": [{"title": "Tax lookups can fail on saved addresses", "body": "…", "technologies": ["Levyline"]}]
}
```

Good (what the owner wrote code in is a technology; the system that returned the error is a keyword):

```json
{
  "task": {"repo": "northwind-shop/storefront", "ticket": "NW-512", "title": "Keep checkout working when the tax lookup rejects an address",
           "summary": "The checkout loader called the tax service without handling errors, so an unresolvable saved address crashed the page. The call is now wrapped in a try/catch and the shopper is asked to check the address.",
           "problem": "Checkout returned a 500 when the tax provider answered ADDRESS_UNRESOLVABLE for a saved address.",
           "keywords": ["Levyline", "ADDRESS_UNRESOLVABLE", "tax calculation error", "errore calcolo tasse"]},
  "technologies": [{"name": "SFRA", "kind": "framework", "parent": "Salesforce Commerce Cloud"}],
  "learnings": [{"title": "Treat external tax lookups as fallible in checkout",
                 "body": "A tax provider can reject an address the shop already accepted. Catch the error where checkout calls it and ask for a corrected address instead of failing the page.",
                 "technologies": ["SFRA"], "keywords": ["Levyline", "ADDRESS_UNRESOLVABLE"]}]
}
```

Why: a year later "which tasks did I do with Levyline?" should not list a try/catch, while a search
for `Levyline` or the error code still finds this task through its keywords.

## 5. Keywords that make search work

Good keywords are what a future search would contain and the text does not:

- the error message or code: `ERR_OSSL_EVP_UNSUPPORTED`, `error:0308010C`
- API, class, function, config names: `fetchpriority`, `partialUpdateObjects`, `iscache`
- synonyms and the other language: `lazy loading` / `caricamento differito`, `zero results` / `nessun risultato`

Bad keywords repeat the title ("fix", "cart", "bug") or are generic ("backend", "code").

## 6. Several sources, one task

Two PRs (#54 and #57) and one direct commit mention `NW-441`: one entry with three `sources`. A follow-up
PR months later with the same ticket: add it with the same `ticket`; Shipwake updates the existing task
and extends its date range.

## 7. One PR, several tickets

PR #530 "NW-490 NW-493 cart badge and mini cart count after login" in `northwind-shop/storefront` fixes two
tickets in one diff. Write **two entries**, one per ticket, each with the same source; each says what was
done for its own ticket:

```json
[
  {
    "task": {"repo": "northwind-shop/storefront", "ticket": "NW-490", "title": "Keep the promotion badge after login",
             "summary": "Merged line items lost their promotion callouts, so the badge disappeared after login. The merge now copies them."},
    "sources": [{"repo": "northwind-shop/storefront", "kind": "pr", "ref": "530", "merged_at": "2026-12-15T09:00:00Z"}]
  },
  {
    "task": {"repo": "northwind-shop/storefront", "ticket": "NW-493", "title": "Refresh the mini cart count after login",
             "summary": "The header mini cart showed the guest quantity until the next page load. It now refreshes once the basket merge finishes."},
    "sources": [{"repo": "northwind-shop/storefront", "kind": "pr", "ref": "530", "merged_at": "2026-12-15T09:00:00Z"}]
  }
]
```

Bad: one entry with `"ticket": "NW-490 NW-493"`. Neither ticket can be found by its own key, and one summary
mixes two pieces of work. (`shipwake task split` exists to repair such entries made before Shipwake 0.2.0.)
A learning that applies to both goes in one of them only.

## 8. Direct commits without ticket

A commit "zsh: lazy-load mise and completions" on `main` of a dotfiles repo: one entry with
`ticket` omitted and the commit as its only source. Group consecutive direct commits that are clearly
one piece of work into one entry; skip trivial ones (`shipwake queue --skip`).
