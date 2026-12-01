"""Образцы поведения старого бота для сравнительных тестов (packages/core/test/python-parity.test.ts).

Запускает настоящие функции medicine-bot на наборе входных данных и пишет ответы в JSON.
TS-версии должны давать то же самое.

Запуск — из копии старого бота без .env (git archive только отслеживаемые файлы), в окружении
с его requirements.txt:

    git -C <medicine-bot> archive HEAD | tar -x -C <папка>
    cd <папка> && python -X utf8 <этот файл> <коммит> > packages/core/test/fixtures/python-parity.json
"""

import json
import sys

sys.path.insert(0, ".")

from cogs.core import format_duration  # noqa: E402
from utils.backup import format_size  # noqa: E402
from utils.validators import (  # noqa: E402
    normalize_log_category,
    parse_age,
    parse_bool,
    parse_duration,
    parse_user_id,
    sanitize_single_line,
    sanitize_thread_name,
)

TEXTS = [
    "",
    "   ",
    "Обычный текст",
    "  много   пробелов\tи\nпереносов\r\nстрок  ",
    "эмодзи 🙂👍🏽 и флаг 🇷🇺",
    "нулевой​ширины‍и‏RTL",
    "неразрывный\xa0пробел и　широкий",
    "нулевой байт\x00 и \x07звонок\x1f",
    "частнаяобласть и неназначенный͸",
    "разделитель строк и абзацев",
    "комбинированный й (й)",
    "a" * 120,
    "🙂" * 105,
    ("слово " * 30).strip(),
    "ab" + " " * 99 + "cd",
]

DURATIONS = ["10m", "1h", "1d", "1w", "10мин", "1 час", "2 дня", "4 нед", "28d", "29d", "0m", "-5m", "5", "m5", "5x", "  7 Д ", "4w", "5weeks", "40320m", "40321m", ""]
AGES = ["18", " 25 ", "0", "121", "120", "abc", "-5", "", "18.5", "٣"]
USER_IDS = ["1488650733023789227", "<@1488650733023789227>", "<@!798548965258952765>", "<@&123>", "abc", "", " 123 ", "00123"]
BOOLS = [True, False, "да", "Да", "1", "0", "on", "вкл", "нет", "yes", "Y", "истина", "", None]
CATEGORIES = ["общий", "все", "заявки", "Verification", "ОШИБКИ", "default", "неизвестно", "", "бп", " чс "]
JSON_TEXTS = [
    "[1488650733023789227, 5]",
    '{"a": "Привет \\"x\\"\\n", "b": [true, false, null], "c": 1.5, "d": 1e-7, "e": 12345678901234567890}',
    '{"баллы выдать": [1488650733023789227, 798548965258952765]}',
    '"\\u0001\\t\\u001f\\u007f"',
    "0.1",
    "123456.789",
    "1e-5",
    "0.0001",
    "1e100",
    '{"EMS": 1488650733023789227, "nested": {"list": [], "obj": {}}}',
    '"emoji 🙂 и \\\\ слэш"',
    "-42",
    "null",
    r'''["it's", "say \"hi\"", "both ' and \"", {"k": [true, null, 1488650733023789227]}]''',
    r'''{"k": [true, null, 1.0]}''',
    r'''["нулевой​ширины", "nbsp и\u0007звонок", "", "😀"]''',
    '"тест"',
]
SIZES = [None, 0, 1, 1023, 1024, 1280, 1536, 1048576, 1572864, 1073741824, 5 * 1024**3 + 123, 123456789]
SECONDS = [0, 5, 59, 60, 61, 3599, 3600, 3661, 86399, 86400, 90061, 1000000]


def big_to_str(value):
    if isinstance(value, bool) or value is None:
        return value
    if isinstance(value, int) and abs(value) > 2**53 - 1:
        return str(value)
    if isinstance(value, list):
        return [big_to_str(v) for v in value]
    if isinstance(value, dict):
        return {k: big_to_str(v) for k, v in value.items()}
    return value


def main():
    commit = sys.argv[1] if len(sys.argv) > 1 else "?"
    out = {
        "source": f"medicine-bot {commit}",
        "sanitize_single_line": [
            {"text": t, "max": m, "result": sanitize_single_line(t, m)} for t in TEXTS for m in (100, 10)
        ],
        "sanitize_thread_name": [{"text": t, "result": sanitize_thread_name(t)} for t in TEXTS],
        "parse_duration": [
            {"text": t, "ms": None if (d := parse_duration(t)) is None else int(d.total_seconds() * 1000)} for t in DURATIONS
        ],
        "parse_age": [{"text": t, "result": list(parse_age(t))} for t in AGES],
        "parse_user_id": [
            {"text": t, "result": None if (u := parse_user_id(t)) is None else str(u)} for t in USER_IDS
        ],
        "parse_bool": [{"value": v, "result": parse_bool(v)} for v in BOOLS],
        "normalize_log_category": [{"text": t, "result": normalize_log_category(t)} for t in CATEGORIES],
        "json": [
            {
                "text": t,
                "parsed": big_to_str(json.loads(t)),
                "dumped": json.dumps(json.loads(t), ensure_ascii=False),
                "str": str(json.loads(t)),
            }
            for t in JSON_TEXTS
        ],
        "format_size": [{"size": s, "result": format_size(s)} for s in SIZES],
        "format_duration": [{"seconds": s, "result": format_duration(s)} for s in SECONDS],
    }
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
