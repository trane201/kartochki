# Библиотеки для импорта

Грузятся лениво - только когда выбран файл нужного типа (`js/files.js`, `js/import.js`), service worker кэширует их при первом использовании.

| Файл | Библиотека | Лицензия | Зачем |
|---|---|---|---|
| `xlsx.full.min.js` | SheetJS 0.18.5 (полная сборка) | Apache-2.0, `LICENSE-sheetjs.txt` | старый Excel `.xls` |
| `fflate.min.js` | fflate 0.8.2 (`umd/index.js`) | MIT, `LICENSE-fflate.txt` | распаковка `.apkg` (zip) |
| `fzstd.min.js` | fzstd 0.1.1 (`umd/index.js`) | MIT, `LICENSE-fzstd.txt` | `collection.anki21b` (zstd) |
| `sql-wasm.js`, `sql-wasm.wasm` | sql.js 1.11.0 (`dist/`) | MIT, `LICENSE-sql.js.txt` | чтение коллекции Anki (SQLite) |
