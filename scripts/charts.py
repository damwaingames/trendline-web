# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # The same version as people.py, as later ones use trendline-core, like this app.
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@dc7a5f3d080b1e0b2305dd7b7ea01211e50e2201",
# ]
# ///
"""Save what the terminal app's charts, and parts of its Home, show made-up people.

uv run --locked --script scripts/charts.py

Each person logs some days, accepting targets if they want them, then opens the app. This
saves every chart over every time that the app can show, and the parts of Home's report
that people can choose to have on this app's main screen.
"""

import datetime as dt
import json
import random
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from itertools import groupby
from math import floor
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from body import ALL, one, scale
from macros import for_web, written
from people import KCAL_PER_KG, PHASES, START
from people import Person as Guesser
from people import profile as with_guess
from people import written as week_written
from trendline.charts import TIMES, food_summary
from trendline.entries import BodyFat, Food, Measurements, WeighIn
from trendline.page import months_away
from trendline.planning import set_break, set_type
from trendline.profile import WEEKDAYS, Profile
from trendline.report import missing_days, rate, rests
from trendline.stats import TITLES, Bars, Lines, Stat, days_to, read_stats
from trendline.store import Store
from trendline.week import ThisWeek, calories_on, per_kg_by_week, this_week

FILE = Path(__file__).parent.parent / "tests" / "charts.json"
ABOUT = (
    "Made-up people, and what the charts and Home in trendline 0.5.1 show them if it goes "
    "by a DEXA, then a scale, then an estimate. Nobody real is in here. "
    "scripts/charts.py writes this, so don't edit it."
)
# Home has the first three, and Charts has the rest.
DAYS = {"1 week": 7, "2 weeks": 14, "4 weeks": 28}
MONTHS = {
    "last month": "1 month",
    "last 3 months": "3 months",
    "last 6 months": "6 months",
    "last year": "1 year",
    "everything": "Everything",
}
# How many decimals this app shows. Anything else has none.
PLACES = {"weight": 1, "body_fat": 1, "bmi": 1, "waist_to_hip": 2, "waist_to_height": 2}
PLACES |= dict.fromkeys(ALL, 1)
GOALS = {phase: goal for goal, phase in PHASES.items()}
NEVER = 9999


def always(_: int) -> bool:
    return True


def no(_: int) -> bool:
    return False


@dataclass
class Person:
    name: str
    # The day they open the app.
    today: int
    # Any of the terminal app's settings, by the day they change.
    settings: dict[int, dict[str, Any]] = field(default_factory=dict)
    guess: int | None = None
    kg: float = 84
    tdee: float = 2500
    # What they eat without a target.
    eats: int = 2150
    weighs: Callable[[int], bool] = always
    feeds: Callable[[int], bool] = always
    # Whether they log macros and fibre with a day's calories.
    details: Callable[[int], bool] = no
    # The first day that they accept a target, and how long it is until each one after.
    accepts: int = NEVER
    every: int = 7
    mistyped: dict[int, float] = field(default_factory=dict)
    readings: list[tuple[int, str, str, float, float]] = field(default_factory=list)
    lengths: dict[int, dict[str, float]] = field(default_factory=dict)
    breaks: list[tuple[int, int]] = field(default_factory=list)
    # A name, its extra calories, its weekdays, and the day they set it.
    types: list[tuple[str, int, list[int], int]] = field(default_factory=list)
    changed: dict[int, str] = field(default_factory=dict)
    supervised: int | None = None


CUT = {"phase": "cutting", "rate": 0.5, "calorie_floor": 1500}
MACROS = {"goal_weight_kg": 70, "protein": (1.6, 2.2), "fibre": 30}


def day_of(number: int) -> dt.date:
    return START + dt.timedelta(days=number)


def number_of(day: dt.date) -> int:
    return (day - START).days


def counts(today: dt.date, first: dt.date) -> dict[str, int]:
    """How many days each time covers."""
    months = {
        MONTHS[name]: (today - months_away(today, -back)).days if back else NEVER
        for name, back in TIMES.items()
    }
    return DAYS | months | {"Everything": (today - first).days + 1}


# The last day of a month that the ones 1 and 3 months before are shorter than.
EDGE = number_of(dt.date(2027, 5, 31))


def edges() -> list[int]:
    """The first day that each time shows, and the day before it."""
    found = counts(day_of(EDGE), day_of(0))
    firsts = [EDGE - count + 1 for name, count in found.items() if name != "Everything"]
    return sorted({day - by for day in firsts for by in (0, 1)} | {0, EDGE})


def tape(days: Iterable[int], *names: str) -> dict[int, dict[str, float]]:
    """Each of these on each day, going slowly down."""
    return {
        day: {name: round(60 + 9.3 * n - by * 0.35, 1) for n, name in enumerate(names)}
        for by, day in enumerate(days)
    }


PEOPLE = [
    Person("hasn't logged anything", 3, weighs=no, feeds=no),
    Person(
        "has one day of everything",
        1,
        {0: {"height_cm": 170} | MACROS},
        weighs=lambda day: day == 1,
        feeds=lambda day: day == 0,
        details=always,
        lengths=tape([1], *ALL),
        readings=[one(1, "eye", 28, 33)],
    ),
    Person(
        "only logs food",
        40,
        weighs=no,
        feeds=lambda day: day % 9 != 4,
        details=lambda day: day % 2 == 0,
    ),
    Person(
        "has gaps in everything",
        150,
        {0: CUT | MACROS | {"height_cm": 172}},
        weighs=lambda day: not 40 <= day < 75 and day % 5 not in (1, 3) and day < 147,
        feeds=lambda day: not 50 <= day < 68 and day % 6 != 2 and day != 149,
        details=lambda day: day % 4 != 1,
        accepts=28,
        lengths=tape([3, 34, 90, 93, 146], "waist_cm", "hip_cm", "left_calf_cm")
        | tape([50, 120], "neck_cm"),
        readings=[one(60, "dexa", 32.5)],
    ),
    Person(
        "has years of data, in lb and inches",
        745,
        {
            0: CUT | MACROS | {"height_cm": 165},
            200: {"phase": "maintenance"},
            290: {"phase": "bulking", "rate": 0.25},
            400: {"phase": "cutting", "rate": 0.4},
        },
        guess=2500,
        kg=96,
        tdee=2550,
        weighs=lambda day: day % 11 != 5,
        feeds=lambda day: day % 13 != 7,
        details=lambda day: day > 675 and day % 3 != 0,
        accepts=0,
        # Someone who doesn't open it every week.
        every=10,
        breaks=[(95, 108), (500, 513), (730, 758)],
        lengths=tape(range(10, 745, 30), "waist_cm", "hip_cm") | tape([400, 680], *ALL),
        readings=[one(15, "eye", 36, 42), one(350, "dexa", 34)],
        mistyped={440: 60, 739: -9},
    ),
    Person(
        "has had breaks, and is on one",
        120,
        {0: CUT | {"goal_bmi": 24, "height_cm": 168}},
        guess=2450,
        details=lambda day: day > 80,
        accepts=0,
        breaks=[(20, 26), (92, 93), (114, 127), (140, 150)],
    ),
    Person(
        "changes targets, day types and dates partway through weeks",
        90,
        {
            0: CUT | MACROS,
            31: {"rate": 0.8},
            45: {"calorie_floor": 1900},
            61: {"phase": "maintenance"},
            73: {"phase": "bulking", "rate": 0.3},
        },
        guess=2600,
        details=always,
        accepts=0,
        every=1,
        types=[
            ("Boxing", 300, [0, 2, 4], 12),
            ("Boxing", 550, [0, 4], 38),
            ("Walk", 120, [5, 6], 52),
        ],
        changed={40: "Boxing", 66: "", 82: "Boxing"},
    ),
    Person(
        "hasn't accepted a target for weeks, and has changed their day types since",
        80,
        {0: CUT | MACROS},
        guess=2500,
        details=always,
        accepts=0,
        # They accept one on day 50, and none after it.
        every=50,
        types=[("Swim", 400, [1, 3], 3), ("Swim", 250, [1, 2], 66)],
    ),
    Person(
        "has weigh-ins set aside, some a long way out",
        60,
        {0: CUT},
        mistyped={18: 9, 30: -8.5, 41: -45, 52: 80, 58: 7.5},
    ),
    Person(
        "is on a medically supervised diet",
        50,
        {0: {"height_cm": 174}},
        kg=118,
        tdee=2900,
        eats=810,
        details=always,
        lengths=tape([5, 35, 48], "waist_cm", "hip_cm"),
        readings=[one(5, "dexa", 46)],
        breaks=[(30, 36)],
        supervised=800,
    ),
    Person(
        "has only a scale",
        50,
        {0: CUT | {"scale": "Bathroom"}},
        accepts=30,
        details=always,
        # Two scales, then a week and a half without, then a day at a time.
        readings=[
            *scale("Old one", 4, 20, 40, 39),
            *scale("Bathroom", 21, 30, 34, 33.4),
            (42, "scale", "Bathroom", 33.1, 33.1),
            (47, "scale", "Bathroom", 32.6, 32.6),
        ],
    ),
    Person(
        "hasn't used their scale for a week",
        40,
        {0: {"scale": "Bathroom"}},
        readings=[*scale("Bathroom", 21, 33, 34, 33.4)],
    ),
    Person(
        "has a scale, then a DEXA, then an estimate that's a range",
        90,
        {0: CUT | {"scale": "Gym", "lean_loss": (10, 30)}},
        accepts=28,
        weighs=lambda day: day >= 5,
        readings=[
            *scale("Gym", 0, 80, 41, 36),
            one(40, "dexa", 35.5),
            one(75, "eye", 29, 34),
        ],
    ),
    Person(
        "had a DEXA after their last weigh-in",
        60,
        weighs=lambda day: day < 55,
        readings=[one(58, "dexa", 31)],
    ),
    Person(
        "doesn't use their scale's body fat",
        20,
        {0: {"scale": "Gym", "scale_body_fat": False}},
        readings=[*scale("Gym", 0, 20, 41, 40)],
    ),
    Person(
        "logs on the edges of every time",
        EDGE,
        {0: {"height_cm": 171}},
        weighs=lambda day: day in edges() and day != EDGE,
        feeds=lambda day: day + 1 in edges(),
        details=always,
        lengths=tape(edges()[:-1], "waist_cm"),
    ),
    *(
        Person(
            f"last logged anything {ago} days ago",
            120,
            {0: {"height_cm": 171}},
            weighs=lambda day, last=120 - ago: day <= last,
            feeds=lambda day, last=120 - ago: day <= last,
            details=lambda day, last=120 - ago: day > last - 9,
            lengths=tape([20, 120 - ago], "waist_cm", "hip_cm"),
            readings=[one(20, "eye", 30, 34)],
        )
        # Just inside a week, just outside, and the same for 3 months.
        for ago in (6, 7, 88, 89)
    ),
    Person(
        "has estimates in between using their scale",
        60,
        {0: {"scale": "Gym"}},
        readings=[
            one(2, "eye", 30),
            *scale("Gym", 8, 20, 37, 36.4),
            one(34, "eye", 30),
            *scale("Gym", 50, 59, 35, 34.8),
            one(60, "eye", 30),
        ],
    ),
    Person(
        "has had two DEXAs, and logged the same estimate again and again",
        100,
        readings=[
            *(one(day, "eye", 35) for day in range(0, 100, 14)),
            one(20, "dexa", 32),
            one(60, "dexa", 30.5),
        ],
    ),
    Person(
        "stopped using their scale, and has an estimate that's a range",
        50,
        {0: {"scale": "Gym"}},
        readings=[*scale("Gym", 5, 30, 37, 36), one(10, "eye", 28, 33)],
    ),
]


def rounded(values: Iterable[float | None], places: int) -> list[float | None]:
    return [
        value if value is None else float(f"{value:.{places}f}") for value in values
    ]


def short(values: list[Any]) -> list[Any] | dict[str, Any]:
    """Only the days that have something, by how many days ago they are, if that's few."""
    known = {
        str(len(values) - 1 - n): value
        for n, value in enumerate(values)
        if value is not None and value != []
    }
    return known if len(known) < len(values) / 3 else values


def runs(targets: list[Any]) -> list[Any]:
    """Each target, after how many days in a row had it."""
    return [[len([*same]), ends] for ends, same in groupby(targets)]


def graph(name: str, stat: Stat) -> dict[str, Any]:
    """Every number on it."""
    places = PLACES.get(name, 0)
    match stat.graph:
        case Lines() as lines:
            found: dict[str, Any] = {"points": rounded(lines.points, places)}
            if any(dot is not None for dot in (*lines.dots, *lines.aside)):
                found["dots"] = rounded(lines.dots, places)
            if any(dot is not None for dot in lines.aside):
                found["aside"] = rounded(lines.aside, places)
            if lines.ranges:
                found["ranges"] = [ends and rounded(ends, 0) for ends in lines.ranges]
            return found
        case Bars() as bars:
            return {
                # Grams keep what was logged.
                "values": rounded(bars.values, 0 if name == "kcal" else 1),
                "targets": [rounded(ends, 0) for ends in bars.targets],
            }
    return {}


def charts(found: ThisWeek, first: dt.date) -> dict[str, Any]:
    today = found.day
    times = {
        time: (count, read_stats(found, count, all_daily=True))
        for time, count in counts(today, first).items()
    }
    seen = {}
    for name in TITLES:
        each = {}
        for time, (_, stats) in times.items():
            stat = stats[name]
            each[time] = {
                "value": stat.value,
                "note": next(iter(stat.notes), ""),
                "needs": stat.needs,
            }
            if isinstance(stat.graph, Bars):
                each[time]["summary"] = food_summary(stat.graph)
        everything = graph(name, times["Everything"][1][name])
        # The shorter ones have the end of the longest, or there's nothing to check.
        for time, (_, stats) in times.items():
            for part, values in graph(name, stats[name]).items():
                longest = everything.get(part)
                count = min(len(values), len(longest or []))
                if longest is None or longest[-count:] != values[-count:]:
                    if part in ("dots", "aside") and not longest:
                        continue
                    raise ValueError(f"{name} has other {part} over {time}")
        if everything.get("dots") == everything.get("points"):
            everything.pop("points", None)
        about = each.pop("Everything")
        seen[name] = {
            "everything": about,
            # Only the ones that say something else.
            "times": {time: said for time, said in each.items() if said != about},
        } | {
            part: runs(values) if part == "targets" else short(values)
            for part, values in everything.items()
        }
    return seen


def report(found: ThisWeek) -> dict[str, Any]:
    return {
        "rate": rate(found),
        "breaks": rests(found),
        "missing": missing_days(found.records, found.day)[1:],
    }


def calendar(store: Store) -> dict[str, Any]:
    profile, records = store.profile(), store.read()
    return {
        "day_types": [
            {"name": name, "extra_kcal": round(extra)}
            for name, extra in profile.day_types.items()
        ],
        "usual_week": [profile.usual_week.get(day, "") for day in WEEKDAYS],
        "changed": [
            {"date": str(day), "type": name}
            for day, name in sorted(records.changed.items())
        ],
        "breaks": [
            {"first": str(rest.first), "last": str(rest.last)}
            for rest in records.breaks
        ],
        "turned_down": None,
    }


def weeks(found: ThisWeek) -> list[dict[str, Any]]:
    """What they've accepted, the way the web app saves it, with its macros."""
    per_kg, profile = per_kg_by_week(found), found.records.profile
    saved = []
    for start, week in sorted(found.records.given.items()):
        about = week_written(week) | {
            "goal": GOALS[week.phase],
            "floor_kcal": floor(week.floor or 1500),
            "now": {
                "date": str(week.now.date),
                "trend_kg": round(week.now.weight_kg, 3),
            },
        }
        about["change_kg"] = round(about["change_kg"], 3)
        if any(day.type for day in week.days):
            about["types"] = [day.type for day in week.days]
        if week.phase != "maintenance":
            about["rate"] = week.rate
        if kg := per_kg[start]:
            low, high = profile.protein
            about["macros"] = {
                "kg": kg,
                "protein": {"low": low, "high": high},
                "fat_floor": profile.fat_floor,
                "lean": None,
            }
        if profile.fibre:
            about["fibre_g"] = profile.fibre
        saved.append(about)
    return saved


def start_with(person: Person) -> Profile:
    if person.guess is None:
        return Profile()
    guesser = Guesser(
        person.name, person.kg, person.tdee, {0: ("stay", None, 1500)}, person.guess
    )
    return with_guess(guesser, 0)


def live(person: Person, seed: int, folder: Path) -> dict[str, Any]:
    chance = random.Random(seed)
    logged: dict[int, dict[str, Any]] = {}
    kg, due = person.kg, person.accepts
    unit = (
        {"weight_unit": "lb", "measurement_unit": "in"} if "lb" in person.name else {}
    )

    with Store(folder) as store:
        profile = start_with(person)
        # Only the height, or the guess wouldn't be what it is.
        keep = {"height_cm": profile.height_cm} if person.guess else {}
        for first, last in person.breaks:
            set_break(store, day_of(first), day_of(last), None)
        for number in range(person.today + 1):
            today = day_of(number)
            if number in person.settings or number == 0:
                changes = person.settings.get(number, {}) | keep | unit
                old = store.profile() if number else profile
                store.save_profile(Profile.model_validate(old.model_dump() | changes))
            for name, extra, weekdays, day in person.types:
                if day == number:
                    set_type(store, name, extra, [WEEKDAYS[n] for n in weekdays])
            if number in person.changed:
                store.change_day(today, person.changed[number])

            day = logged.setdefault(number, {})
            noise = chance.gauss(0, 0.4) if number else 0
            if person.weighs(number):
                weighed = round(kg + noise + person.mistyped.get(number, 0), 1)
                # The first one is what the guess is for.
                store.save(WeighIn(date=today, weight_kg=weighed))
                day["weight_kg"] = weighed
            if number >= due:
                offer = this_week(store.read(), today).offer
                if offer:
                    store.save_target(offer)
                if offer or person.every > 1:
                    due = number + person.every if number < 735 else NEVER

            given = calories_on(today, store.read()) if person.accepts < NEVER else None
            ate = round((given or person.eats) + chance.gauss(0, 170))
            kg += (ate - person.tdee) / KCAL_PER_KG
            # Today isn't over.
            if number < person.today and person.feeds(number):
                food: dict[str, Any] = {"kcal": ate}
                if person.details(number):
                    food |= {
                        "protein_g": round(chance.gauss(118, 14), 1),
                        "fat_g": round(chance.gauss(66, 12), 1),
                        "carbs_g": round(ate / 9.5 + chance.gauss(0, 20), 1),
                        "fibre_g": round(chance.gauss(26, 5), 1),
                    }
                store.save(Food(date=today, **food))
                day |= food
        for number, method, device, low, high in person.readings:
            fat = {"method": method, "device": device, "low": low, "high": high}
            store.save(BodyFat(date=day_of(number), **fat))
            logged.setdefault(number, {}).setdefault("body_fat", []).append(fat)
        for number, lengths in person.lengths.items():
            store.save(Measurements(date=day_of(number), **lengths))
            logged.setdefault(number, {}).update(lengths)

        records, today = store.read(), day_of(person.today)
        found = this_week(records, today)
        now = records.profile
        plan: dict[str, Any] = {
            "kind": "own",
            "goal": GOALS.get(now.phase, "stay"),
            "floor_kcal": floor(now.calorie_floor or 1500),
        }
        if plan["goal"] != "stay":
            plan["rate"] = now.rate
        if person.supervised:
            plan = {"kind": "supervised", "kcal": person.supervised}
        return {
            "name": person.name,
            "day": person.today,
            "settings": {
                **for_web(now),
                "unit": now.weight_unit,
                "length_unit": now.measurement_unit,
                "guess_kcal": person.guess,
                "plan": plan,
            },
            "days": written(logged),
            "weeks": weeks(found),
            "calendar": calendar(store),
            "report": report(found),
            # Food stops at the day before.
            "starts": {
                time: str(days_to(today, count)[0])
                for time, count in counts(today, records.first_day or today).items()
            },
            "charts": charts(found, records.first_day or today),
        }


def main() -> None:
    people = []
    for seed, person in enumerate(PEOPLE):
        with TemporaryDirectory() as folder:
            people.append(live(person, seed, Path(folder)))
    text = json.dumps({"about": ABOUT, "people": people}, separators=(",", ":"))
    marks = ['{"name":', '{"date":', '"weeks":', '"report":']
    for mark in [*marks, *(f'"{name}":{{"everything"' for name in TITLES)]:
        text = text.replace(mark, f"\n{mark}")
    FILE.write_text(text + "\n")


if __name__ == "__main__":
    main()
