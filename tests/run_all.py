"""Все автотесты подряд. Запуск из корня репозитория:

    pip install playwright && python -m playwright install chromium webkit   # один раз
    python tests/run_all.py

Код возврата 1, если хотя бы один тест не прошёл.
"""
import os, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = ["smoke_test.py", "test_next.py", "test_mix.py", "test_write2.py", "test_same.py", "test_pairs.py", "test_lesson.py", "test_daily.py", "test_anim.py", "test_stars.py", "test_rules.py", "test_full.py", "test_kinds.py", "test_help.py", "test_beta.py", "test_schedule.py", "test_modes.py", "test_phrases.py", "test_import.py", "test_robust.py", "test_admin.py", "test_data.py", "test_offline.py", "test_update.py", "test_leaks.py", "test_a11y.py", "test_perf.py", "test_perf_fb.py"]

failed = []
for t in TESTS:
    print(f"\n===== {t} =====", flush=True)
    start = time.time()
    code = subprocess.call([sys.executable, os.path.join(HERE, t)])
    print(f"----- {t}: {'пройден' if code == 0 else 'ОШИБКИ'} за {time.time() - start:.0f} с", flush=True)
    if code: failed.append(t)
print("\nИТОГ:", "все тесты пройдены" if not failed else "не пройдены: " + ", ".join(failed))
sys.exit(1 if failed else 0)
