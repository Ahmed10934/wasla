import { cp, mkdir, rm } from 'node:fs/promises';
const dist = new URL('../dist/', import.meta.url);
await rm(dist, { recursive: true, force: true });
await mkdir(dist);
for (const path of ['index.html','privacy.html','terms.html','robots.txt','sitemap.xml','manifest.webmanifest','sw.js','css','js','assets']) {
  await cp(new URL(`../${path}`, import.meta.url),new URL(path,dist),{recursive:true});
}
