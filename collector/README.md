# جامع الأسعار — Price collector

Collects every grocery product, price, offer and picture from **Panda, Tamimi and Danube**
(Danube for both the Dammam and Khobar branches) into one file, `out/catalog.json`,
which the «وين أرخص» app downloads. With it, search and comparison are instant.

Lulu is not collected here: its website blocks automated browsers, and that block is
respected. The app keeps reading Lulu on the phone as before.

## Run

```bash
npm install
npx playwright install chromium
npm run collect            # everything (about 40–60 minutes)
LIMIT=2 npm run collect    # quick test: 2 departments per store
ONLY=panda npm run collect # one store
```

Output: `out/catalog.json` (and `out/catalog.json.gz`), plus progress in the console.

## Safety

- If a store fails or returns far fewer products than last time, its previous list is kept.
- Only product, department and search pages are read (allowed by the stores' robots.txt);
  no accounts, carts or APIs.
- Pictures, fonts and videos are not downloaded during collection, to keep the load on the
  stores' sites light.

## Hosting

The app reads the list from the address set in `CatalogSource.defaultURL`
(`WainArkhas/Catalog.swift`), or one set on the device under the `catalogURL` setting.
Run the collector every few hours on any machine with Node, and publish `out/catalog.json`
at that address.
