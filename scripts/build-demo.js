// Builds dist/demo.html: one self-contained file (UI + engine + in-browser mock Swiggy).
import { build } from "esbuild";
import fs from "node:fs";

const out = await build({ entryPoints: ["src/demo/standalone.js"], bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true, write: false });
const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = fs.readFileSync("public/index.html", "utf8").replace('<script type="module" src="main.js"></script>', () => `<script type="module">${js}</script>`); // function form: no $-pattern expansion
fs.mkdirSync("dist", { recursive: true });
fs.writeFileSync("dist/demo.html", html);
console.log(`dist/demo.html (${(html.length / 1024).toFixed(0)} KB)`);
