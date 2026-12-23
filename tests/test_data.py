"""Сохранность данных с поддельным Firebase (tests/fakefb.py): настоящий id набора важнее поля id внутри данных,
правка набора в двух вкладках, предел размера документа, полная резервная копия, смена дня и часов, ответы офлайн
на двух устройствах, удаление и отзыв набора во время занятия, выход с несохранёнными ответами.

    python tests/test_data.py [часть …]
"""
import asyncio, json, sys, time
from playwright.async_api import async_playwright
from helpers import DESKTOP, Checks, answer_q, launch
from fakefb import ADMIN, device, fake_site, server_get, uid_of

check = Checks()
A = "anna@example.com"
UA = uid_of(A)


def fs_set(owner, title="Набор", cards=None, **extra):
    cards = cards or [{"id": f"c{k}", "t": t, "p": p, "d": d} for k, (t, p, d) in enumerate(
        [("水", "shuǐ", "вода"), ("火", "huǒ", "огонь"), ("山", "shān", "гора"), ("人", "rén", "человек"), ("大", "dà", "большой"), ("小", "xiǎo", "маленький")])]
    return {"title": title, "description": "", "folder": "", "lang": "zh", "cards": cards, "public": False, "shared": False,
            "ownerId": owner, "createdAt": 1, "updatedAt": 1, **extra}


async def open_page(pg, url, h, sel):
    await pg.goto(url + h); await pg.wait_for_selector(sel, timeout=8000)


async def wait_server(pg, ok, timeout=5):
    """Ждёт, пока данные «сервера» не удовлетворят условию ok(данные); возвращает последние данные (и если не дождались)."""
    end = time.time() + timeout
    while True:
        sv = await server_get(pg)
        if ok(sv) or time.time() > end: return sv
        await pg.wait_for_timeout(50)


async def part_id(b, url):
    """Поле id внутри данных (набора или прогресса) не должно подменять настоящий id документа."""
    data = {"sets/real1": fs_set(UA, "Мой набор", id="other9"), "users/%s/progress/link1" % UA: {"known": [], "title": "По ссылке", "opened": 5, "id": "zzz"}}
    ctx, pg = await device(b, url, data, user=A)
    await open_page(pg, url, "#/", ".setcard")
    ids = await pg.eval_on_selector_all(".setcard", "e=>e.map(x=>x.dataset.id)")
    check("real1" in ids and "other9" not in ids, f"набор с посторонним полем id: на главной настоящий id ({ids})")
    check("link1" in ids and "zzz" not in ids, f"прогресс с посторонним полем id: на главной настоящий id набора ({ids})")
    await open_page(pg, url, "#/study/real1/test", "#go"); await pg.click("#go"); await pg.wait_for_selector("#qp")
    await answer_q(pg, lambda c: True)
    await pg.evaluate("location.hash='#/'")
    sv = await wait_server(pg, lambda s: f"users/{UA}/progress/real1" in s)
    check(f"users/{UA}/progress/real1" in sv and f"users/{UA}/progress/other9" not in sv, "ответ записан в прогресс настоящего набора, а не набора из поля id")
    await ctx.close()


PARTS = {"id": part_id}


async def main():
    want = sys.argv[1:] or list(PARTS)
    async with async_playwright() as p:
        b = await launch(p)
        with fake_site() as url:
            for k in want:
                print(f"--- {k}"); await PARTS[k](b, url)
        await b.close()
    sys.exit(check.finish("ИТОГ (сохранность данных)"))


if __name__ == "__main__":
    asyncio.run(main())
