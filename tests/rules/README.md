# Проверка правил базы (firestore.rules) в эмуляторе

Нужны Java 11+ и Node. Инструменты ставятся во временную папку, не в проект (в самом проекте npm нет):

```bash
mkdir -p /tmp/rules && cd /tmp/rules && npm init -y && npm i firebase-tools@13.29.1 @firebase/rules-unit-testing@3.0.4 firebase@10.14.1
cp /путь/к/kartochki/tests/rules/rules.test.mjs . && echo '{"emulators":{"firestore":{"host":"127.0.0.1","port":8080},"ui":{"enabled":false}}}' > firebase.json
RULES=/путь/к/kartochki/firestore.rules npx firebase emulators:exec --only firestore --project kartochki-rules-test "node rules.test.mjs"
```

Проверяется: чужой пользователь не читает невыданный набор администратора, не меняет записи доступа `access/*`, не читает чужой
прогресс, статистику и профиль; профиль `users/{uid}` - только свои поля; администратор читает всё нужное панели (в том числе запросы
по группам `progress` и `meta`), выдаёт и забирает наборы; наборы по ссылке и отзывы - как раньше.
