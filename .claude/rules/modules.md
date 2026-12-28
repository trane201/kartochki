---
paths:
  - "js/**/*.js"
  - "index.html"
---

# Модули сайта и правила для них

- `index.html` - Каркас: шапка, `<main id="app">`, подключение `config.js`, встроенный скрипт, `css/app.css` (именно после скрипта - иначе стили задерживают загрузку Firebase), `js/main.js` и `modulepreload` модулей первого экрана. Встроенный скрипт сразу начинает качать модули Firebase с gstatic (`modulepreload`, версия = `FB_VERSION`) и открывает соединения с googleapis (`preconnect`) - только при настоящем ключе.
- `css/app.css` - Все стили (темы через переменные `--…`, тёмная - `prefers-color-scheme`).
- `js/` - Код приложения - ES-модули, см. «Модули».
- `files.json` - версия и суммы файлов сайта для service worker (`tools/build_files.py`), см. `offline.md`.
- `config.js` - `window.FIREBASE_CONFIG` - настройки Firebase. Ключ публичный по замыслу Firebase, не секрет. Не удалять и не переименовывать.
- `fonts/kaiti/` - Шрифт кайшу AR PL KaitiM GB (Arphic Public License, `ARPHICPL.TXT`, `README.md`): 46 частей `kaiti-NN.woff2` + `kaiti.css` с `unicode-range`. Собирается `tools/build_kaiti.py`.
- `docs/font-samples/` - Образец «печатный - кайшу» (`kaiti-sample*.png`) и страница проверки загрузки шрифта `kaiti-test.html` (открыть на iPhone).
- `icon-180.png` - Иконка для экрана «Домой» на iPhone (`apple-touch-icon`).
- `data/phrases.json` - Банк «Предложений» (генерируется `tools/build_phrases.py`, таблица для проверки - `docs/phrases-review.md`). Грузится лениво, в офлайн-кэше (`PRECACHE` в `sw.js`).
- `hanzi.json` - Разбор иероглифов: `{"休": "⿰亻木|亻"}` = состав (IDS) + ключ. Данные Make Me a Hanzi (9574 знака). Грузится лениво.
- `lib/` - Библиотеки импорта со своими лицензиями (`lib/README.md`), грузятся только при выборе файла: `xlsx.full.min.js` (полный SheetJS - старый `.xls`), `fflate.min.js`, `fzstd.min.js`, `sql-wasm.js` + `sql-wasm.wasm` (Anki `.apkg`). В `sw.js` - из кэша после первой загрузки.
- `ts-fsrs.umd.js` - ts-fsrs 6.0.1 (MIT, `LICENSE-ts-fsrs.txt`) - расписание FSRS для бета-режима, глобальный `window.FSRS`. Грузится лениво (`loadFSRS()` в `srs.js`): при запуске тренажёра или в фоне после главной.
- `changelog.json` - История версий для «Что нового» и страницы помощи: `[{version, date, items[]}]`, новые сверху, 2-5 простых пунктов на версию.
- `xlsx.mini.min.js` - SheetJS 0.20.3 (Apache-2.0; версии ниже 0.20.2 - с известными уязвимостями, на npm `xlsx` их не исправляли - брать с cdn.sheetjs.com или из зеркала `@e965/xlsx`) для импорта/экспорта Excel. Грузится лениво.

Внутри модулей разделы отмечены комментариями `/* ---------- ... ---------- */`. Общие модули грузятся сразу
(главная - первый экран), страницы и тренажёры - по требованию через `import()` (`lazy()` и `TRAINERS` в `router.js`).

| Модуль | Что внутри |
|---|---|
| `main.js` | Запуск: service worker, выбор хранилища, `onAuth` (пользователь, статистика, настройки), первый `route()`. |
| `state.js` | `alive()`/`nextPage()` (номер открытой страницы) и общее изменяемое состояние: `store`, `user`, `cleanup`, `afterLogin`, `isAdmin()`. Менять только через `setStore/setUser/setCleanup/setAfterLogin`. |
| `util.js` | `$`, `$$`, `esc`, `app`, `toast`, `LS`, `shuffle`, `sheetOpen`, `plural`, даты (`today`, `dayStr`), константы (`APP_VERSION` - версия сайта, `verCmp`, `FB_VERSION`, `ADMIN_EMAIL`). |
| `settings.js` | `settings` (localStorage `kartochki_settings`), `saveSettings`, `nOpts()`, загрузка шрифта прописи. |
| `kinds.js` | Тип набора: `setKind`/`setVoice` (с учётом старых значений `lang`), `detectKind` (автоподсказка по терминам), `labels(kind)` - подписи полей, `kindName`, `kindTts`, `LANG_LIST`, `KINDS`. |
| `pinyin.js` | Тоны, цвета, `pinyinKey`, сравнение ответов (`answerMatches`, английское `enMatch`); `pHtml(c)` - транскрипция по типу карточки; разбор тонов и варианты для «Тонов» (`toneable`, `toneOptions`). |
| `senses.js` | Значения перевода и чтения пиньиня: `senses`, `senseMatcher`, `pinMatcher`, `sameSense`, `sounds`, `sameMeaning` - см. `kinds.md`. Первый экран (счётчик на главной). |
| `same.js` | Другие карточки того же слова и с тем же переводом во всех наборах: указатель `Index`, `warmSame`, `wrongFor` - см. `quiz.md`. |
| `tts.js` | Озвучка: голоса, `speak`, `spkBtn`, `autoSay`, `voiceOk`, `canHear`, `sfxEnd`/`setSfxEnd`. |
| `sfx.js` | Звуки ответа (`sfx`, `wakeActx`). |
| `hanzi.js` | Вывод иероглифа `hz()`, пропись (`hwBtn`, `setHwMode`), разбор иероглифов (`hanzi.json`). |
| `store.js` | `demoStore()`, `firebaseStore()` (живые подписки `live()`), `localProg`, `applyPatch`, кэш наборов `getSetC`, `moveGuestProgress`. Прогресс при чтении проходит `normProg` (`progfix.js`). |
| `progfix.js` | Проверка и нормализация прогресса: `checkProg(raw, cardIds)` → `{p, issues}` (битая запись по карточке сбрасывается, остальное сохраняется; с `cardIds` - убираются записи по удалённым карточкам), `normProg` (при чтении, найденное - в `PROG_ISSUES`), `dupIds(cards)`. Без зависимостей. |
| `errors.js` | Ошибки во время занятия: `installErrHandlers()` (window `error`/`unhandledrejection`), `reportErr(e, где)` - плашка `#errbar` «Произошла ошибка: …» и «Отправить разработчику» (`openFeedback({type, diag, text})` со сведениями `errReport`: ошибка, стек, карточка, вид вопроса, версия, прогресс по карточке), `setErrCtx({deck,q})`, `safely(где, fn)`. |
| `stats.js` | Счётчики ответов (`stats`, `recordAnswer`, `recordNew`, `recordCal`, `newToday`, `dayPortion`, `flushStats`, `streak`), `loadStats`/`statsReady` (статистика с сервера + неотправленные ответы). |
| `srs.js` | Расписания SM-2 (`nextSrs`) и FSRS (`fs*`, константы `FSRS_*`), единый учёт ответа `applyAnswer`. |
| `answers.js` | `answerBook()` - ответ по карточке для колод наборов и «Предложений»: расписания, ошибки, «знаю», «засчитать», сроки под кнопками. Грузится вместе с колодой (`import()` в `loadDeck`, `phDeck`), на первом экране не нужен. |
| `calib.js` | Личная поправка интервалов FSRS по счётчикам ответов (`fitMult`, `calMult`, `calText`). |
| `deck.js` | `loadDeck`, `cardKind`/`deckKinds`/`kindCards` (тип на карточках и в колоде), `progDue/isDue`, `forecast7`, `dueInfo`. |
| `files.js` | Excel/CSV, разбор вставленного списка (`parseCards`). |
| `import.js` | Импорт нескольких наборов: разбор текста с «#», таблиц, Quizlet, Anki (.txt, .apkg), план (`buildPlan`) и создание (`runPlan`), см. «Импорт наборов». |
| `ui.js` | Общие элементы интерфейса: `seg/bindSeg`, `SB`, `optsSeg`, `openSheet/closeSheet`, `gearBtn`, `groupSettings`, звёздочки. |
| `router.js` | Шапка, маршрутизация, `hs/setHs`, `leaveGuard`/`setLeaveGuard`, `needAuth`, таблица страниц `PAGES`, `viewStudy`. |
| `quiz.js` | Типы вопросов `QT`, `makeQ` (по функции на вид вопроса: `toneQ`, `pinyinToTermQ`, `recallQ`, `choiceQ`, `writeQ`, `twoQ`), разметка вопроса (`quizTopHtml`, `askHtml`, `ANSWER_HTML`), `warmFeats`, `runQuiz`, `runList`, `renderResult`, оболочка `trainer()`. |
| `daily.js` | Ежедневный тест: константы, плитка и серия, состав (`dailyPlan*`, `dailyOrder`), одно слово из нескольких наборов (`uniteCopies`, `uniteReview`). |
| `beta.js` | Научный режим в тренажёрах: приоритет FSRS (`fsPrio`, `fsOrder`), занятие с возвратом ошибок `runBetaQuiz`, «трудные» (`isLeech`, `LEECH_BADGE`, `leechBtn`/`wireLeech`, `viewLeeches`), `betaDeck` (похожие варианты), `familiar`. |
| `phrases.js` | «Предложения»: банк (`loadBank`), известные слова (`knownCtx`, `phAvail`, подсказка `hintHtml`), свои наборы фраз (`termDict`, `segText`, `phSetUnits`), прогресс `phDeck` (`progress/_phrases`), задания `makePhQ`, разбор предложения `sentHtml`, ежедневный тест `phDaily`. |
| `numbers.js` | Числа: запись (`numHanzi/numPinyin`), задания `makeNumQ`, `buildHtml`. |
| `help-texts.js` | **Тексты помощи**: разделы страницы «Как пользоваться» `HELP`, экраны приветствия `WELCOME`. Не на первом экране. |
| `tips.js` | Подсказки «?» у режимов `MODE_TIPS` (`[текст, раздел]`) и у настроек `SETTING_TIPS` (`[regex по подписи, текст, раздел]`, `settingTip`). |
| `onboard.js` | Приветствие (`showWelcome`, 5 экранов с SVG, смахивание/стрелки, точки, «Далее»/«Пропустить») и «Что нового» (`showWhatsNew` по `changelog.json`); решает, что показать - `maybeOnboard()` (вызывается с главной). |
| `feedback.js` | Обратная связь: форма `openFeedback()` (панель снизу), сжатие скриншота `compressShot`, лимит в час; список отзывов `viewFeedbackAdmin(head)` - вкладка «Отзывы» панели. |
| `admin.js` | Панель администратора `#/admin` (`viewAdmin(tab, arg)`): вкладки «Пользователи» (`#/admin/users[/UID]`, в карточке - «Проверить прогресс» / «Исправить»), «Мои наборы» (`#/admin/sets`, перенос `migrateAccess`), «Отзывы» (`#/admin/feedback`, старый `#/feedback` перенаправляется). |
| `views/` | Страницы: `home.js` (главная, поиск, `footLinks()` - «Как пользоваться», «Сообщить об ошибке», у администратора «Обратная связь»), `login.js`, `editor.js`, `set.js`, `stats.js`, `help.js` (`#/help`, оглавление, поиск с подсветкой, история изменений), `import.js` (`#/import`, предпросмотр импорта). |
| `trainers/` | Тренажёры: `cards.js`, `basic.js` (тест, ввод, аудирование, тоны), `exam.js`, `endless.js`, `review.js`, `match.js`, `daily.js`, `numbers.js`, `phrases.js` (раздел `#/phrases` и занятие `#/phrases/go`). |

Правила модулей:
- Импортированную переменную нельзя присвоить в другом модуле - для изменяемого общего состояния есть функции `set…()`.
- Код верхнего уровня модуля (вне функций) не должен обращаться к другим модулям, кроме `util.js`, `settings.js`, `pinyin.js`: при циклических импортах они могут быть ещё не готовы.
- **Новый тренажёр:** файл `js/trainers/имя.js` с `export function viewИмя(deck)` (обычно на `trainer()`/`runQuiz` из `quiz.js`); строка в `TRAINERS` в `router.js`; плитка режима в `ALL_MODES` (`ui.js`), если режим доступен не всем типам наборов - условие в `modeOk`; файл - в `MODULES` в `sw.js`; подсказка `MODE_TIPS` (`tips.js`) и раздел в `HELP` (`help-texts.js`) - см. «Помощь пользователям».
- Новый модуль первого экрана - добавить `<link rel="modulepreload">` в `index.html`.

- Утилиты, настройки `settings` (localStorage `kartochki_settings`), пиньинь (тоны, цвета, сравнение `pinyinKey`), озвучка (`speechSynthesis`).
- Хранилища: `demoStore()` (localStorage, когда нет ключа) и `firebaseStore()` (Auth по почте + Firestore с офлайн-кэшем). Общий интерфейс: `mySets, sharedSets, getSet, saveSet, deleteSet, getProgress, saveProgress, resetProgress, studying, removeStudying, getStats, saveStats, onChange, peekSet`.
- Ленивая загрузка: `ts-fsrs` (`loadFSRS()`), шрифт прописи (CSS подключается при первом `hz()` с иероглифом), `hanzi.json`, xlsx, страницы и тренажёры (`import()`). После показа главной, когда браузер свободен, `prefetchLater()` (`router.js`) докачивает тренажёры, страницу набора и ts-fsrs (не на 2G и не при «экономии трафика»).
- `loadDeck(ids, star)` (`star`: `""` - все карточки, `"all"` - все отмеченные, id списка) - колода из одного/нескольких наборов (`ids` через запятую или `all`) + личный прогресс; методы `isKnown/setKnown, answer/recount, srs/fsrsState/isNew, isStar/toggleStar, miss`, сохранение - через `saver.js`.
- Маршрутизация по хэшу: `#/`, `#/login`, `#/new`, `#/edit/ID`, `#/set/ID`, `#/stats`, `#/study/IDS/РЕЖИМ[/star[/СПИСОК]]` (без списка - все отмеченные, `main` - основной), `#/rules[/new | /edit/РАЗДЕЛ/ПРАВИЛО]`, `#/numbers[/режим]`, `#/phrases[/go]`, `#/import`, `#/help[/раздел]` (без входа), `#/admin[/вкладка[/UID]]` (администратор; `#/feedback` → `#/admin/feedback`).
  Страницы - в таблице `PAGES` (`router.js`): функция, доступ (`all`/`auth`), восстановление прокрутки; незнакомый адрес - главная. `route()` ждёт страницу через `await` (иначе ошибка оставит вечную «Загрузку»); после каждого `await` в странице проверять `alive()`. `leaveGuard` - вопрос «уйти без сохранения?» (редактор; функция может вернуть свой текст вопроса - импорт).
- Режимы (`viewStudy` → функция режима): `review` (интервальное повторение, упрощённый SM-2), `cards`, `test`, `write`, `listen`, `tones`, `match`, `exam`, `endless`.
- `alive()` (`state.js`) - защита отложенных действий от смены страницы (обязательно для setTimeout/колбэков в режимах).

| Модуль (с 2.8) | Что внутри |
|---|---|
| `saver.js` | Отложенная запись: `saveSoon(функция, срок)`, `flushSaves()` - см. правила «Данные». |
| `size.js` | Размер набора в байтах (`setBytes`, `sizeProblem`), деление на части (`splitCards`, `fitCards`): предел документа Firestore - 1 МБ. |
| `conflict.js` | Вопрос «набор изменён на другом устройстве» (`askConflict`). |
| `backup.js` | Резервная копия и восстановление (формат 2, старые файлы читаются). Грузится по кнопке - на первом экране не нужен. |
| `stars.js` | Списки звёздочек: `starLists`, `curList/setCur`, `starsOf`, `inList`, правка списков. Первый экран. |
| `starsheet.js` | Панели «в какие списки» (`openStarSheet`) и «Списки» (`openLists`). Грузится по нажатию. |
| `mix.js` | Карточка неверного ответа «Вы выбрали» и запись перепутанной пары. |
| `pairs.js`, `views/pairs.js`, `trainers/pairs.js` | «Что я путаю»: правила пар, запись, разбор отличий; страница `#/mix`; тренажёр `#/mix/go`. Не на первом экране. |
| `similar.js` | Похожесть карточек (`simScore`): общая часть иероглифа, слог в другом тоне. |
| `lesson.js`, `views/lesson.js`, `trainers/lesson.js` | «Подготовка к уроку»: готовность, порция, нагрузка, данные; `#/lesson` (`/new[/наборы]`, `/{id}/edit`, `/{id}/again`); занятие `#/lesson/{id}/go[/quick]`. Не на первом экране; плитка - в `views/home.js`. |
| `notes.js`, `views/rules.js` | «Правила»: разбор примеров, оформление, правка, черновики, восстановление; страницы и форма. Не на первом экране. |

- Циклический импорт остался один: `router.js ↔ views/home.js`. Новых не заводить: общее - в `state.js`, `settings.js`, `util.js`.
- `views/set.js`, `views/home.js`: страница = данные (`x`) → функции разметки `…Html(x)` → функции обработчиков `wire…(x)`.
