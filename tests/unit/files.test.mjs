// files.json: версия и сумма каждого файла сайта - такие же, как у самих файлов. Устарел - сайт у пользователей не обновится
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
const ROOT = new URL("../../", import.meta.url), read = f => readFileSync(new URL(f, ROOT)), FIX = "запустите python tools/build_files.py";
const list = JSON.parse(read("files.json")), sw = String(read("sw.js"));

test("files.json соответствует файлам сайта", () => {
  assert.equal(list.version, /APP_VERSION = "([^"]+)"/.exec(read("js/util.js"))[1], "версия: " + FIX);
  const arr = n => [...new RegExp(`const ${n} = \\[([^]*?)\\];`).exec(sw)[1].matchAll(/"(\.\/[^"]*)"/g)].map(x => x[1]);
  assert.deepEqual(Object.keys(list.files).sort(), [...arr("APP"), ...arr("MODULES")].sort(), "список файлов: " + FIX);
  for (const [u, sum] of Object.entries(list.files)) assert.equal(createHash("sha256").update(read(u.slice(2) || "index.html")).digest("hex"), sum, `${u}: ${FIX}`);
});
test("в списке все модули js/", () => {
  const all = (d = "js") => readdirSync(new URL(d + "/", ROOT), { withFileTypes: true }).flatMap(f => f.isDirectory() ? all(d + "/" + f.name) : ["./" + d + "/" + f.name]);
  assert.deepEqual(all().filter(f => !list.files[f]), []);
});
