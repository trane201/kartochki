"""Выдача общих наборов и панель администратора #/admin - с поддельным Firebase.
У каждого «устройства» свой «сервер» (localStorage), поэтому после действий на одном устройстве его сервер передаётся следующему.

    python tests/test_admin.py
"""
import asyncio, sys
from playwright.async_api import async_playwright
from helpers import Checks, OVERFLOW, launch
from fakefb import ADMIN, device, fake_site, server_get, uid_of

check = Checks()
USER, OLD1, OLD2 = "new@example.com", "old1@example.com", "old2@example.com"
UID, ADM = uid_of(USER), uid_of(ADMIN)
CARDS = [{"id": f"c{i}", "t": t, "p": p, "d": d} for i, (t, p, d) in enumerate([("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора")])]
PREFS = {"welcomeSeen": True, "seenVersion": "999"}


def base():
    s = lambda title: {"title": title, "description": "", "folder": "", "lang": "zh", "cards": CARDS, "public": True, "shared": True,
                       "ownerId": ADM, "createdAt": 1, "updatedAt": 2}
    srv = {"sets/adm1": s("Общий 1"), "sets/adm2": s("Общий 2"),
           "sets/own1": {**s("Свой набор"), "public": False, "shared": False, "ownerId": uid_of(OLD1)},
           # старые пользователи: у первого прогресс, у второго - статистика и уже выданный (другой) набор
           f"users/{uid_of(OLD1)}/progress/adm1": {"known": ["c0"], "title": "Общий 1", "opened": 5},
           f"users/{uid_of(OLD2)}/meta/stats": {"days": {}, "daily": {}},
           f"access/{uid_of(OLD2)}": {"sets": ["zzz"]},
           f"users/{ADM}/meta/prefs": PREFS}
    for e in (USER, OLD1, OLD2): srv[f"users/{uid_of(e)}/meta/prefs"] = PREFS
    return srv


async def home(pg, url):
    await pg.evaluate("location.hash='#/'") if pg.url.startswith(url) else await pg.goto(url + "#/")
    await pg.wait_for_selector("#sets", timeout=10000); await pg.wait_for_timeout(500)
    return await pg.inner_text("#sets")


async def main():
    async with async_playwright() as p:
        browser = await launch(p)
        with fake_site() as url:
            # 1. новый пользователь: общих наборов нет, профиль записан
            ctx, pg = await device(browser, url, base(), USER)
            txt = await home(pg, url)
            check("Общий 1" not in txt and "Общие наборы" not in txt, "новый пользователь не видит наборы администратора")
            await pg.goto(url + "#/set/adm1"); await pg.wait_for_timeout(800)
            check("Общий 1" not in await pg.inner_text("main"), "набор администратора не открывается и по прямой ссылке")
            await pg.goto(url + "#/admin"); await pg.wait_for_timeout(600)
            check("только для администратора" in await pg.inner_text("main"), "#/admin недоступен обычному пользователю")
            await home(pg, url)
            check(await pg.query_selector("#fbadmin") is None, "у обычного пользователя нет ссылки на панель")
            srv = await server_get(pg)
            prof = srv.get(f"users/{UID}", {})
            check(set(prof) == {"email", "created", "lastLogin"} and prof["email"] == USER and prof["lastLogin"] > 0, f"при входе записан профиль (только e-mail, регистрация, вход) {sorted(prof)}")
            check(not pg.errs, f"новый пользователь: нет ошибок {pg.errs[:2]}")
            await ctx.close()

            # 2. администратор: пользователи, выдача набора
            ctx, pg = await device(browser, url, srv, ADMIN)
            await home(pg, url)
            check(await pg.query_selector("#fbadmin[href='#/admin']") is not None, "у администратора ссылка «Администрирование»")
            await pg.evaluate("location.hash='#/admin'"); await pg.wait_for_selector(".urow", timeout=10000)
            rows = await pg.evaluate("[...document.querySelectorAll('.urow')].map(r=>r.innerText)")
            check(any(USER in r for r in rows) and any(uid_of(OLD2) in r and "ещё не входил" in r for r in rows), f"«Пользователи»: новый пользователь и найденный по статистике ({len(rows)})")
            check(not await pg.evaluate(OVERFLOW), "390 px: «Пользователи» не вылезают за край")
            await pg.fill("#uq", "new@"); await pg.wait_for_timeout(100)
            check(await pg.evaluate("document.querySelectorAll('.urow').length") == 1, "поиск по e-mail")
            await pg.click(".urow"); await pg.wait_for_selector("[data-acc]")
            check(not await pg.evaluate(OVERFLOW), "390 px: карточка пользователя не вылезает за край")
            await pg.click("[data-acc='adm1']"); await pg.wait_for_timeout(500)
            srv = await server_get(pg)
            check(srv.get(f"access/{UID}", {}).get("sets") == ["adm1"], f"выдача набора сохраняется сразу {srv.get(f'access/{UID}')}")
            # вкладки «Мои наборы» и «Отзывы», старый адрес #/feedback
            await pg.click(".admintabs a[href='#/admin/sets']"); await pg.wait_for_selector("#mig")
            check("Выдан: 1" in await pg.inner_text("main") and not await pg.evaluate(OVERFLOW), "«Мои наборы»: кому выдан набор, 390 px")
            await pg.evaluate("location.hash='#/feedback'"); await pg.wait_for_timeout(800)
            check(await pg.evaluate("location.hash") == "#/admin/feedback" and await pg.query_selector(".admintabs a.on[href='#/admin/feedback']") is not None, "#/feedback - вкладка «Отзывы» панели")
            check(not pg.errs, f"администратор: нет ошибок {pg.errs[:2]}")
            await ctx.close()

            # 3. пользователь видит выданный набор, занимается; администратор забирает - набор скрыт, прогресс остался
            ctx, pg = await device(browser, url, srv, USER)
            txt = await home(pg, url)
            check("Общий 1" in txt and "Общий 2" not in txt, "после выдачи пользователь видит только выданный набор")
            await pg.evaluate("location.hash='#/study/adm1/cards'"); await pg.wait_for_selector("#card")
            await pg.click("#yes"); await pg.wait_for_timeout(200); await pg.evaluate("location.hash='#/'"); await pg.wait_for_timeout(1500)
            srv = await server_get(pg)
            check("c" in str(srv.get(f"users/{UID}/progress/adm1", {}).get("known")), "прогресс по выданному набору сохранён")
            await ctx.close()
            ctx, pg = await device(browser, url, srv, ADMIN)
            await pg.goto(url + f"#/admin/users/{UID}"); await pg.wait_for_selector("[data-acc]")
            check(await pg.is_checked("[data-acc='adm1']"), "в карточке пользователя набор отмечен выданным")
            await pg.click("#rall"); await pg.wait_for_timeout(500)
            srv = await server_get(pg)
            check(srv.get(f"access/{UID}", {}).get("sets") == [] and srv[f"access/{UID}"].get("revoked") == ["adm1"], "«Забрать все» сохраняется сразу")
            await ctx.close()
            ctx, pg = await device(browser, url, srv, USER)
            txt = await home(pg, url)
            check("Общий 1" not in txt, "после отзыва набор не виден (и в «Изучаю» тоже)")
            srv = await server_get(pg)
            check(f"users/{UID}/progress/adm1" in srv, "после отзыва прогресс не удалён")
            check(not pg.errs, f"пользователь: нет ошибок {pg.errs[:2]}")
            await ctx.close()

            # 4. перенос для существующих пользователей: создаёт записи, не перезаписывает, повторный запуск ничего не меняет
            ctx, pg = await device(browser, url, srv, ADMIN)
            await pg.goto(url + "#/admin/sets"); await pg.wait_for_selector("#mig")
            await pg.click("#mig"); await pg.wait_for_function("document.querySelector('#migr').innerText.includes('Готово')", timeout=10000)
            rep = await pg.inner_text("#migr")
            srv = await server_get(pg)
            a1, a2, a3 = (srv.get(f"access/{uid_of(e)}", {}) for e in (OLD1, OLD2, USER))
            check(sorted(a1.get("sets", [])) == ["adm1", "adm2"], f"перенос: старому пользователю с прогрессом выданы наборы {a1}")
            check(sorted(a2.get("sets", [])) == ["adm1", "adm2", "zzz"], f"перенос: уже выданное не перезаписано {a2}")
            check("обработано 3" in rep, f"перенос: отчёт ({rep})")
            await pg.click("#mig"); await pg.wait_for_function("document.querySelector('#migr').innerText.includes('Готово')", timeout=10000)
            srv2 = await server_get(pg)
            check(all(srv2.get(f"access/{uid_of(e)}") == srv.get(f"access/{uid_of(e)}") for e in (OLD1, OLD2, USER)), "перенос: повторный запуск ничего не меняет")
            check(not pg.errs, f"перенос: нет ошибок {pg.errs[:2]}")
            await ctx.close()

            # 5. страница входа: что видит администратор
            ctx, pg = await device(browser, url, base())
            await pg.goto(url + "#/login"); await pg.wait_for_selector("#privacy")
            check("Содержимое ваших наборов он не просматривает" in await pg.inner_text("#privacy"), "на странице входа - что видит администратор")
            await ctx.close()
        await browser.close()
    sys.exit(check.finish("ИТОГ (администратор и доступ)"))

if __name__ == "__main__":
    asyncio.run(main())
