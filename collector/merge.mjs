// Puts the Tamimi list collected on the Mac into the published price list.
// node merge.mjs <catalog.json> <tamimi.json>   (writes the merged list back to catalog.json + .gz)
import { readFile, writeFile } from 'fs/promises';
import { gzipSync } from 'zlib';
const [, , catalogPath, tamimiPath] = process.argv;
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
let mac = [];
try { mac = JSON.parse(await readFile(tamimiPath, 'utf8')).stores?.tamimi || []; } catch {}
const here = catalog.stores.tamimi || [];
if (mac.length > here.length) {
  catalog.stores.tamimi = mac;
  console.log(`tamimi from the Mac: ${mac.length} products (was ${here.length})`);
} else console.log(`kept tamimi: ${here.length} (Mac list: ${mac.length})`);
const json = JSON.stringify(catalog);
await writeFile(catalogPath, json);
await writeFile(catalogPath + '.gz', gzipSync(json));
