# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # The same version as people.py, as later ones use trendline-core, like this app.
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@dc7a5f3d080b1e0b2305dd7b7ea01211e50e2201",
# ]
# ///
"""Save what the terminal app shows made-up people as they use day types and breaks.

uv run --locked --script scripts/plan.py

Each person logs every day, and opens the app on some of them. There they accept targets,
change day types, dates or breaks, or work out a past week. This saves what the terminal
app shows when they open it, and again after each thing they do.
"""

import datetime as dt
import json
import random
import re
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from macros import without_fibre
from people import KCAL_PER_KG, PHASES, START, Person, profile, written
from trendline.entries import BodyFat, Food, WeighIn
from trendline.planning import remove_type, set_break, set_type
from trendline.profile import WEEKDAYS
from trendline.report import why
from trendline.store import Store
from trendline.summary import macros, span
from trendline.targets import Week, macro_weight, week_extras, week_of
from trendline.week import (
    BreakDue,
    BreakPlanned,
    OnBreak,
    ThisWeek,
    break_news,
    calories_on,
    missing_for,
    past_week,
    this_week,
    weight_basis,
)

FILE = Path(__file__).parent.parent / "tests" / "plan.json"
ABOUT = (
    "Made-up people, and what trendline 0.5.1 shows them as they use day types, breaks "
    "and past weeks, if it takes fibre off their carbs. Nobody real is in here. "
    "scripts/plan.py writes this, so don't edit it."
)

Action = dict[str, Any]


def accept() -> Action:
    return {"do": "accept"}


def aim(goal: str, rate: float | None, floor: int) -> Action:
    return {"do": "aim", "goal": goal, "rate": rate, "floor_kcal": floor}


def day_type(name: str, extra: int, *weekdays: str) -> Action:
    return {
        "do": "set type",
        "name": name,
        "extra_kcal": extra,
        "weekdays": [WEEKDAYS.index(day) for day in weekdays],
    }


def no_type(name: str) -> Action:
    return {"do": "remove type", "name": name}


def change(day: int, name: str | None) -> Action:
    """Nothing puts it back to the usual one. An empty name is a day with no type."""
    return {"do": "change day", "date": on(day), "type": name}


def rest(first: int, last: int, was: int | None = None) -> Action:
    old = None if was is None else on(was)
    return {"do": "set break", "first": on(first), "last": on(last), "was": old}


def no_rest(first: int) -> Action:
    return {"do": "remove break", "first": on(first)}


def past(start: int, *, saves: bool = True) -> Action:
    return {"do": "past week", "start": on(start), "saves": saves}


def date_of(number: int) -> dt.date:
    return START + dt.timedelta(days=number)


def on(number: int) -> str:
    return str(date_of(number))


def weekly(first: int, last: int) -> dict[int, list[Action]]:
    return {day: [accept()] for day in range(first, last + 1, 7)}


@dataclass
class Planner:
    name: str
    aim: tuple[str, float | None, int]
    # What they do on each day they open the app.
    visits: dict[int, list[Action]]
    kg: float = 88
    tdee: float = 2600
    guess: int | None = None
    # What they eat before they have a target.
    eats: int = 2200
    unit: str = "kg"
    # What their macros come from, if anything.
    goal_kg: float | None = None
    dexa: dict[int, float] = field(default_factory=dict)
    # Days they don't log.
    unfed: tuple[int, ...] = ()
    unweighed: tuple[int, ...] = ()
    # The least they log of it in a day.
    fibre: float | None = None


PLANNERS = [
    Planner(
        "eats more on training days, then changes and removes them partway through weeks",
        ("lose", 0.5, 1500),
        {
            28: [day_type("Boxing", 350, "mon", "wed", "fri"), accept()],
            30: [day_type("Boxing", 500, "mon", "wed", "fri"), accept()],
            32: [day_type("Long run", 275, "sun", "fri"), accept()],
            34: [],
            35: [accept()],
            38: [no_type("Boxing"), accept()],
            40: [no_type("Long run")],
            # They haven't accepted that one, so it's about to be a week out of date.
            45: [day_type("Swim", 400, "tue", "thu")],
            46: [accept()],
        },
        goal_kg=70,
    ),
    Planner(
        "changes single dates",
        ("lose", 0.5, 1500),
        {
            28: [
                day_type("Boxing", 420, "tue", "sat"),
                day_type("Rest", 0),
                accept(),
            ],
            # One that's today, one that's to come, and one that's gone.
            29: [change(29, "Rest"), accept()],
            31: [change(32, "Boxing"), change(37, "Boxing"), accept()],
            32: [change(28, "Boxing"), change(28, None)],
            33: [change(33, ""), accept(), change(33, None), accept()],
            35: [accept()],
            37: [change(38, "Boxing"), no_type("Boxing"), accept()],
        },
        unit="lb",
        dexa={20: 31},
    ),
    Planner(
        "reaches their floor on plain days",
        ("lose", 0.75, 1900),
        {
            28: [day_type("Boxing", 600, "mon", "wed", "fri"), accept()],
            31: [aim("lose", 0.75, 1750), accept()],
            # Every day has something extra.
            35: [
                day_type("Walk", 150, "tue", "thu", "sat", "sun"),
                accept(),
            ],
            37: [change(39, ""), accept()],
            # Without a target from this week, a plain day would be under the floor.
            44: [day_type("Walk", 900, "tue", "thu", "sat")],
        },
        kg=97,
        tdee=2350,
        goal_kg=82,
    ),
    Planner(
        "has too few calories for carbs on plain days",
        ("lose", 1, 1200),
        {
            28: [day_type("Match", 1100, "sat", "sun"), accept()],
            32: [change(32, "Match"), accept()],
        },
        kg=125,
        tdee=2300,
        eats=1500,
        dexa={20: 18},
    ),
    Planner(
        "plans a break that starts and ends partway through weeks",
        ("lose", 0.5, 1500),
        {
            28: [accept(), rest(45, 54)],
            35: [accept()],
            42: [accept()],
            44: [],
            45: [accept()],
            51: [],
            52: [accept()],
            54: [],
            55: [accept()],
            62: [day_type("Boxing", 300, "wed"), accept()],
            # This one starts in a week that they never accept anything in.
            66: [rest(70, 83)],
            78: [accept()],
            80: [rest(70, 79, was=70), accept()],
        },
        goal_kg=71,
        guess=2500,
    ),
    Planner(
        "adds breaks late, moves one and removes another",
        ("lose", 0.25, 1500),
        {
            **weekly(28, 49),
            # It's over, so the weeks they've accepted stay as they are.
            51: [rest(38, 47)],
            # It started three days ago.
            59: [accept(), rest(56, 65), accept()],
            60: [rest(57, 68, was=56)],
            62: [no_rest(57), accept()],
            70: [no_rest(38), accept()],
        },
    ),
    Planner(
        "goes months without a break",
        ("lose", 0.25, 1500),
        {
            **weekly(28, 77),
            83: [],
            84: [accept()],
            91: [accept()],
            111: [accept()],
            # It's overdue from here.
            112: [],
            118: [accept(), rest(119, 132)],
            119: [accept()],
            133: [accept()],
            139: [],
            140: [rest(161, 174)],
            161: [accept()],
        },
        kg=104,
        tdee=2900,
        eats=2600,
    ),
    Planner(
        "had a break long ago, then stops losing for a while",
        ("lose", 0.25, 1500),
        {
            28: [rest(3, 9), accept()],
            94: [accept()],
            101: [aim("stay", None, 1500), accept()],
            108: [aim("lose", 0.5, 1500), accept()],
            129: [aim("gain", 0.25, 1500), accept()],
        },
        kg=93,
        tdee=2750,
        eats=2550,
    ),
    Planner(
        "works out past weeks between others, and before them all",
        ("lose", 0.5, 1500),
        {
            28: [accept()],
            35: [accept()],
            70: [
                # These have gaps on both sides, on one, and then on neither.
                past(49, saves=False),
                past(49),
                past(56),
                past(42),
            ],
            72: [
                # The one they're on starts later, but it's the last one before that.
                accept(),
                past(63),
                aim("lose", 0.25, 1500),
                past(65),
                accept(),
            ],
            90: [past(29), past(83), past(80), accept(), past(90), past(88)],
        },
        goal_kg=70,
        dexa={60: 33, 86: 24},
    ),
    Planner(
        "works out past weeks with day types, breaks and days they didn't log",
        ("lose", 0.5, 1500),
        {
            40: [accept()],
            75: [
                day_type("Boxing", 380, "mon", "thu"),
                change(54, "Boxing"),
                rest(57, 66),
                past(26),
                past(27),
                past(39),
                past(50),
                past(57),
                past(62),
                past(67),
                past(68),
                past(75),
            ],
            103: [past(96), past(97)],
            110: [past(103), accept()],
        },
        unit="lb",
        goal_kg=68,
        unfed=(4, 11, 70),
        unweighed=(38, 39, 102, 103),
    ),
    Planner(
        "works out past weeks while gaining, with a first guess",
        ("gain", 0.25, 1500),
        {
            30: [past(29), past(28)],
            60: [past(40), past(33), past(47), accept(), past(54)],
            64: [past(61)],
        },
        kg=63,
        tdee=2250,
        eats=2350,
        guess=2300,
    ),
    Planner(
        "adds a day type on the last day of a week",
        ("lose", 0.5, 1500),
        {
            28: [accept()],
            34: [day_type("Long run", 300, "sun"), accept()],
            35: [accept()],
        },
    ),
    Planner(
        "logs fibre, and eats more on training days",
        ("lose", 0.5, 1500),
        {
            28: [day_type("Boxing", 450, "mon", "thu"), accept()],
            30: [change(32, "Boxing"), accept()],
            35: [accept()],
            38: [past(30)],
        },
        goal_kg=70,
        fibre=41,
    ),
]


def grams(found: ThisWeek, week: Week) -> dict[str, Any] | None:
    per_kg = macro_weight(*weight_basis(found, week))
    if not per_kg:
        return None

    def carbs(kcal: float) -> list[float]:
        return without_fibre(macros(found.profile, kcal, per_kg).carbs, found, week)

    whole = macros(found.profile, week.kcal, per_kg)
    each = [carbs(day.kcal) for day in week.ahead]
    return {
        "protein": span(*whole.protein),
        "fat": f"{whole.fat:.0f}",
        # One number for the week, or one for each day that's left.
        "carbs": [span(*ends) for ends in each]
        if week.varies
        else span(*carbs(week.kcal)),
        "without_carbs": any(0 in ends for ends in each),
    }


def about(found: ThisWeek, week: Week) -> dict[str, Any]:
    return {
        **written(week),
        "types": [day.type for day in week.days],
        "varies": week.varies,
        "goal": next(goal for goal, phase in PHASES.items() if phase == week.phase),
        "macros": grams(found, week),
    }


def news(found: ThisWeek) -> dict[str, Any] | None:
    match break_news(found):
        case OnBreak(last):
            return {"is": "on", "last": str(last)}
        case BreakPlanned(first, last):
            return {"is": "planned", "first": str(first), "last": str(last)}
        case BreakDue(weeks, overdue):
            return {"is": "due", "weeks": weeks, "overdue": overdue}
    return None


def changes(found: ThisWeek) -> dict[str, Any] | None:
    """How far the target moved, and why."""
    if not found.before or not found.week:
        return None
    return {
        "by": found.week.kcal - found.before.kcal,
        "why": why(found.before, found.week, found.records.breaks),
    }


def seen(store: Store, today: dt.date) -> dict[str, Any]:
    """What Home and Plan show."""
    records = store.read()
    found = this_week(records, today)
    usual = records.profile.usual_week
    start = today
    if given := week_of(today, records.given):
        start -= dt.timedelta(days=(today - given).days % 7)
    over = [each.last for each in records.breaks if each.last < today]
    return {
        "accepted": about(found, found.saved) if found.saved else None,
        "offer": about(found, found.offer) if found.offer else None,
        "changes": changes(found),
        "week": [
            {
                "date": str(day),
                "type": name,
                "usual": usual.get(WEEKDAYS[day.weekday()], ""),
                "kcal": calories_on(day, records),
            }
            for day, name, _ in week_extras(records.profile, start, records.changed)
        ],
        "break": news(found),
        "weeks_since": (today - max(over)).days // 7 if over else None,
    }


def work_out(store: Store, start: dt.date, saves: bool) -> dict[str, Any]:
    records = store.read()
    if gaps := missing_for(records, start):
        return {
            "unfed": re.findall(r"food on (\S+)", " ".join(gaps)),
            "unweighed": "weigh-in" in gaps[-1],
        }
    found = past_week(records, start)
    if not (week := found.offer):
        raise ValueError(f"there's nothing for {start}")
    if saves:
        store.save_target(week)
    kept = store.targets() if saves else records.given
    return {
        "week": about(found, week),
        "gone": [
            str(day) for day in records.given if kept.get(day) != records.given[day]
        ],
    }


def act(store: Store, today: dt.date, action: Action) -> dict[str, Any]:
    """Do it, and give anything it says."""
    day = dt.date.fromisoformat
    match action["do"]:
        case "accept":
            offer = this_week(store.read(), today).offer
            if offer is None:
                raise ValueError(f"there's nothing to accept on {today}")
            store.save_target(offer)
        case "aim":
            update = {
                "phase": PHASES[action["goal"]],
                "rate": action["rate"],
                "calorie_floor": action["floor_kcal"],
            }
            store.save_profile(store.profile().model_copy(update=update))
        case "set type":
            weekdays = [WEEKDAYS[n] for n in action["weekdays"]]
            set_type(store, action["name"], action["extra_kcal"], weekdays)
        case "remove type":
            remove_type(store, action["name"])
        case "change day":
            store.change_day(day(action["date"]), action["type"])
        case "set break":
            was = action["was"] and day(action["was"])
            set_break(store, day(action["first"]), day(action["last"]), was)
        case "remove break":
            store.remove_break(day(action["first"]))
        case "past week":
            return {"says": work_out(store, day(action["start"]), action["saves"])}
    return {}


def live(person: Planner, seed: int, folder: Path) -> list[dict[str, Any]]:
    chance = random.Random(seed)
    kg, ate = person.kg, None
    logged: dict[int, dict[str, Any]] = {}
    visits = []
    goal, rate, floor = person.aim
    start = Person(person.name, person.kg, person.tdee, {0: person.aim}, person.guess)
    settings = profile(start, 0).model_copy(
        update={"weight_unit": person.unit, "goal_weight_kg": person.goal_kg}
    )

    def log(number: int, **amounts: Any) -> None:
        empty = {"date": on(number), "weight_kg": None, "kcal": None}
        logged.setdefault(number, empty).update(amounts)

    with Store(folder) as store:
        store.save_profile(settings)
        for number in range(max(person.visits) + 1):
            today = date_of(number)
            weighed = round(kg + chance.gauss(0, 0.4) * bool(number), 1)
            if number not in person.unweighed:
                store.save(WeighIn(date=today, weight_kg=weighed))
                log(number, weight_kg=weighed)
            if percent := person.dexa.get(number):
                fat = {"method": "dexa", "device": "", "low": percent, "high": percent}
                store.save(BodyFat(date=today, **fat))
                log(number, body_fat=[fat])
            if ate is not None and number - 1 not in person.unfed:
                fibre = {"fibre_g": person.fibre + number % 6} if person.fibre else {}
                day = today - dt.timedelta(days=1)
                store.save(Food(date=day, kcal=ate, **fibre))
                log(number - 1, kcal=ate, **fibre)

            if number in person.visits:
                visit = {"day": number, "days": list(logged.values())}
                visit["seen"] = seen(store, today)
                visit["actions"] = []
                for action in person.visits[number]:
                    says = act(store, today, action)
                    visit["actions"].append(action | says | {"seen": seen(store, today)})
                visits.append(visit)
                # Yesterday's calories are added to what's there.
                logged = {n: day for n, day in logged.items() if n == number}

            eats = calories_on(today, store.read()) or person.eats
            ate = round(eats + chance.gauss(0, 150))
            kg += (ate - person.tdee) / KCAL_PER_KG
    return visits


def main() -> None:
    people = []
    for seed, person in enumerate(PLANNERS):
        with TemporaryDirectory() as folder:
            visits = live(person, seed, Path(folder))
        goal, rate, floor = person.aim
        people.append(
            {
                "name": person.name,
                "unit": person.unit,
                "guess_kcal": person.guess,
                "goal_kg": person.goal_kg,
                "aim": {"goal": goal, "rate": rate, "floor_kcal": floor},
                "visits": visits,
            }
        )
    text = json.dumps({"about": ABOUT, "people": people})
    for name in ('{"name": ', '{"day"', '{"do"'):
        text = text.replace(name, f"\n{name}")
    FILE.write_text(text + "\n")


if __name__ == "__main__":
    main()
