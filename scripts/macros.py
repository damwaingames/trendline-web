# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # The same version as people.py, as later ones use trendline-core, like this app.
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@dc7a5f3d080b1e0b2305dd7b7ea01211e50e2201",
# ]
# ///
"""Save the macros and goals that the terminal app shows made-up people.

uv run --locked --script scripts/macros.py

Each person logs four weeks, then opens the app a few times. Between those, they log
more or change their settings.
"""

import datetime as dt
import json
import random
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from statistics import fmean
from tempfile import TemporaryDirectory
from typing import Any

from people import PHASES, START
from trendline.entries import BodyFat, Entry, Food, WeighIn
from trendline.profile import KG_PER, Profile
from trendline.stats import read_stats
from trendline.store import Store
from trendline.summary import span
from trendline.targets import Week, macro_weight, macros
from trendline.week import ThisWeek, this_week, weight_basis

FILE = Path(__file__).parent.parent / "tests" / "macros.json"
ABOUT = (
    "The macros and goals trendline 0.5.1 shows made-up people, if it takes fibre off "
    "their carbs, and goes by a DEXA, then a scale, then an estimate. Nobody real is in "
    "here. "
    "scripts/macros.py writes this, so don't edit it."
)
HISTORY = 28


def without_fibre(
    carbs: Iterable[float], found: ThisWeek, week: Week, style: str = "UK/EU"
) -> list[float]:
    """What's left of a week's carbs, which 0.5.1 doesn't work out."""
    if style == "US":
        return [*carbs]
    logged = [
        food.fibre_g
        for food in found.records.food
        if food.fibre_g is not None and food.date < week.since
    ]
    if len(logged) < 7:
        return [grams / 1.05 for grams in carbs]
    fibre = max(fmean(logged[-28:]), found.profile.fibre or 0)
    return [max(0, grams - fibre / 2) for grams in carbs]


@dataclass
class Visit:
    """What they do on a day, then what they see."""

    day: int
    # Any of the terminal app's settings that change.
    settings: dict[str, Any] = field(default_factory=dict)
    # Each has the day it's for, the method, the scale, and both ends.
    readings: list[tuple[int, str, str, float, float]] = field(default_factory=list)
    weighs: bool = True
    # Whether they accept a new target, or use new macros for a week they've accepted.
    accepts: bool = True
    # How their food labels count carbs, if that changes.
    carb_style: str | None = None


@dataclass
class Person:
    name: str
    visits: list[Visit]
    kg: float = 84
    loses: float = 0.07
    eats: int = 2050
    # The goal, rate and floor.
    aim: tuple[str, float | None, int] = ("lose", 0.5, 1500)
    unit: str = "kg"
    # What they log of it, by day.
    fibre: dict[int, float] = field(default_factory=dict)


def later(*visits: Visit) -> list[Visit]:
    """The rest of that week and the start of the next one."""
    return [*visits, Visit(31), Visit(35), Visit(36)]


PEOPLE = [
    Person(
        "has a DEXA, and hasn't changed any settings",
        later(Visit(28, readings=[(10, "dexa", "", 31.4, 31.4)])),
    ),
    Person("only wants calories", later(Visit(28))),
    Person(
        "has a goal weight and no body fat, in lb",
        later(Visit(28, {"goal_weight_kg": 150 * KG_PER["lb"]})),
        unit="lb",
    ),
    Person(
        "has a goal BMI and a height",
        later(Visit(28, {"goal_bmi": 23.5, "height_cm": 171.5})),
    ),
    Person(
        "has a goal BMI and no height, then adds one",
        [Visit(28, {"goal_bmi": 24}), Visit(30, {"height_cm": 168}), Visit(35)],
    ),
    Person(
        "has every goal, and an estimate from weeks ago",
        later(
            Visit(
                28,
                {
                    "goal_weight_kg": 72,
                    "goal_bmi": 24,
                    "height_cm": 170,
                    "goal_body_fat": (20, 25),
                    "lean_loss": (10, 35),
                    "protein": (1.4, 2),
                    "fat_floor": 0.8,
                    "fibre": 30,
                },
                [(3, "eye", "", 28, 33)],
            )
        ),
        loses=0.12,
    ),
    Person(
        "has a goal body fat, and nothing to work it out from",
        later(Visit(28, {"goal_body_fat": (24, 24)})),
    ),
    Person(
        "uses a scale most days, after changing to a new one",
        [
            Visit(
                28,
                {"scale": "Gym, athlete", "goal_weight_kg": 70},
                [
                    *((day, "scale", "Bathroom", 36, 36) for day in range(15, 24)),
                    (24, "scale", "Gym, athlete", 30.1, 30.1),
                    (26, "scale", "Gym, athlete", 29.7, 29.7),
                    (27, "scale", "Gym, athlete", 30.4, 30.4),
                ],
            ),
            # Their targets don't move with it until the next week.
            Visit(28, readings=[(28, "scale", "Gym, athlete", 28.2, 28.2)]),
            Visit(31, readings=[(31, "scale", "Gym, athlete", 29.9, 29.9)]),
            Visit(35),
        ],
    ),
    Person(
        "hasn't used their scale for over a week",
        later(
            Visit(28, {"goal_weight_kg": 71}, [(21, "scale", "", 30, 30)]),
        ),
    ),
    Person(
        "turns off their scale, then turns it back on",
        [
            Visit(
                28,
                {"scale_body_fat": False, "goal_weight_kg": 70.25},
                [(27, "scale", "", 32.5, 32.5)],
            ),
            Visit(30, {"scale_body_fat": True}),
            Visit(35),
        ],
    ),
    Person(
        "has gone past every goal",
        later(
            Visit(
                28,
                {
                    "goal_weight_kg": 90,
                    "goal_bmi": 33,
                    "height_cm": 165,
                    "goal_body_fat": (38, 42),
                },
                [(20, "dexa", "", 30, 30)],
            )
        ),
    ),
    Person(
        "has too few calories for the protein and fat",
        later(
            Visit(
                28,
                {"protein": (2.6, 3), "fat_floor": 1.4},
                [(20, "dexa", "", 22, 22)],
            )
        ),
        kg=101,
        eats=1300,
        aim=("lose", 1, 1200),
    ),
    Person(
        "has too few calories for the top of their protein range",
        later(
            Visit(
                28,
                {"protein": (1.6, 3.4), "fat_floor": 0.9},
                [(20, "eye", "", 26, 30)],
            )
        ),
        kg=92,
        eats=1500,
        aim=("lose", 0.75, 1200),
    ),
    Person(
        "had a DEXA before their first weigh-in",
        later(Visit(28, readings=[(-40, "dexa", "", 34, 34)])),
    ),
    Person(
        "has a goal body fat they'd never reach",
        later(
            Visit(
                28,
                {"goal_body_fat": (75, 80), "goal_weight_kg": 80},
                [(20, "dexa", "", 30, 30)],
            )
        ),
        aim=("gain", 0.25, 1500),
        loses=-0.03,
        eats=2700,
    ),
    Person(
        "has a DEXA and an estimate from the same day",
        later(
            Visit(28, readings=[(20, "eye", "", 25, 27), (20, "dexa", "", 31, 31)]),
        ),
    ),
    Person(
        "has a newer estimate than their DEXA, and a scale",
        later(
            Visit(
                28,
                readings=[
                    (12, "dexa", "", 31, 31),
                    (19, "eye", "", 26.5, 29),
                    (27, "scale", "", 38, 38),
                ],
            )
        ),
        aim=("stay", None, 1500),
        loses=0,
        eats=2500,
    ),
    Person(
        # 65 kg at 1.7 g is halfway between two whole numbers.
        "has grams that are halfway between two numbers",
        later(Visit(28, {"goal_weight_kg": 65, "protein": (1.7, 2.1)})),
    ),
    Person("only aims for fibre", later(Visit(28, {"fibre": 32.5}))),
    Person(
        "has a DEXA partway through a week, then changes every setting",
        [
            Visit(28, {"goal_weight_kg": 70}),
            Visit(30, readings=[(29, "dexa", "", 29.3, 29.3)], accepts=False),
            Visit(31),
            Visit(
                32,
                {
                    "protein": (2, 2.2),
                    "fat_floor": 0.7,
                    "fibre": 28,
                    "lean_loss": (20, 40),
                    "goal_weight_kg": 68,
                    "goal_body_fat": (22, 22),
                },
                accepts=False,
            ),
            Visit(35, accepts=False),
            Visit(36),
        ],
        loses=0.1,
    ),
    Person(
        "starts with a scale partway through a week",
        [
            Visit(28),
            Visit(30, readings=[(30, "scale", "", 33, 33)]),
            Visit(32, readings=[(32, "scale", "", 31, 31)]),
            Visit(35),
        ],
    ),
    Person(
        "accepts a week before weighing themselves that day",
        [
            Visit(28, {"goal_body_fat": (24, 27)}, [(5, "dexa", "", 33, 33)]),
            Visit(35, weighs=False),
            Visit(35, accepts=False),
            Visit(38, accepts=False),
        ],
        loses=0.15,
    ),
    Person(
        "has logged fibre on 6 days, and more once the week has started",
        later(Visit(28, {"goal_weight_kg": 70, "fibre": 60})),
        fibre=dict.fromkeys([3, 9, 20, 21, 26, 27, 28, 29, 30], 44),
    ),
    Person(
        "has logged fibre on 7 days, one of them 0, with gaps between them",
        [
            Visit(28, {"goal_weight_kg": 70}),
            # By now they've logged more, but not before this week's targets.
            Visit(31, {"protein": (2, 2)}),
            Visit(35),
            Visit(36),
        ],
        fibre={2: 38, 8: 0, 9: 51.5, 15: 44, 22: 61, 23: 47, 27: 33, 28: 400, 30: 0},
    ),
    Person(
        "has logged fibre on more than 28 days",
        later(Visit(28, {"goal_weight_kg": 70})),
        # The first ones are too long ago to count.
        fibre={day: 190 if day < 0 else 24 + day % 7 for day in range(-9, 36)},
    ),
    Person(
        "eats less fibre than their least, then lowers it",
        [
            Visit(28, {"goal_weight_kg": 70, "fibre": 38}),
            Visit(30, {"fibre": 12}),
            Visit(35),
        ],
        fibre={day: 17 + day % 3 for day in range(5, 36)},
    ),
    Person(
        "has labels that count fibre as carbs, then ones that don't",
        [
            Visit(28, {"goal_weight_kg": 70, "fibre": 30}, carb_style="US"),
            Visit(31, carb_style="UK/EU"),
            Visit(35),
            Visit(37, carb_style="US"),
        ],
        fibre={day: 40 + day % 5 for day in range(36)},
    ),
    Person(
        "has too few calories for fibre at the top of their protein range",
        later(Visit(28, {"goal_weight_kg": 90, "protein": (1.6, 1.75)})),
        fibre={day: 58 + day % 4 for day in range(36)},
        kg=101,
        eats=1480,
        aim=("lose", 1, 1200),
    ),
    Person(
        "has too few calories for any carbs with their fibre",
        later(Visit(28, {"goal_weight_kg": 90, "fibre": 90})),
        fibre={day: 130 + day % 4 for day in range(36)},
        kg=101,
        eats=1300,
        aim=("lose", 1, 1200),
    ),
    Person(
        "has an old estimate, and starts with a scale partway through a week",
        [
            Visit(28, readings=[(4, "eye", "", 36, 40)]),
            Visit(30, readings=[(30, "scale", "", 33, 33)]),
            Visit(32, readings=[(32, "scale", "", 31, 31)]),
            Visit(35),
        ],
    ),
    Person(
        "has a newer estimate than their scale, turns the scale off, then has a DEXA",
        [
            Visit(
                28,
                {"goal_body_fat": (24, 26)},
                [(25, "scale", "", 35, 35), (27, "eye", "", 28, 31)],
            ),
            Visit(30, {"scale_body_fat": False}),
            Visit(32, readings=[(29, "dexa", "", 33, 33), (32, "eye", "", 28, 31)]),
            Visit(35),
        ],
        loses=0.12,
    ),
    Person(
        "stops using their scale for over a week, and has an estimate",
        [
            Visit(28, readings=[(3, "eye", "", 30, 30), (27, "scale", "", 36, 36)]),
            Visit(35),
        ],
    ),
]


def day_of(number: int) -> dt.date:
    return START + dt.timedelta(days=number)


def seen(found: ThisWeek, week: Week, style: str) -> dict[str, Any]:
    """Each number as it's written there."""
    lean, aims = weight_basis(found, week)
    unit = KG_PER[found.profile.weight_unit]
    per_kg = macro_weight(lean, aims)
    (fibre,) = read_stats(found, 7)["fibre_g"].notes
    shown: dict[str, Any] = {
        "fibre": fibre.removeprefix("target ") or None,
        "macros": None,
        "basis": None,
    }
    if per_kg:
        grams = macros(found.profile, week.kcal, per_kg)
        carbs = without_fibre(grams.carbs, found, week, style)
        shown["macros"] = {
            "protein": span(*grams.protein),
            "fat": f"{grams.fat:.0f}",
            "carbs": span(*carbs),
            "without_carbs": [not left for left in carbs],
            # Whether it's only fibre that takes the last of them, at either end.
            "fibre_takes_all": any(
                had and not left for had, left in zip(grams.carbs, carbs, strict=True)
            ),
        }
        shown["basis"] = {
            "method": lean.reading.method if lean else "goal weight",
            "device": lean.reading.device if lean else "",
            "day": str(lean.reading.date) if lean else None,
            "kg": f"{per_kg / unit:.1f}",
            "range": span(lean.low / unit, lean.high / unit, 1) if lean else None,
            "early": bool(lean) and lean.reading.date < found.history[0].date,
        }
    return shown | {
        "goals": [
            {
                "kind": goal.kind,
                "milestone": goal.milestone,
                "weight": span(goal.low / unit, goal.high / unit, 1),
            }
            for goal in aims
        ]
    }


def for_web(profile: Profile) -> dict[str, Any]:
    """The same settings, the way the web app saves them."""

    def both(ends: tuple[float, float] | None) -> dict[str, float] | None:
        return ends and {"low": ends[0], "high": ends[1]}

    return {
        "height_cm": profile.height_cm,
        "goals": {
            "weight_kg": profile.goal_weight_kg,
            "bmi": profile.goal_bmi,
            "body_fat": both(profile.goal_body_fat),
        },
        "macros": {
            "protein": both(profile.protein),
            "fat_floor": profile.fat_floor,
            "fibre_g": profile.fibre,
            "lean_loss": both(profile.lean_loss),
            "use_scale": profile.scale_body_fat,
        },
    }


def live(person: Person, seed: int, folder: Path) -> list[dict[str, Any]]:
    chance = random.Random(seed)
    goal, rate, floor = person.aim
    logged: dict[int, dict[str, Any]] = {}
    visits = []

    def weigh(number: int) -> Entry:
        kg = round(person.kg - person.loses * number + chance.gauss(0, 0.4), 1)
        logged.setdefault(number, {})["weight_kg"] = kg
        return WeighIn(date=day_of(number), weight_kg=kg)

    def eat(number: int) -> Entry:
        kcal = round(chance.gauss(person.eats, 120))
        logged.setdefault(number, {})["kcal"] = kcal
        fibre = {"fibre_g": person.fibre[number]} if number in person.fibre else {}
        logged[number] |= fibre
        return Food(date=day_of(number), kcal=kcal, **fibre)

    with Store(folder) as store:
        profile = Profile(
            phase=PHASES[goal],
            rate=rate,
            calorie_floor=floor,
            weight_unit=person.unit,
        )
        for number in sorted(day for day in person.fibre if day < 0):
            logged[number] = {"fibre_g": person.fibre[number]}
            store.save(Food(date=day_of(number), fibre_g=person.fibre[number]))
        for number in range(HISTORY):
            store.save(weigh(number), eat(number))
        style = "UK/EU"
        for visit in person.visits:
            profile = Profile.model_validate(profile.model_dump() | visit.settings)
            store.save_profile(profile)
            style = visit.carb_style or style
            for number in range(HISTORY, visit.day + 1):
                day = logged.setdefault(number, {})
                if "weight_kg" not in day and (visit.weighs or number < visit.day):
                    store.save(weigh(number))
                if "kcal" not in day and number < visit.day:
                    store.save(eat(number))
            for number, method, device, low, high in visit.readings:
                fat = {"method": method, "device": device, "low": low, "high": high}
                store.save(BodyFat(date=day_of(number), **fat))
                logged.setdefault(number, {}).setdefault("body_fat", []).append(fat)

            found = this_week(store.read(), day_of(visit.day))
            if not (week := found.week):
                raise ValueError(f"no week for someone who {person.name}")
            settings = for_web(profile)
            settings["macros"]["carb_style"] = style
            visits.append(
                {
                    "day": visit.day,
                    "settings": settings,
                    "days": written(logged),
                    "is_new": found.offer is not None,
                    "kcal": week.kcal,
                    "now": {
                        "date": str(week.now.date),
                        "trend_kg": week.now.weight_kg,
                    },
                    **seen(found, week, style),
                    "accepts": visit.accepts,
                }
            )
            logged = {n: day for n, day in logged.items() if n >= HISTORY - 1}
            if found.offer and visit.accepts:
                store.save_target(found.offer)
    return visits


def written(logged: dict[int, dict[str, Any]]) -> list[dict[str, Any]]:
    """The days, the way the web app saves them."""
    days = []
    for number, day in sorted(logged.items()):
        if not day:
            continue
        entry = {"date": str(day_of(number)), "weight_kg": None, "kcal": None} | day
        if "body_fat" in entry:
            entry["body_fat"] = sorted(
                entry["body_fat"], key=lambda fat: (fat["method"], fat["device"])
            )
        days.append(entry)
    return days


def main() -> None:
    people = []
    for seed, person in enumerate(PEOPLE):
        with TemporaryDirectory() as folder:
            visits = live(person, seed, Path(folder))
        goal, rate, floor = person.aim
        plan = {"kind": "own", "goal": goal, "rate": rate, "floor_kcal": floor}
        if rate is None:
            del plan["rate"]
        people.append(
            {"name": person.name, "unit": person.unit, "plan": plan, "visits": visits}
        )
    text = json.dumps({"about": ABOUT, "people": people})
    text = text.replace('{"name"', '\n{"name"').replace('{"day"', '\n{"day"')
    FILE.write_text(text + "\n")


if __name__ == "__main__":
    main()
