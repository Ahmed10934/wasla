/*
 * Builds one self-contained HTML file (wasla-preview.html) from the same
 * sources, for quick viewing on a phone or a plain file share.
 * The real app is index.html plus the js/css folders; this is only a preview.
 *
 *   npm i -D esbuild
 *   node tools/build-preview.mjs
 */
import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = await build({
  entryPoints: [path.join(root, "js/main.js")],
  bundle: true,
  format: "iife",
  minify: false,
  write: false,
  target: ["es2020"]
});
const js = out.outputFiles[0].text;
const css = [
  await readFile(path.join(root, "css/tokens.css"), "utf8"),
  await readFile(path.join(root, "css/app.css"), "utf8")
].join("\n");

let html = await readFile(path.join(root, "index.html"), "utf8");
html = html
  .replace(/<link rel="stylesheet" href="\.\/css\/tokens\.css" \/>\n?/, "")
  .replace(/<link rel="stylesheet" href="\.\/css\/app\.css" \/>\n?/, `<style>\n${css}\n</style>\n`)
  .replace(/<link rel="manifest"[^>]*>\n?/, "")
  .replace(/<script type="module" src="\.\/js\/main\.js"><\/script>/, `<script>\n${js}\n</script>`);

await writeFile(path.join(root, "..", "wasla-preview.html"), html, "utf8");
console.log("wrote wasla-preview.html", html.length, "bytes");
