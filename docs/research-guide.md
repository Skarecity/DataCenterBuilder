# Research guide: how facts get into the catalog

Sellers will put these facts on a screen in front of clients who run this equipment for a living. One confident
wrong number costs more trust than ten honest gaps. Write for that room.

## The contract

- One file per scope: `catalog/<scope-id>.json`, valid against `CatalogFile` in `src/catalog/schema.ts`.
- Ids are fixed in `src/catalog/registry.ts`. Fill in every id your scope lists. You may add products or concepts you find
  you need (kebab-case ids, vendor first). If a listed product turns out not to exist, leave it out and say so in `openQuestions`.
- Run `npx tsx tools/check-catalog.ts <file>` until it reports no errors. Warnings about ids other scopes own are fine.
- Build the file with a small script or in several writes if it is long. Do not leave scratch files in the repository.

## Sourcing

- `verified`: you read it in a primary source (vendor datasheet, documentation, Redbook, announcement, standard).
- `reported`: a secondary source, or a primary source you saw only through a search summary.
- `estimated`: reasoned or recalled, not confirmed. `note` must say how you got there.
- Never upgrade a label. Never invent a URL. Every source URL must be one you opened or one a search returned.
- Vendor performance claims keep their conditions: "up to", the block size, the configuration. If a claim is the vendor's
  own benchmark, the note says so.
- When two sources disagree, prefer the newer primary source and record the disagreement in `note` or `openQuestions`.
- Dates are ISO. Today is 2026-12-22, so check `status` against today: a product whose support ended last year is `end-of-support`.
- Prices never go in. Nor does anything about a real client.

## Writing

Use American spelling, the way IBM writes: license, color, fiber (but Fibre Channel), recognize.

The reader is smart and may be new to the subject. Say what the thing does before naming its parts.

- `oneLiner`: one sentence a CFO understands, with no slogans.
- `explain`: 80 to 200 words on how it works, in the order things happen. Expand each acronym at first use.
- `limits`: at least three for any major product, as plain as the strengths. Good: "Data replicated in near-real time is
  seconds to minutes behind, so a sudden site loss loses those seconds." Bad: "May require careful planning."
- `strengths`: specific and checkable. No "best-in-class", "seamless", "robust", "cutting-edge".
- `components`: what you would see with the lid off. `why` answers "why should the client care about this part?"
- `addOns`: what the add changes, what it needs first, and what it costs in effort or complexity.
- `ask`: questions a good consultant would ask, each of which changes the recommendation depending on the answer.
- `concepts.analogy`: an everyday picture that stays true when someone pushes on it.
- `concepts.steps`: the real mechanism, in the real order, with the component that does the work in `where`. Add `latencyUs`
  only when you can support the range.
- `misconceptions`: what clients and sellers actually get wrong.

## Aliases

The importer matches pasted text against `name`, `aliases` and `machineTypes`. List what people really type: `S1022`,
`9105-22A`, `Power S1022`, `FS7300`, `4657-924`. Avoid aliases that would match ordinary words.

## Shape of one product (shortened)

```json
{
  "id": "vendor-model",
  "vendor": "Vendor", "family": "Family", "name": "Full product name", "category": "server",
  "aliases": ["M100"], "machineTypes": ["1234-567"], "status": "current",
  "lifecycle": { "ga": "2024-05-10", "src": ["s-announce"], "confidence": "verified" },
  "oneLiner": "...", "explain": "...",
  "physical": { "rackUnits": 2, "widthMm": 482, "heightMm": 87, "depthMm": 813, "weightKg": 38.6, "maxW": 2000,
                "powerSupplies": "2 x 2000 W, 1+1", "src": ["s-data"], "confidence": "verified" },
  "specs": [{ "group": "Processor", "label": "Cores", "value": "12 to 40", "src": ["s-data"], "confidence": "verified" }],
  "components": [{ "id": "cpu", "name": "Processor module", "kind": "processor", "qty": "2", "what": "...", "why": "..." }],
  "ports": [{ "name": "Host Fibre Channel", "kind": "fc", "speedsGb": [16, 32], "connector": "LC", "count": 4, "optional": true,
              "src": ["s-data"], "confidence": "verified" }],
  "strengths": [{ "text": "...", "src": ["s-data"], "confidence": "verified" }],
  "limits": [{ "text": "...", "src": ["s-data"], "confidence": "verified" }],
  "addOns": [{ "id": "x", "name": "...", "type": "feature", "adds": "...", "unlocks": ["encryption-at-rest"],
               "requires": ["..."], "tradeoffs": "...", "src": ["s-data"], "confidence": "reported" }],
  "ask": ["..."]
}
```

Software products use `versions` for release levels: `highlights` is what a level unlocks, `losses` is what it lacks or drops.
`compat` records what runs on what, using product ids.
