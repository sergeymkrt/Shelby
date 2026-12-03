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
from datetime import date  # noqa: E402
from utils.birthdays import age_on, format_birthday, from_iso, parse_birthday, parse_time, to_iso, years  # noqa: E402
from utils.casefiles import display_name, option_description, search_rows, sort_rows  # noqa: E402
from utils.factions import normalize_faction  # noqa: E402
from utils.profile import case_history_line  # noqa: E402
from datetime import timedelta  # noqa: E402
from utils.punishments import format_duration as warn_format_duration  # noqa: E402
from utils.punishments import parse_warn_duration, warning_line, warning_pages  # noqa: E402
from cogs.blacklist import clean_text  # noqa: E402
from utils.blacklist import entry_line, entry_who, list_pages  # noqa: E402
from cogs.reactionroles import emoji_key, panel_components, panel_embed, parse_emoji  # noqa: E402
from cogs.suggestions import suggestion_components, suggestion_embed  # noqa: E402
from cogs.tempvoice import TempVoicePanel, owner_overwrite  # noqa: E402
from cogs.games import Games, event_components, event_embed, valid_url  # noqa: E402
from database.games import game_notice_ids  # noqa: E402
from utils.gametime import parse_start  # noqa: E402
from utils.birthdays import render_text  # noqa: E402
from cogs.tasks import task_components, task_embed  # noqa: E402
from utils.tasks import panel_payload as tasks_panel, task_role_ids  # noqa: E402
from utils.bphelp import panel_payload as bp_panel, reset_cutoff, ticket_components, ticket_embed  # noqa: E402
from cogs.bphelp import is_ticket_thread  # noqa: E402
from cogs.changerequests import ChangeRequests  # noqa: E402
from utils.changerequests import panel_payload as change_panel, request_components, request_embed  # noqa: E402
from cogs.departures import _who, days_between, plural_days, tasks_text  # noqa: E402
from utils.roster import get_roster_roles, roster_pages, roster_sections  # noqa: E402
from cogs.verification import overview_embed, recruiter_embed  # noqa: E402
from cogs.verification.workflow import build_application_embed  # noqa: E402
from utils.recruit_stats import parse_period, reason_counts, summarize  # noqa: E402
from utils.verify_cooldown import cooldown_end, format_minutes, get_cooldown_minutes  # noqa: E402
from utils.backup import backup_key  # noqa: E402
from cogs.contracts import domain as cdomain  # noqa: E402
from cogs.contracts.notifier import panel_message, report_buttons, report_embed  # noqa: E402
from cogs.contracts.hub import _bounds as hub_bounds, _float as hub_float, _int as hub_int  # noqa: E402
from utils.payout_file import build_payout_file, file_name as payout_file_name  # noqa: E402
from datetime import datetime, timezone  # noqa: E402
from config import MSK_TZ  # noqa: E402
from cogs.tempvoice import panel_embed as tv_panel_embed  # noqa: E402
import asyncio  # noqa: E402
from utils import transport as tr  # noqa: E402

EMOJIS = ["🎮", " 🎮 ", "❤️", "❤", "<:shelby:123456789012345678>", "<a:dance:987654321098765432>",
          "<:имя:111>", "<:bad name:1>", "", None, "text"]
RR_PANEL = {"id": 4, "title": "Игры", "description": "Выбери игры", "mode": "BUTTONS"}
RR_ITEMS = [
    {"role_id": 1488650733023789227, "emoji": "🎮", "label": "Игрок"},
    {"role_id": 2, "emoji": "<:shelby:123456789012345678>", "label": None},
    {"role_id": 3, "emoji": None, "label": "Только подпись" + "x" * 80},
    {"role_id": 4, "emoji": None, "label": None},
    {"role_id": 5, "emoji": "❤️", "label": "Сердце"},
    {"role_id": 6, "emoji": None, "label": "Шестая"},
]
SUGGESTIONS = [
    {"id": 1, "title": "Идея", "text": "Текст", "author_id": 798548965258952765, "status": "OPEN",
     "decided_by": None, "decision_comment": None},
    {"id": 2, "title": "t" * 300, "text": "x", "author_id": 5, "status": "ACCEPTED", "decided_by": 7,
     "decision_comment": "Отлично"},
    {"id": 3, "title": "Нет", "text": "y", "author_id": 5, "status": "REJECTED", "decided_by": 8,
     "decision_comment": None},
]


def embed_view(embed):
    data = embed.to_dict()
    return {k: data.get(k) for k in ("title", "description", "color", "fields", "footer") if data.get(k) is not None}


def components_view(rows):
    return big_to_str([[c.to_component_dict() for c in row.children] for row in rows])

BL_ENTRIES = [
    {"id": 3, "static": "132056", "discord_id": None, "reason": "Короткая"},
    {"id": 7, "static": None, "discord_id": 1488650733023789227, "reason": "п" * 151},
    {"id": 9, "static": "77", "discord_id": 555, "reason": "р" * 150},
    {"id": 12, "static": None, "discord_id": None, "reason": "нет данных"},
]
CLEAN_TEXTS = [
    None, "", "   ", "одна строка", "  строка 1  \n  строка 2  ", "a\r\nb\rc\x0bd\x0ce\x1cf\x85g h i",
    "\n\nпустые\n\n\nстроки\n\n", "я" * 1100, "конец\n",
]

WARN_DURATIONS = [
    "1 сек", "2 мин", "3 ч", "4 д", "5 н", "1д 12ч", "1д, 12ч", "1 д. 2 ч.", "365 д", "366 д", "52 н", "53 н",
    "0 д", "", "  ", "10", "д", "3 часа 15 минут", "1Д", "2 недели", "1ё", "1 д 1 x", "٣ ч", "1h30m", "90 min",
]
TIMEDELTAS = [0, 1, 59, 60, 600, 3600, 3661, 86399, 86400, 90061, 172800, 604800, 2419200]
WARNINGS = [
    {"id": 1, "user_id": 1488650733023789227, "author_id": 798548965258952765, "reason": "Короткая причина",
     "expires_at": None, "evidence": None},
    {"id": 2, "user_id": 5, "author_id": 6, "reason": "п" * 160, "expires_at": "2026-12-05T12:00:00+03:00",
     "evidence": "https://example.com/" + "x" * 200},
    {"id": 3, "user_id": 7, "author_id": 8, "reason": "р" * 150, "expires_at": "мусор", "evidence": ""},
]

TODAY = date(2026, 12, 2)
BIRTHDAYS = [
    "05.03", "05.03.2004", "5/3/2004", "05-03 2004", "29.02", "29.02.2023", "29.02.2024", "31.04.2000",
    "01.01.2027", "02.12.2026", "03.12.2006", "02.12.2006", "01.01.1900", "01.01.1907", "1.1", "001.01",
    "05.03.04", "", "  05.03.2004  ", "05 03", "٠٥.٠٣.٢٠٠٤", "00.03", "05.13", "abc",
]
ISO_VALUES = ["2004-03-05", "--03-05", "--02-29", "20040305", "2004-0305", "2004-02-30", "", None, "мусор", "--13-01"]
YEARS = [0, 1, 2, 5, 11, 12, 14, 21, 22, 25, 101, 111, 112]
TIMES = ["10:00", "9:05", "9.05", "24:00", "23:59", "7:5", " 07:30 ", "ab", ""]
FACTION_INPUTS = ["ems", " LSPD ", "Не состою", "НЕ СОСТОЮ", "gov ", "unknown", "", None, "Fib"]
CASE_ROWS = [
    {"action": "accepted_to_family", "author_id": 798548965258952765, "created_at": "2026-11-20T12:00:00.000000+03:00",
     "old_value": None, "new_value": "active", "reason": "Принят"},
    {"action": "profile_updated", "author_id": None, "created_at": None, "old_value": "Old Nick", "new_value": "",
     "reason": "r" * 250},
    {"action": "custom_action", "author_id": 5, "created_at": "мусор", "old_value": "left", "new_value": "banned",
     "reason": None},
]
CASE_FILES = [
    {"discord_id": 1488650733023789227, "username": "atario", "global_name": "Atario", "real_name": "Трофим",
     "static": "12345", "in_game_nick": "Atario Shelby", "status": "active"},
    {"discord_id": 798548965258952765, "username": "ёжик_99", "global_name": None, "real_name": None,
     "static": None, "in_game_nick": None, "status": "left"},
    {"discord_id": 111111111111111111, "username": "zed", "global_name": "Zed", "real_name": "Алёна",
     "static": "777", "in_game_nick": "Zed Ford", "status": "banned"},
    {"discord_id": 222222222222222222, "username": None, "global_name": None, "real_name": "Иван",
     "static": "12", "in_game_nick": "ivan.petrov", "status": "rejected"},
    {"discord_id": 333333333333333333, "username": "bob", "global_name": "Bob", "real_name": None,
     "static": "123456", "in_game_nick": "Bob-Smith", "status": "weird"},
]
CASE_NAMES = {798548965258952765: "Ёжик На Сервере", 333333333333333333: "Бобби"}
CASE_QUERIES = ["atario", "ATARIO SHELBY", "трофим", "12345", "@atario", "<@1488650733023789227>",
                "1488650733023789227", "650733", "ежик", "петров", "smith", "zed", "Ё", "", "  ", "123",
                "ivan", "Бобби", "nothing"]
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


GAME_NOWS = [
    datetime(2026, 12, 2, 15, 20, 30, 123456, tzinfo=MSK_TZ),
    datetime(2026, 12, 31, 23, 50, tzinfo=MSK_TZ),
    datetime(2027, 2, 27, 1, 0, tzinfo=MSK_TZ),
]
GAME_TIMES = [
    "17:00", "15:20", "15:21", "  17.30  ", "7:05", "24:00", "23:60", "17:0", "1700", "", None, "завтра",
    "18.11 17:00", "02.12 15:00", "03.12 15:00", "02.01 10:00", "01.01 00:10", "31.12 23:55", "1.1 9:00",
    "18.11.2026 17:00", "18.11.26 17:00", "02.12.2026 16:00", "31.02 10:00", "29.02 10:00", "29.02.2028 10:00",
    "15.13 10:00", "00.12 10:00", "05.01.2027 10:00", "18.11.202 17:00", "18.11.0000 17:00", "18/11 17:00",
    "18.11\t\n 17:00", "١٧:٠٠", "18.11  17.00", "01.03 12:00", "30.01 10:00", "17:00 ", "17:00\n", "T17:00",
]
GAME_EVENTS = [
    {"id": 7, "status": "SCHEDULED", "starts_at": "2026-11-16T17:00:00+03:00", "game_name": "Mafia",
     "author_id": 798548965258952765, "role_id": None, "extra": None, "finished_at": None, "image_url": None},
    {"id": 8, "status": "STARTED", "starts_at": "2026-11-16T17:00:00+03:00", "game_name": "straße ǆ ﬁ " + "x" * 300,
     "author_id": 1, "role_id": 1488650733023789227, "extra": "Паки: https://x" + "y" * 1100,
     "finished_at": None, "image_url": "https://img.example/a.png"},
    {"id": 9, "status": "FINISHED", "starts_at": "2026-11-16T17:00:00+03:00", "game_name": "Dota 2",
     "author_id": 1, "role_id": 2, "extra": "", "finished_at": "2026-11-16T19:00:00.123456+03:00", "image_url": ""},
    {"id": 10, "status": "CANCELLED", "starts_at": "2026-11-16T17:00:00+03:00", "game_name": "x",
     "author_id": 1, "role_id": None, "extra": None, "finished_at": None, "image_url": None},
    {"id": 11, "status": "WEIRD", "starts_at": "2026-11-16T17:00:00+03:00", "game_name": "x",
     "author_id": 1, "role_id": None, "extra": None, "finished_at": None, "image_url": None},
    {"id": 12, "status": "FINISHED", "starts_at": "2026-11-16T17:00:00+03:00", "game_name": "x",
     "author_id": 1, "role_id": None, "extra": None, "finished_at": None, "image_url": None},
]
GAME_PARTICIPANTS = [[], [5, 1488650733023789227], [1488650733023789227 + i for i in range(40)]]
NOTICE_RAWS = [None, "", "[]", "[111, 222]", "[1488650733023789227]", '["123", "abc", 1.5, true, -3, "٣"]',
               "не json", "{}", "5", "[NaN]", '["1e3"]']
CHUNK_TEXTS = [
    "a b c", "", " ", "⛔ **Mafia** отменена. " + " ".join(f"<@{1488650733023789227 + i}>" for i in range(120)),
    "x" * 1950, "a " + "x" * 1898 + " b", "a " + "x" * 1897 + " b", "🎮" * 1000 + " " + "🎮" * 1000,
]
URLS = [None, "", "  https://a.b/c.png  ", "http://x", "ftp://x", "https://a b", "https://", "HTTPS://x", "https:/x"]
BIRTHDAY_TEMPLATES = [
    "🎉 {user}, семья поздравляет тебя с днём рождения! Тебе исполняется {age}.",
    "{name} {name} на {server}: {age}", "{user}{user} $& $1 {unknown}", "",
]


class FakeMember:
    mention = "<@798548965258952765>"
    display_name = "Имя $& $1"


class FakeGuild:
    name = "Shelby $'"


def send_chunks(text):
    import asyncio

    sent = []

    class Channel:
        async def send(self, chunk, **kwargs):
            sent.append(chunk)

            class M:
                id = len(sent)

            return M()

    asyncio.run(Games._send_chunks(None, Channel(), text))
    return sent


def games_fixture():
    return {
        "parse_start": [
            {"now": now.isoformat(), "text": t,
             "result": (lambda r: [r[0].isoformat() if r[0] else None, r[1]])(parse_start(t, now))}
            for now in GAME_NOWS for t in GAME_TIMES
        ],
        "events": [
            {"event": big_to_str(e), "participants": [str(p) for p in ps],
             "embed": embed_view(event_embed(e, ps)),
             "components": components_view(event_components(e, len(ps)))}
            for e in GAME_EVENTS for ps in GAME_PARTICIPANTS
        ],
        "notice_ids": [{"raw": r, "result": [str(i) for i in game_notice_ids(r)]} for r in NOTICE_RAWS],
        "chunks": [{"text": t, "result": send_chunks(t)} for t in CHUNK_TEXTS],
        "valid_url": [{"raw": u, "result": valid_url(u)} for u in URLS],
        "birthday_text": [
            {"template": t, "age": a, "result": render_text(t, FakeMember(), a, FakeGuild())}
            for t in BIRTHDAY_TEMPLATES for a in (None, 21, 0, 112)
        ],
    }


TASK_BASE = {"id": 5, "title": "Купить аптечки", "description": "Описание", "priority": 1, "author_id": 798548965258952765,
             "assignee_role_id": None, "assignee_role_ids": None, "assignee_user_id": None, "status": "OPEN",
             "taken_by": None}
TASK_ROWS = [
    TASK_BASE,
    {**TASK_BASE, "priority": 2, "assignee_user_id": 1488650733023789227, "description": None},
    {**TASK_BASE, "priority": 3, "assignee_role_ids": "[1488650733023789227, 2]", "assignee_role_id": 1488650733023789227,
     "status": "IN_PROGRESS", "taken_by": 7},
    {**TASK_BASE, "assignee_role_id": 9, "status": "DONE", "taken_by": 7, "title": "т" * 300, "description": "о" * 5000},
    {**TASK_BASE, "assignee_role_ids": "не json", "assignee_role_id": 9, "status": "DONE", "taken_by": None},
    {**TASK_BASE, "assignee_role_ids": "[]", "description": ""},
    {**TASK_BASE, "assignee_role_ids": '["11", 12]'},
]
TICKET_BASE = {"id": 3, "title": "Выиграть 3 гонки", "description": "Не выходит", "author_id": 798548965258952765,
               "status": "OPEN", "closed_by": None}
TICKET_ROWS = [
    (TICKET_BASE, None),
    ({**TICKET_BASE, "status": "CLOSED", "closed_by": 7, "description": None}, "attachment://screenshot.png"),
    ({**TICKET_BASE, "status": "CLOSED", "title": "з" * 300, "description": ""}, None),
]
CUTOFF_NOWS = [
    datetime(2026, 12, 2, 0, 0, tzinfo=MSK_TZ), datetime(2026, 12, 2, 23, 59, 59, 999999, tzinfo=MSK_TZ),
    datetime(2026, 12, 1, 21, 30, tzinfo=timezone.utc),
    datetime(2026, 12, 2, 6, 59, 59, 999999, tzinfo=MSK_TZ), datetime(2026, 12, 2, 7, 0, tzinfo=MSK_TZ),
    datetime(2026, 12, 2, 4, 30, tzinfo=timezone.utc), datetime(2027, 1, 1, 3, 0, tzinfo=MSK_TZ),
]
THREADS = [
    {"id": 10, "owner_id": 1, "name": "🆘 Гонки"}, {"id": 11, "owner_id": 2, "name": "🆘 Гонки"},
    {"id": 12, "owner_id": 1, "name": "Гонки"}, {"id": 13, "owner_id": 1, "name": "🆘 Помощь с заданиями БП"},
    {"id": 14, "owner_id": 1, "name": "🆘"},
]


class FakeThread:
    def __init__(self, d):
        self.id, self.owner_id, self.name = d["id"], d["owner_id"], d["name"]


def payload_view(payload):
    return {"embed": embed_view(payload["embed"]),
            "components": big_to_str([c.to_component_dict() for c in payload["components"]])}


def tasks_fixture():
    def rows_view(components):
        return big_to_str([[c.to_component_dict() for c in row.children] for row in components])

    return {
        "tasks": [
            {"row": big_to_str(r), "embed": embed_view(task_embed(r)), "components": rows_view(task_components(r)),
             "role_ids": [str(i) for i in task_role_ids(r)]}
            for r in TASK_ROWS
        ],
        "tasks_panel": payload_view(tasks_panel()),
        "bp_panel": payload_view(bp_panel()),
        "tickets": [
            {"row": big_to_str(r), "image": img, "embed": embed_view(ticket_embed(r, img)),
             "image_out": (ticket_embed(r, img).image.url if img else None),
             "components": big_to_str([c.to_component_dict() for c in ticket_components(r)])}
            for r, img in TICKET_ROWS
        ],
        "cutoff": [{"now": n.isoformat(), "result": reset_cutoff(n).isoformat()} for n in CUTOFF_NOWS],
        "threads": [
            {"thread": t, "panel": panel, "result": is_ticket_thread(FakeThread(t), 1, panel)}
            for t in THREADS for panel in (None, 10, "10", "")
        ],
    }


TR_NOW = datetime(2026, 12, 3, 18, 0, tzinfo=MSK_TZ)
TR_VEHICLES = [
    {"id": 1, "name": "Buffalo STX", "kind": "Авто", "plate": "FAM1", "role_ids": None, "status": "ACTIVE",
     "booking_id": None},
    {"id": 2, "name": "Maverick", "kind": "Вертолёт", "plate": None, "role_ids": "[500, 600]", "status": "ACTIVE",
     "booking_id": None},
    {"id": 3, "name": "Dinghy", "kind": "лодка", "plate": "", "role_ids": "[]", "status": "REPAIR",
     "booking_id": None},
    {"id": 4, "name": "Sanchez", "kind": "Мото", "plate": "M-4", "role_ids": "oops", "status": "ACTIVE",
     "booking_id": 9},
    {"id": 5, "name": "Mule", "kind": "Грузовик", "plate": None, "role_ids": "5", "status": "ACTIVE",
     "booking_id": None},
    {"id": 6, "name": "Luxor", "kind": "самолёт", "plate": None, "role_ids": '["7", 8]', "status": "ACTIVE",
     "booking_id": None},
    {"id": 7, "name": "Без типа", "kind": None, "plate": None, "role_ids": None, "status": "ACTIVE",
     "booking_id": None},
]
TR_BOOKING = {"id": 9, "vehicle_id": 4, "user_id": 798548965258952765, "started_at": "2026-12-03T17:30:00+03:00",
              "ends_at": "2026-12-03T18:45:30.123456+03:00", "vehicle_name": "Sanchez", "vehicle_kind": "Мото"}


class FakeTransportDb:
    def __init__(self, vehicles, bookings, limit):
        self.vehicles, self.bookings, self.limit = vehicles, bookings, limit

    async def list_vehicles(self):
        return self.vehicles

    async def active_bookings(self):
        return self.bookings

    async def get_setting(self, key, default=None):
        return self.limit if key == tr.Setting.TRANSPORT_LIMIT else default


def transport_fixture():
    def panel(vehicles, bookings, limit):
        payload = asyncio.run(tr.panel_payload(FakeTransportDb(vehicles, bookings, limit)))
        return {"limit": limit, "vehicles": big_to_str(vehicles), "bookings": big_to_str(bookings),
                "panel": payload_view(payload)}

    many = [{**TR_VEHICLES[0], "id": i, "name": f"Машина номер {i} " + "x" * 40} for i in range(1, 80)]
    return {
        "durations": [{"minutes": m, "result": tr.duration_label(m)} for m in (1, 30, 59, 60, 90, 120, 150, 180)],
        "kinds": [{"kind": k, "result": tr.kind_emoji(k)} for k in (
            None, "", "Авто", "Вертолёт", "HELI", "лодка", "катер", "Яхта", "мотоцикл", "Байк", "грузовик",
            "Фура", "Самолёт", "джет", "Plane", "лодка-вертолёт", "что-то")],
        "roles": [{"role_ids": v["role_ids"], "result": [str(i) for i in tr.vehicle_roles(v)]} for v in TR_VEHICLES]
        + [{"role_ids": t, "result": [str(i) for i in tr.vehicle_roles({"role_ids": t})]}
           for t in ("[1488650733023789227]", "[true]", "[1.5]", "[\"x\"]", "null", "{}")],
        "extended": [
            {"end": e, "minutes": m, "now": TR_NOW.isoformat(), "result": tr.extended_end(e, m, TR_NOW)}
            for e in ("2026-12-03T18:30:00+03:00", "2026-12-03T20:30:00+03:00", "2026-12-03T17:55:00+03:00",
                      "2026-12-03T19:00:00", "2026-12-03T15:00:00+00:00", "2026-12-03T18:30:00.250000+03:00")
            for m in tr.DURATIONS
        ],
        "ends_after": [{"start": TR_NOW.isoformat(), "minutes": m, "result": tr.ends_after(TR_NOW, m)}
                       for m in tr.DURATIONS],
        "ts": [{"value": v, "style": st, "result": tr.ts(v, st)} for v in (
            "2026-12-03T18:45:30.123456+03:00", "2026-12-03T19:00:00", "2026-12-03T15:00:00+00:00")
            for st in ("t", "R")],
        "lines": [{"vehicle": big_to_str(v), "booking": big_to_str(b), "result": tr.vehicle_line(v, b)}
                  for v in TR_VEHICLES for b in (None, TR_BOOKING)],
        "panels": [
            panel(TR_VEHICLES, [TR_BOOKING], None),
            panel(TR_VEHICLES, [TR_BOOKING], 0),
            panel(TR_VEHICLES[:2], [], 3),
            panel([], [], "2"),
            panel(many, [], "x"),
        ],
        "reminder": big_to_str([c.to_component_dict() for c in tr.reminder_components(42)]),
        "take_buttons": big_to_str([c.to_component_dict() for c in tr.duration_buttons("vehicle:take:", 7)]),
        "ext_buttons": big_to_str([c.to_component_dict() for c in tr.duration_buttons("vehicle:ext:", 9, sign="+")]),
    }


CR_BASE = {"id": 4, "kind": "nick", "status": "PENDING", "user_id": 798548965258952765, "old_value": "Old Nick",
           "new_value": "Atario Shelby", "reason": None, "reviewed_by": None, "review_comment": None}
CR_ROWS = [
    (CR_BASE, "Трофим Иванов"),
    ({**CR_BASE, "old_value": None, "reason": "р" * 1100}, None),
    ({**CR_BASE, "kind": "faction", "old_value": "EMS", "new_value": "LSPD", "reason": "Перевёлся",
      "status": "APPROVED", "reviewed_by": 7}, None),
    ({**CR_BASE, "status": "REJECTED", "reviewed_by": 7, "review_comment": "к" * 1100}, "Имя"),
    ({**CR_BASE, "status": "CANCELLED", "new_value": "Очень Длинный Игровой Ник Персонажа"}, "Константин"),
    ({**CR_BASE, "status": "WEIRD"}, None),
]
DAYS_CASES = [None, "", "мусор", "2026-11-01T10:00:00+03:00", "2026-11-01T10:00:00", "2026-12-02", "2027-01-01T00:00:00+03:00",
              "2026-12-01T12:00:00.123456+03:00"]
DAYS_NOW = datetime(2026, 12, 2, 12, 0, tzinfo=MSK_TZ)
TASKS_LIST = [{"id": i, "title": ("Задача " + "x" * (i * 7)), "priority": 1 + i % 3,
               "status": ["OPEN", "IN_PROGRESS", "WEIRD"][i % 3], "channel_id": (1488650733023789227 + i) if i % 2 else None}
              for i in range(1, 14)]
WHO_ROWS = [{"in_game_nick": "Atario Shelby", "static": "132056"}, {"in_game_nick": None, "static": None},
            {"in_game_nick": "", "static": "5"}, {"in_game_nick": "Nick", "static": ""}]
ROSTER_SETTINGS = [
    None, [], "x", {"leader": 1, "recruits": "2", "fresh": "abc", "unknown": 5, "mains": "1488650733023789227"},
    {"leader": 1, "first_lady": 2, "dep_leaders": 3, "assistant_leaders": 4, "recruits": 5, "trusted": 6, "mains": 7,
     "fresh": 8},
]
ROSTER_MAPPING = {"leader": 1, "first_lady": 2, "dep_leaders": 3, "recruits": 5, "trusted": 6, "mains": 7, "fresh": 8}
ROSTER_MEMBERS = [
    (100, "Bob", {1, 5}), (101, "alice", {5}), (102, "Ёжик", {7}), (103, "Zed", {6, 7}), (104, "ß straße", {8}),
    (105, "Chief", {5, 7}), (106, "Нет ранга", {99}), (107, "Émile", {8}), (108, "emile", {8}), (109, "🎮 Gamer", {8}),
    (110, "ｗide", {8}), (111, "Chief2", {7}),
]
ROSTER_BIG = [(1000 + i, f"Игрок {i:03d}", {8}) for i in range(220)]


class FakeDb:
    def __init__(self, value):
        self.value = value

    async def get_setting(self, key, default=None):
        return self.value if self.value is not None else default


def decision_dm(row, comment):
    import asyncio

    sent = []

    class User:
        async def send(self, embed):
            sent.append(embed)

    class Logger:
        async def log(self, *args, **kwargs):
            pass

    class Bot:
        logger = Logger()

        def get_user(self, _):
            return User()

    cog = ChangeRequests.__new__(ChangeRequests)
    cog.bot = Bot()
    asyncio.run(cog.finish(row, None, comment))
    return embed_view(sent[0])


def item13_fixture():
    import asyncio

    def rows_view(components):
        return big_to_str([[c.to_component_dict() for c in row.children] for row in components])

    return {
        "requests": [
            {"row": big_to_str(r), "real_name": n, "embed": embed_view(request_embed(r, n)),
             "components": rows_view(request_components(r))}
            for r, n in CR_ROWS
        ],
        "change_panel": payload_view(change_panel()),
        "decision_dm": [
            {"row": big_to_str(r), "comment": c, "embed": decision_dm(r, c)}
            for r, _ in CR_ROWS
            if r["status"] in ("APPROVED", "REJECTED")
            for c in (None, "Не подходит")
        ],
        "days_between": [{"start": d, "result": days_between(d, DAYS_NOW)} for d in DAYS_CASES],
        "days_now": DAYS_NOW.isoformat(),
        "plural_days": [{"n": n, "result": plural_days(n)} for n in (0, 1, 2, 5, 11, 12, 21, 22, 25, 101, 111, 112, 1004)],
        "tasks_text": [{"rows": big_to_str(TASKS_LIST[:k]), "result": tasks_text(TASKS_LIST[:k])} for k in (0, 1, 10, 11, 13)],
        "who": [{"row": r, "result": _who(r)} for r in WHO_ROWS],
        "roster_roles": [
            {"value": v, "result": {k: str(i) for k, i in asyncio.run(get_roster_roles(FakeDb(v))).items()}}
            for v in ROSTER_SETTINGS
        ],
        "roster": [
            {"members": [[str(i), n, sorted(str(r) for r in roles)] for i, n, roles in members],
             "mapping": {k: str(v) for k, v in mapping.items()}, "chief": str(chief) if chief else None,
             "limit": limit,
             "pages": roster_pages(roster_sections(members, mapping, chief), limit)}
            for members, mapping, chief, limit in [
                (ROSTER_MEMBERS, ROSTER_MAPPING, 105, 3900),
                (ROSTER_MEMBERS, ROSTER_MAPPING, 111, 3900),
                (ROSTER_MEMBERS, ROSTER_MAPPING, None, 3900),
                (ROSTER_MEMBERS, {"leader": 1}, 105, 3900),
                (ROSTER_MEMBERS, {}, None, 3900),
                (ROSTER_MEMBERS, ROSTER_MAPPING, 105, 120),
                (ROSTER_BIG + ROSTER_MEMBERS, ROSTER_MAPPING, 105, 3900),
                (ROSTER_BIG, {"fresh": 8}, None, 500),
            ]
        ],
    }


APP_BASE = {"id": 9, "discord_id": 798548965258952765, "username": "atario", "status": "pending", "age": 21,
            "birthday": "2004-03-05", "faction": "EMS", "real_name": "Трофим", "static": "132056",
            "in_game_nick": "Atario Shelby", "source": "друг", "claimed_by": None, "accepted_by": None,
            "rejected_by": None, "reject_reason": None}
APP_ROWS = [
    APP_BASE,
    {**APP_BASE, "status": "draft", "age": None, "birthday": "--03-05", "username": None, "faction": None,
     "real_name": "", "static": None, "in_game_nick": None, "source": None},
    {**APP_BASE, "status": "claimed", "claimed_by": 7},
    {**APP_BASE, "status": "accepted", "claimed_by": 7, "accepted_by": 8},
    {**APP_BASE, "status": "accepted", "claimed_by": None, "accepted_by": None, "age": 0},
    {**APP_BASE, "status": "rejected", "claimed_by": 7, "rejected_by": 8, "reject_reason": "п" * 1100},
    {**APP_BASE, "status": "rejected", "rejected_by": None, "reject_reason": ""},
    {**APP_BASE, "status": "cancelled", "claimed_by": 7, "birthday": "мусор"},
    {**APP_BASE, "status": "weird"},
]
PERIOD_NOW = datetime(2026, 12, 2, 15, 30, 45, 123456, tzinfo=MSK_TZ)
PERIOD_CASES = [
    ("all", None, None), ("7", None, None), ("30", None, None), ("90", None, None),
    ("all", "01.11.2026", None), ("all", None, "30.11.2026"), ("7", "01.11.2026", "30.11.2026"),
    ("all", "1.1.2026", "1.1.2026"), ("all", "02.11.2026", "01.11.2026"), ("all", "31.02.2026", None),
    ("all", None, "2026-11-01"), ("all", " 01.11.2026 ", None), ("all", "01.11.26", None), ("all", "٠١.١١.٢٠٢٦", None),
    ("all", "00.11.2026", None), ("all", "01.13.2026", None), ("all", " 1.11.2026", None), ("all", "01.11.0000", None),
    ("all", "29.02.2028", "29.02.2028"), ("all", "", ""),
]
DECISIONS = [
    {"id": 1, "discord_id": 100, "status": "accepted", "accepted_by": 7, "rejected_by": None, "reject_reason": None,
     "updated_at": "2026-11-30T10:00:00+03:00"},
    {"id": 2, "discord_id": 101, "status": "rejected", "accepted_by": None, "rejected_by": 7, "reject_reason": "Мало лет",
     "updated_at": "2026-11-29T10:00:00.5+03:00"},
    {"id": 3, "discord_id": 102, "status": "rejected", "accepted_by": None, "rejected_by": 8, "reject_reason": " мало ЛЕТ ",
     "updated_at": "2026-11-28T23:59:00+03:00"},
    {"id": 4, "discord_id": 103, "status": "rejected", "accepted_by": None, "rejected_by": 8, "reject_reason": None,
     "updated_at": "мусор"},
    {"id": 5, "discord_id": 104, "status": "accepted", "accepted_by": 8, "rejected_by": None, "reject_reason": None,
     "updated_at": "2026-01-01T00:00:00+03:00"},
    {"id": 6, "discord_id": 105, "status": "accepted", "accepted_by": None, "rejected_by": None, "reject_reason": None,
     "updated_at": "2026-01-01T00:00:00+03:00"},
    {"id": 7, "discord_id": 106, "status": "rejected", "accepted_by": None, "rejected_by": 1488650733023789227,
     "reject_reason": "Нет причины " + "x" * 200, "updated_at": "2026-02-01T00:00:00+03:00"},
] + [
    {"id": 10 + i, "discord_id": 200 + i, "status": "rejected", "accepted_by": None, "rejected_by": 9,
     "reject_reason": f"Причина {i % 7}", "updated_at": "2026-10-01T00:00:00+03:00"}
    for i in range(40)
]
COOLDOWN_VALUES = [None, 0, 5, -1, True, 5.0, "5", 525600, 1441]
COOLDOWN_ENDS = [(None, 5), ("", 5), ("2026-12-02T10:00:00+03:00", 0), ("2026-12-02T10:00:00+03:00", 90),
                 ("2026-12-02T10:00:00", 90), ("мусор", 5)]


class FakeRecruiter:
    mention = "<@7>"
    display_name = "Рекрутёр $&"


def item14_fixture():
    import asyncio

    def period(p, a, b):
        since, until, label, error = parse_period(p, a, b, now=PERIOD_NOW)
        return [since.isoformat() if since else None, until.isoformat() if until else None, label, error]

    rows = big_to_str(DECISIONS)
    return {
        "apps": [{"row": big_to_str(a), "embed": embed_view(build_application_embed(a))} for a in APP_ROWS],
        "period_now": PERIOD_NOW.isoformat(),
        "periods": [{"args": list(c), "result": period(*c)} for c in PERIOD_CASES],
        "decisions": rows,
        "summary": [{"user_id": str(x["user_id"]), "accepted": x["accepted"], "rejected": x["rejected"]}
                    for x in summarize(DECISIONS)],
        "reasons": [list(x) for x in reason_counts(DECISIONS)],
        "recruiter_embed": embed_view(recruiter_embed([d for d in DECISIONS if 7 in (d["accepted_by"], d["rejected_by"])],
                                                      FakeRecruiter(), "за всё время")),
        "recruiter_many": embed_view(recruiter_embed(DECISIONS, FakeRecruiter(), "с 01.11.2026")),
        "recruiter_empty": embed_view(recruiter_embed([], FakeRecruiter(), "за 7 дней")),
        "overview": embed_view(overview_embed(DECISIONS, "за 30 дней")),
        "overview_empty": embed_view(overview_embed([], "за всё время")),
        "cooldown_minutes": [{"value": v, "result": asyncio.run(get_cooldown_minutes(FakeDb(v)))} for v in COOLDOWN_VALUES],
        "cooldown_end": [{"at": a, "minutes": m, "result": (lambda e: e.isoformat() if e else None)(cooldown_end(a, m))}
                         for a, m in COOLDOWN_ENDS],
        "format_minutes": [{"n": n, "result": format_minutes(n)} for n in (0, -5, 1, 59, 60, 61, 1440, 1441, 1500, 525600)],
    }


FIELD_CASES = [
    ("dm_on_submit", True), ("dm_on_submit", 0), ("dm_on_submit", 2.5), ("dm_on_submit", " Да "), ("dm_on_submit", "off"),
    ("dm_on_submit", "может"), ("dm_on_submit", None),
    ("report_channel_id", None), ("report_channel_id", ""), ("report_channel_id", 0), ("report_channel_id", False),
    ("report_channel_id", 1488650733023789227), ("report_channel_id", " 123 "), ("report_channel_id", "abc"),
    ("report_channel_id", True), ("report_channel_id", "٣"),
    ("submit_cooldown_sec", "5"), ("submit_cooldown_sec", " 3600 "), ("submit_cooldown_sec", "3601"), ("submit_cooldown_sec", -1),
    ("submit_cooldown_sec", "1_0"), ("submit_cooldown_sec", "+7"), ("submit_cooldown_sec", "5.0"), ("submit_cooldown_sec", True),
    ("submit_cooldown_sec", "٥"), ("submit_cooldown_sec", ""),
    ("color_pending", 0xE67E22), ("color_pending", "#57F287"), ("color_pending", "0xed4245"), ("color_pending", "##abcdef"),
    ("color_pending", "12345"), ("color_pending", 16777216), ("color_pending", True), ("color_pending", "0XABCDEF"),
    ("timezone", "Europe/Moscow"), ("timezone", " UTC "), ("timezone", "Mars/Olympus"), ("timezone", ""),
    ("group_by", "memberId"), ("group_by", " staticId "), ("group_by", "x"),
    ("number_locale", "ru-RU"), ("number_locale", "none"),
    ("static_id_label", "  Статик  "), ("static_id_label", ""), ("static_id_label", "с" * 46),
    ("static_id_pattern", ""), ("static_id_pattern", "\\d{4,6}"), ("static_id_pattern", "("),
    ("payout_line_template", "{staticId};{amount}"), ("payout_line_template", "{staticId};{bad};{oops}"),
    ("payout_file_name_pattern", "{dd}-{MM}.txt"), ("payout_file_name_pattern", "{x}.txt"),
    ("panel_description", "  строка 1\n строка 2  "), ("panel_description", "x" * 2001), ("panel_description", None),
    ("payout_file_header", None), ("payout_file_header", 123),
]
NUMBERS = [0, 1, 1000, 1234567, -1234567, 1.5, 1234.5678, 0.0004, 0.0005, 2.675, 1e21, -0.5, 12345.1, 1.25]
LOCALES = ["en-US", "ru-RU", "de-DE", "none", "zz"]
QTY_TEXTS = ["1", " 2,5 ", "1 000", "1_000", "abc", "", "-1", "0", "inf", "nan", "1e3", ".5", "5.", "1,2,3", "0x10", "١"]
QTY_OPTIONS = [
    {"pricing": "FIXED", "unit": None, "allow_fractional": 0, "alt_unit_label": None, "alt_unit_factor": None,
     "min_quantity": None, "max_quantity": None},
    {"pricing": "PER_UNIT", "unit": "кг", "allow_fractional": 1, "alt_unit_label": "г", "alt_unit_factor": 0.001,
     "min_quantity": 0.5, "max_quantity": 1000000.0},
    {"pricing": "PER_UNIT", "unit": None, "allow_fractional": 0, "alt_unit_label": None, "alt_unit_factor": None,
     "min_quantity": 2.0, "max_quantity": 10.0},
]
QTY_INPUTS = [("3", None), ("1.5", None), (None, "1500"), ("", "  "), ("2", "300"), ("11", None), ("1", None),
              (None, None), ("0.3333333333", None), ("1e7", None)]
TOTALS = [(100, 1.0), (3, 0.5), (5, 0.5), (1, 2.5), (100, 0.015), (7, 1.0000005), (199, 0.335), (1000000, 1.234567),
          (0, 5.0), (3, 1e-07), (12, 0.125)]
STATICS = ["132056", "  132 056  ", "", "abc", "12345678"]
LINKS = [None, "", "  https://i.imgur.com/a.png  ", "http://x", "http://xyz", "ftp://x.png", "https://a b.png",
         "https://" + "x" * 501, "HTTPS://abc"]
PERIOD_ARGS = [("day", None, None, "Europe/Moscow"), ("week", None, None, "Europe/Moscow"), ("month", None, None, "UTC"),
               ("all", None, None, "UTC"), (None, "01.11.2026", "30.11.2026", "Europe/Moscow"),
               (None, "01.11.2026", "01.11.2026", "Asia/Yekaterinburg"), (None, " 1.3.2026", None, "Europe/Berlin"),
               (None, "29.03.2026", "29.03.2026", "Europe/Berlin"), (None, "25.10.2026", None, "America/New_York")]
PAYOUT_ROWS = [
    {"static_id": "111", "member_id": 1488650733023789227, "total_amount": 100, "category_name": "Рыбалка"},
    {"static_id": "222", "member_id": 2, "total_amount": 50, "category_name": "Охота"},
    {"static_id": "111", "member_id": 1488650733023789227, "total_amount": 25, "category_name": "Охота"},
    {"static_id": "333", "member_id": 2, "total_amount": 5, "category_name": "Охота"},
]
REPORT = {"id": 17, "category_name": "Рыбалка", "option_name": "Карп", "member_id": 798548965258952765,
          "static_id": "132056", "unit": "кг", "quantity": 2.5, "total_amount": 12500, "image_url": None,
          "reject_reason": None, "status": "PENDING"}
PANEL_CATEGORIES = [{"id": i, "name": f"Категория {i}", "emoji": "🎣" if i % 2 else None, "options_count": i % 4}
                    for i in range(1, 27)]
HUB_INTS = [("", 0), ("5", None), (" 12 ", None), ("-1", None), ("abc", None), ("", None), ("1_0", None)]
HUB_FLOATS = ["", " 0,5 ", "abc", "1e3", "inf"]
HUB_BOUNDS = ["", "1-100", "5-", "-100", "1 - 100", "100", "1--5", "a-b", "0,5-2,5"]


def item16_fixture():
    def parse(name, raw):
        try:
            return {"ok": True, "value": big_to_str(cdomain.parse_field(name, raw))}
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}

    def finite(value):
        import math

        if isinstance(value, float) and not math.isfinite(value):
            return repr(value)
        if isinstance(value, tuple | list):
            return [finite(v) for v in value]
        return value

    def attempt(fn, *args, **kwargs):
        try:
            return {"ok": True, "value": big_to_str(finite(fn(*args, **kwargs)))}
        except cdomain.ContractError as exc:
            return {"ok": False, "error": exc.message}
        except ValueError as exc:
            return {"ok": False, "error": "ValueError " + str(exc)}

    s_default = cdomain.DEFAULTS
    settings_variants = [
        s_default,
        cdomain.replace(s_default, currency_position="suffix", currency_symbol="₽", number_locale="ru-RU"),
        cdomain.replace(s_default, screenshot_required=False, allow_screenshot_link=False, static_id_label="Ваш ID"),
        cdomain.replace(s_default, screenshot_required=False),
        cdomain.replace(s_default, allow_screenshot_link=False),
    ]
    when = datetime(2026, 12, 2, 21, 5, 9, tzinfo=timezone.utc)
    return {
        "fields": [{"name": n, "raw": big_to_str(r), "result": parse(n, r)} for n, r in FIELD_CASES],
        "settings_raw": [
            {"raw": raw, "result": big_to_str(cdomain.settings_from_raw(raw).to_dict())}
            for raw in (None, [], {"top_size": "7", "dm_on_submit": "нет", "color_pending": "#000001", "unknown": 1,
                                   "report_channel_id": "1488650733023789227", "top_size_bad": 1}, {"top_size": 99})
        ],
        "describe": [
            {"name": n, "value": big_to_str(v), "result": cdomain.describe_value(n, v)}
            for n, v in [("dm_on_submit", True), ("dm_on_submit", False), ("report_channel_id", 5),
                         ("report_channel_id", None), ("color_pending", 255), ("static_id_pattern", ""), ("top_size", 10)]
        ],
        "numbers": [
            {"value": v, "locale": loc, "number": cdomain.format_number(v, cdomain.replace(s_default, number_locale=loc)),
             "money_prefix": cdomain.format_money(v, cdomain.replace(s_default, number_locale=loc)),
             "money_suffix": cdomain.format_money(v, cdomain.replace(s_default, number_locale=loc, currency_position="suffix", currency_symbol=""))}
            for v in NUMBERS for loc in LOCALES
        ],
        "quantity_text": [{"q": q, "unit": u, "result": cdomain.format_quantity(q, u, s_default)}
                          for q, u in [(2.5, "кг"), (3, None), (1000, " ")]],
        "price_text": [{"option": {"price": 1500, "pricing": p, "unit": u}, "result": cdomain.option_price_text({"price": 1500, "pricing": p, "unit": u}, s_default)}
                       for p, u in [("FIXED", None), ("PER_UNIT", "кг"), ("PER_UNIT", None)]],
        "parse_quantity": [{"text": t, "result": attempt(cdomain.parse_quantity, t)} for t in QTY_TEXTS],
        "resolve_quantity": [
            {"option": o, "qty": q, "alt": a, "result": attempt(cdomain.resolve_quantity, o, q, a)}
            for o in QTY_OPTIONS for q, a in QTY_INPUTS
        ],
        "totals": [{"price": p, "quantity": q, "result": cdomain.total_amount(p, q)} for p, q in TOTALS],
        "statics": [
            {"raw": r, "pattern": pat, "result": attempt(cdomain.validate_static, r, cdomain.replace(s_default, static_id_pattern=pat))}
            for r in STATICS for pat in (None, "\\d{4,6}")
        ],
        "links": [{"raw": r, "result": attempt(cdomain.validate_link, r)} for r in LINKS],
        "period_now": DAYS_NOW.isoformat(),
        "periods": [
            {"args": list(a), "result": attempt(cdomain.period_bounds, a[0], a[1], a[2], cdomain.zone(a[3]), now=DAYS_NOW)}
            for a in PERIOD_ARGS
        ] + [{"args": [None, "31.02.2026", None, "UTC"], "result": attempt(cdomain.period_bounds, None, "31.02.2026", None, cdomain.zone("UTC"), now=DAYS_NOW)}],
        "payout_when": when.isoformat(),
        "payout_files": [
            {"group_by": g, "header": h, "template": t, "pattern": p, "tz": tz,
             "result": (lambda f: {"name": f.name, "content": f.content, "total": f.total, "lines": len(f.lines)})(
                 build_payout_file(PAYOUT_ROWS, when=when.astimezone(cdomain.zone(tz)), group_by=g, header=h,
                                   line_template=t, name_pattern=p, multi_category_comment="Массовая"))}
            for g, h, t, p, tz in [
                ("staticId", "staticId;amount;comment", "{staticId};{amount};{comment}", "{dd}.{MM}.{yy}-{HH}.{mm}.txt", "Europe/Moscow"),
                ("memberId", "", "{memberId} {count} {amount} {unknown}", "pay/{yyyy}:{ss}?.txt", "Asia/Yekaterinburg"),
                ("staticId", "h", "{staticId}", "   ", "UTC"),
            ]
        ] + [{"group_by": "staticId", "header": "h", "template": "x", "pattern": "x", "tz": "UTC", "empty": True,
              "result": (lambda f: {"name": f.name, "content": f.content, "total": f.total, "lines": len(f.lines)})(
                  build_payout_file([], when=when, group_by="staticId", header="h", line_template="x", name_pattern="x",
                                    multi_category_comment="m"))}],
        "report_embeds": [
            {"report": big_to_str(r), "image": img, "embed": embed_view(report_embed(r, s_default, img))}
            for r, img in [(REPORT, None), ({**REPORT, "unit": None, "image_url": "https://x/y.png"}, None),
                           ({**REPORT, "category_name": "к" * 300}, "attachment://a.png")]
        ],
        "report_buttons": [
            {"pending": p, "stored": st, "buttons": big_to_str([b.to_component_dict() for b in report_buttons(17, pending=p, has_stored_image=st)])}
            for p in (True, False) for st in (True, False)
        ],
        "panels": [
            {"variant": i, "count": n, "embed": embed_view(panel_message(sv, PANEL_CATEGORIES[:n])[0]),
             "rows": components_view(panel_message(sv, PANEL_CATEGORIES[:n])[1])}
            for i, sv in enumerate(settings_variants) for n in (1, 4, 5, 24, 26)
        ],
        "hub_ints": [{"raw": r, "default": d, "result": attempt(hub_int, r, "Позиция", default=d)} for r, d in HUB_INTS],
        "hub_floats": [{"raw": r, "result": attempt(hub_float, r, "Множитель")} for r in HUB_FLOATS],
        "hub_bounds": [{"raw": r, "result": attempt(hub_bounds, r)} for r in HUB_BOUNDS],
    }


def tempvoice_fixture():
    async def build():
        return TempVoicePanel().to_components()

    import asyncio

    allow, deny = owner_overwrite().pair()
    return {
        "embed": embed_view(tv_panel_embed(798548965258952765)),
        "components": big_to_str([row["components"] for row in asyncio.run(build())]),
        "owner_allow": str(allow.value),
        "owner_deny": str(deny.value),
    }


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


def birthday_case(text):
    birthday, error = parse_birthday(text, TODAY)
    return {
        "text": text,
        "iso": to_iso(birthday) if birthday else None,
        "error": error,
        "age": age_on(birthday, TODAY) if birthday else None,
    }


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
        "parse_warn_duration": [
            {"text": t, "ms": None if (d := parse_warn_duration(t)) is None else int(d.total_seconds() * 1000)}
            for t in WARN_DURATIONS
        ],
        "warn_format_duration": [
            {"seconds": s, "result": warn_format_duration(timedelta(seconds=s))} for s in TIMEDELTAS
        ],
        "timedelta_str": [{"seconds": s, "result": str(timedelta(seconds=s))} for s in TIMEDELTAS],
        "warnings": [big_to_str(w) for w in WARNINGS],
        "warning_lines": [warning_line(w) for w in WARNINGS],
        "warning_pages": {
            "empty": warning_pages([]),
            "many": warning_pages([{**WARNINGS[1], "id": i} for i in range(1, 40)]),
        },
        "blacklist": {
            "entries": [big_to_str(e) for e in BL_ENTRIES],
            "who": [entry_who(e) for e in BL_ENTRIES],
            "line": [entry_line(e, True) for e in BL_ENTRIES],
            "line_numbered": [entry_line(e, False, n) for n, e in enumerate(BL_ENTRIES, 1)],
            "pages_empty": list_pages([], True),
            "pages_many": list_pages([{**BL_ENTRIES[1], "id": i} for i in range(1, 30)], True),
            "pages_no_reason": list_pages(BL_ENTRIES, False),
        },
        "clean_text": [{"text": t, "result": clean_text(t, 1000)} for t in CLEAN_TEXTS],
        "emojis": [
            {"raw": e, "str": str(p) if (p := parse_emoji(e)) else None, "key": emoji_key(e)} for e in EMOJIS
        ],
        "rr": {
            "panel": RR_PANEL,
            "items": [big_to_str(i) for i in RR_ITEMS],
            "embed_buttons": embed_view(panel_embed(RR_PANEL, RR_ITEMS)),
            "embed_reactions": embed_view(panel_embed({**RR_PANEL, "mode": "REACTIONS", "description": None}, RR_ITEMS)),
            "embed_empty": embed_view(panel_embed(RR_PANEL, [])),
            "components": components_view(panel_components(RR_PANEL, RR_ITEMS)),
        },
        "suggestions": [
            {
                "row": big_to_str(s),
                "embed": embed_view(suggestion_embed(s, 3, 1)),
                "components": components_view(suggestion_components(s, 3, 1)),
            }
            for s in SUGGESTIONS
        ],
        "tempvoice": tempvoice_fixture(),
        "games": games_fixture(),
        "tasks": tasks_fixture(),
        "transport": transport_fixture(),
        "item13": item13_fixture(),
        "item14": item14_fixture(),
        "item16": item16_fixture(),
        "backup_keys": [
            {"at": d.isoformat(), "key": backup_key(d)}
            for d in (datetime(2026, 11, 18, 5, 0, tzinfo=MSK_TZ), datetime(2026, 12, 31, 21, 30, 5, 999999, tzinfo=timezone.utc))
        ],
        "today": TODAY.isoformat(),
        "parse_birthday": [birthday_case(t) for t in BIRTHDAYS],
        "from_iso": [
            {"value": v, "iso": to_iso(d) if (d := from_iso(v)) else None, "formatted": format_birthday(v)}
            for v in ISO_VALUES
        ],
        "years": [{"n": n, "result": years(n)} for n in YEARS],
        "parse_time": [{"text": t, "result": parse_time(t)} for t in TIMES],
        "normalize_faction": [{"text": t, "result": normalize_faction(t)} for t in FACTION_INPUTS],
        "case_history_line": [{"row": big_to_str(r), "result": case_history_line(r)} for r in CASE_ROWS],
        "case_files": {
            "rows": [big_to_str(r) for r in CASE_FILES],
            "names": {str(k): v for k, v in CASE_NAMES.items()},
            "sorted": [str(r["discord_id"]) for r in sort_rows(CASE_FILES, CASE_NAMES)],
            "display": [display_name(r, CASE_NAMES.get(r["discord_id"])) for r in CASE_FILES],
            "description": [option_description(r) for r in CASE_FILES],
            "search": [
                {"query": q, "result": [str(r["discord_id"]) for r in search_rows(CASE_FILES, q, CASE_NAMES)]}
                for q in CASE_QUERIES
            ],
        },
        "format_duration": [{"seconds": s, "result": format_duration(s)} for s in SECONDS],
    }
    # ensure_ascii: в образцах есть одиночные суррогаты, их нельзя записать в UTF-8.
    json.dump(out, sys.stdout, ensure_ascii=True, indent=1)


if __name__ == "__main__":
    main()
