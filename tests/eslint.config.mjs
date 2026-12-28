// Проверка кода: npx eslint -c tests/eslint.config.mjs js sw.js (см. .github/workflows/tests.yml). На сайте ESLint не используется.
import js from "@eslint/js";

const names = list => Object.fromEntries(list.split(" ").map(n => [n, "readonly"]));
const common = "console fetch URL Blob TextEncoder setTimeout clearTimeout setInterval clearInterval location navigator performance structuredClone";
const page = common + " window document history localStorage sessionStorage requestAnimationFrame cancelAnimationFrame matchMedia confirm alert prompt addEventListener removeEventListener"
  + " innerWidth innerHeight scrollX scrollY Event Image FileReader MutationObserver CSS speechSynthesis SpeechSynthesisUtterance indexedDB screen devicePixelRatio getComputedStyle NodeFilter";

export default [
  js.configs.recommended,
  { files: ["js/**/*.js"], languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: names(page) }, rules: { "require-atomic-updates": "error" } },
  { files: ["sw.js"], languageOptions: { ecmaVersion: "latest", sourceType: "script", globals: names(common + " self caches clients crypto Request Response") }, rules: { "require-atomic-updates": "error" } },
];
