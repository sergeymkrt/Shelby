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
from utils.message_json import export_messages, parse_messages  # noqa: E402
from utils.wordfilter import find_match, parse_words  # noqa: E402
from utils.wordfilter import normalize as wf_normalize  # noqa: E402
from cogs.messagelog import _quote  # noqa: E402
from utils.nickname import generate_nickname  # noqa: E402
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


BAD_JSON = [
    "",
    "   ",
    "{",
    "[",
    '{"a"',
    '{"a" 1}',
    '{"a": }',
    '{"a": 1 "b": 2}',
    '{"a": 1,}',
    "[1, 2,]",
    "[1 2]",
    "{a: 1}",
    "{'a': 1}",
    '"abc',
    '"a\\qb"',
    '"\\u12"',
    '"\\u12G4"',
    '"tab\there"',
    '"line\nbreak"',
    "tru",
    "nul",
    "-",
    "01",
    "1.",
    "1.e5",
    "1e",
    "1e+",
    '{"a": 1}}',
    '{"a": 1} x',
    "[1, 2]\n\n  ]",
    '\ufeff{"a": 1}',
    '{\n  "title": "Привет",\n  "description": "текст"\n  "color": 1\n}',
    '{"emoji": "🙂", oops}',
    "NaN",
    "[Infinity, -Infinity, NaN]",
    '"\\ud83d\\ude00 и \\ud83d одиночный"',
    '{"__proto__": 1, "a": {"__proto__": [2]}}',
    "[1.0, 2.50, 1e5, 1E-7, -0.0, 123456789012345678901234567890, 0.1]",
]

GOOD_MESSAGES = [
    '{"content": "Привет", "embeds": [{"title": "Заголовок", "description": "Текст", "color": "#3498DB"}]}',
    '{"title": "Только эмбед", "color": 3447003, "fields": [{"name": "a", "value": "b", "inline": true}]}',
    '{"messages": [{"data": {"content": "раз"}}, {"data": {"embeds": [{"description": "два"}]}}]}',
    '[{"content": "один"}, {"content": "два", "embeds": []}]',
    '```json\n{"content": "в блоке кода"}\n```',
    '{"content": "x", "embeds": [{"title": "t", "footer": {"text": "f"}, "author": {"name": "a", "url": "https://a"}, "image": {"url": "https://i"}, "thumbnail": {"url": "https://t"}, "timestamp": "2026-12-02T12:00:00+03:00", "url": "https://u", "unknown": 1, "description": ""}]}',
    '{"embeds": [{"title": "t", "color": " 3498db "}]}',
    '{"embeds": [{"title": "  пробелы  ", "description": "' + "я" * 4096 + '"}]}',
    '{"content": "", "embeds": [{"title": "дробь", "author": {"name": "a", "x": 1.0}}]}',
]

BAD_MESSAGES = [
    "",
    "```",
    "[]",
    "[" + ",".join(['{"content": "x"}'] * 11) + "]",
    '"строка"',
    "5",
    '{"content": 5}',
    '{"content": ""}',
    '{"embeds": {}}',
    '{"embeds": [1]}',
    '{"embeds": [{}]}',
    '{"embeds": [{"color": 5}]}',
    '{"embeds": [{"title": "t", "color": true}]}',
    '{"embeds": [{"title": "t", "color": 16777216}]}',
    '{"embeds": [{"title": "t", "color": -1}]}',
    '{"embeds": [{"title": "t", "color": 1.0}]}',
    '{"embeds": [{"title": "t", "color": "red"}]}',
    '{"embeds": [{"title": "t", "color": 99999999999999999999}]}',
    '{"embeds": [{"title": 5}]}',
    '{"embeds": [{"title": "' + "a" * 257 + '"}]}',
    '{"embeds": [{"author": "строка"}]}',
    '{"embeds": [{"author": {"name": 5}}]}',
    '{"embeds": [{"title": "t", "image": "https://x"}]}',
    '{"embeds": [{"title": "t", "image": {"url": 5}}]}',
    '{"embeds": [{"title": "t", "fields": {}}]}',
    '{"embeds": [{"title": "t", "fields": [{"name": "a"}]}]}',
    '{"embeds": [{"fields": [{"name": "a", "value": 5}]}]}',
    '{"embeds": [{"fields": [' + ",".join(['{"name": "a", "value": "b"}'] * 26) + "]}]}",
    '{"embeds": [{"title": "t", "timestamp": "вчера"}]}',
    '{"embeds": [{"title": "t", "timestamp": 5}]}',
    '{"embeds": [{"title": "t", "timestamp": "2026-02-30"}]}',
    '{"embeds": [{"title": "t", "timestamp": "2026-12-02 12:00"}]}',
    '{"embeds": [{"title": "t", "timestamp": "20261202T120000Z"}]}',
    '{"embeds": [{"description": "' + "a" * 4000 + '", "fields": [' + ",".join(['{"name": "n", "value": "' + "b" * 1000 + '"}'] * 3) + "]}]}",
    '{"embeds": [' + ",".join(['{"description": "' + "c" * 4000 + '"}'] * 2) + "]}",
    '{"embeds": [' + ",".join(['{"title": "t"}'] * 11) + "]}",
    '{"content": "' + "d" * 2001 + '"}',
    '{"content": "x", "embeds": "нет"}',
    '{"a": 1}',
    '{"content": "x"',
]

WORD_LISTS = [
    "Спам*\nплохое   слово, ЁЛКА;спам*\n\n*",
    "кот\nспам*",
    "плохое слово\nёлка",
    "STRASSE\nσοφος*\nﬁle",
    "a.b\n(x)*\nc+d\n[re]\n\\w",
    "  ,;,  \n" + "слово" * 20,
    ",".join(f"w{i}" for i in range(310)),
]
WORD_TEXTS = [
    "Это КОТ!",
    "котлета",
    "спамеры тут",
    "антиспам",
    "очень плохое  слово",
    "ёлка.",
    "",
    "Große Straße und ΣΟΦΟΣ",
    "file и ﬁle",
    "x a.b y (x)yz c+d [re] \\w",
    "под_спам кот_ кот2 2кот кот²",
    "плохое слово и плохое　слово",
]
NICKS = [
    ("Atario Shelby", "Трофим Иванович"),
    ("  Atario   Shelby  ", "  Трофим  "),
    (None, "Трофим"),
    ("Atario", None),
    ("", "   "),
    (None, None),
    ("Очень Длинный Игровой Ник Персонажа", "Александр"),
    ("Длинный ник ровно на двадцать", "Константин"),
    ("A" * 40, "Б"),
    ("Ник с пробелом в конце обрезки ", "Ян"),
    ("🙂" * 30, "Ёж"),
    ("x" * 29, "Иван"),
    ("Mr Long Name With Spaces Here X", "Анна"),
]

QUOTES = [None,"", "текст", "a```b```c", "я" * 1000, "я" * 1001, "🙂" * 1001]

STRIPS = ["\x1c 18 \x85", "\ufeff x \ufeff", "\u3000Ж\u2003", "\t\n a \r\x0b\x0c"]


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


def json_error(text):
    try:
        json.loads(text)
        return {"text": text, "ok": True}
    except json.JSONDecodeError as exc:
        return {"text": text, "ok": False, "msg": exc.msg, "pos": exc.pos, "lineno": exc.lineno, "colno": exc.colno}


def parse_case(text):
    try:
        messages = parse_messages(text)
    except ValueError as exc:
        return {"text": text, "error": str(exc)}
    return {"text": text, "stored": json.dumps(messages, ensure_ascii=False), "exported": export_messages(messages)}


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
        "json_errors": [json_error(t) for t in BAD_JSON],
        "json_dumps": [
            {"text": t, "dumped": json.dumps(json.loads(t), ensure_ascii=False)} for t in BAD_JSON if json_error(t)["ok"]
        ],
        "parse_messages": [parse_case(t) for t in GOOD_MESSAGES + BAD_MESSAGES],
        "strip": [{"text": t, "result": t.strip()} for t in STRIPS],
        "parse_age_extra": [{"text": t, "result": list(parse_age(t))} for t in STRIPS + ["\x1c18"]],
        "parse_words": [{"text": t, "result": parse_words(t)} for t in WORD_LISTS],
        "find_match": [
            {"words": parse_words(w), "text": t, "result": find_match(t, parse_words(w))}
            for w in WORD_LISTS[:5]
            for t in WORD_TEXTS
        ],
        "wf_normalize": [{"text": t, "result": wf_normalize(t)} for t in [*WORD_TEXTS, "ΌΣΟΣ ΣΑ", "İstanbul ǅ ﬃ ẞ"]],
        "quote": [{"text": t, "result": _quote(t)} for t in QUOTES],
        "generate_nickname": [{"game": g, "name": n, "result": generate_nickname(g, n)} for g, n in NICKS],
        "format_duration": [{"seconds": s, "result": format_duration(s)} for s in SECONDS],
    }
    # ensure_ascii: в образцах есть одиночные суррогаты, их нельзя записать в UTF-8.
    json.dump(out, sys.stdout, ensure_ascii=True, indent=1)


if __name__ == "__main__":
    main()
