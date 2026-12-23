# Библиотеки для импорта

Грузятся лениво - только когда выбран файл нужного типа (`js/files.js`, `js/import.js`), service worker кэширует их при первом использовании.

| Файл | Библиотека | Лицензия | Зачем |
|---|---|---|---|
| `xlsx.full.min.js` | SheetJS 0.20.3 (полная сборка, `dist/` пакета `@e965/xlsx@0.20.3` - зеркало npm официального выпуска) | Apache-2.0, `LICENSE-sheetjs.txt` | старый Excel `.xls` |
| `fflate.min.js` | fflate 0.8.2 (`umd/index.js`) | MIT, `LICENSE-fflate.txt` | распаковка `.apkg` (zip) |
| `fzstd.min.js` | fzstd 0.1.1 (`umd/index.js`) | MIT, `LICENSE-fzstd.txt` | `collection.anki21b` (zstd) |
| `sql-wasm.js`, `sql-wasm.wasm` | sql.js 1.11.0 (`dist/`) | MIT, `LICENSE-sql.js.txt` | чтение коллекции Anki (SQLite) |

`xlsx.mini.min.js` в корне сайта - та же версия SheetJS 0.20.3 (сокращённая сборка: `.xlsx`, `.csv`, экспорт). Версию 0.18.5 заменили: в ней
известные уязвимости CVE-2023-30533 (подмена прототипа специально подготовленным файлом, исправлено в 0.19.3) и CVE-2024-22363 (зависание
на регулярном выражении, исправлено в 0.20.2). В npm официальный пакет `xlsx` остановился на 0.18.5, новые выпуски - на cdn.sheetjs.com
и в зеркале `@e965/xlsx`.
