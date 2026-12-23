---
paths:
  - "js/import.js"
  - "js/files.js"
  - "js/size.js"
  - "js/views/import.js"
  - "lib/**"
  - "xlsx.mini.min.js"
  - "tests/test_import.py"
---

# Импорт наборов, Excel, Anki

### Импорт наборов (`#/import`)

Кнопка «Импорт наборов» на главной рядом с «+ Новый набор»; в редакторе при вставке строк «# …» - подсказка «Похоже, здесь несколько наборов» (`#tomulti`, текст переходит через sessionStorage `IMPORT_TEXT_KEY`). Разбор - `js/import.js`, страница - `js/views/import.js`.
- **Источник** (`src`) - вставленный текст или один файл, даёт «сырые» наборы (`rawSet`, ключ `src.id:номер` - правки в предпросмотре переживают повторный разбор). Строки карточек разбирают те же `parseCards`/`parsePhrases` (`parseSet`; таблицы - ячейки через табуляцию `rowLine`), тип - `detectKind` (`guessKind`), 2 или 3 части - `guessCols`.
- **Текст**: «# Название», «# Папка / Название» (`splitTitle` - папка до последнего « / »), строки до первого заголовка - набор без названия (у файла - по имени файла). **Quizlet**: разделители термина `auto/tab/comma/custom` и карточек `nl/semi/custom` (`detectSeps`, выбор в `details.impopt`), не «авто» - первый разделитель заменяется табуляцией (`splitSeps`).
- **Excel/CSV**: лист - набор («Лист1» → имя файла), первая строка заголовков (`TABLE_HEAD`), колонка «Набор»/Set/Deck (`SET_COL`) делит лист по значению. `readTableFile` редактора по-прежнему читает первый лист; `.xls` - полный SheetJS (`loadXLSXFull`).
- **Anki**: текст со служебными строками `#separator:`, `#html:`, `#deck column:`… (`isAnkiText`, `ankiTextSource`, кавычки - `csvRecords`, HTML - `ankiClean`); `.apkg` - zip → `collection.anki21b` (zstd) / `anki21` / `anki2` (`readApkg`, `ankiDb`: схема 18 - таблицы `notetypes/fields/decks`, старая - JSON в `col`). Колоды → наборы (`A::B::C` → папка «A / B», набор «C»), поля → роли `t/p/d/n/-` один раз на тип заметок в файле (`src.maps`, `guessRoles` по названиям и значениям; выбор показывается, если полей больше двух). Не читается - `ANKI_FAIL`. Медиа не переносятся.
- **Резервная копия** (.json) - в обычное восстановление `restoreBackup` (`backup.js`).
- **План** `buildPlan(items, mySets)`: совпадение названия в той же папке (без учёта регистра) - `dup`: `add` (по умолчанию; точные повторы t+p+d пропускаются, сверх `MAX_CARDS` - остаток новым набором «Название (2)»), `new` («Название (2)»), `skip`; больше `MAX_CARDS` - части «Название (1)», «(2)»… `runPlan` создаёт по одному (`store.saveSet`, `public:false`, без прогресса), ошибка одного не останавливает остальные. Правила базы не менялись (лимит 2000 уже в `validSet`).
