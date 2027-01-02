# /// script
# requires-python = ">=3.15"
# dependencies = [
#     # Keep this version. Later ones use trendline-core, as this app does, so they'd only
#     # check it against itself.
#     "trendline @ git+https://github.com/damwaingames/trendline-tui@dc7a5f3d080b1e0b2305dd7b7ea01211e50e2201",
# ]
# ///
"""Save what the terminal app shows made-up people each day, for this app to match.

uv run --locked --script scripts/people.py

Each morning they weigh themselves and log yesterday's food. When there are new targets,
they accept them, some of them a few days late, and eat roughly that much.
"""

import datetime as dt
import json
import math
import random
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import trendline.body
import trendline.stats
import trendline.week
from trendline.entries import BodyFat, Food, WeighIn
from trendline.estimate import Estimate
from trendline.model import estimates, formula_tdee
from trendline.profile import Profile
from trendline.stats import Days, Stat
from trendline.store import Store
from trendline.targets import Goal, LeanMass, Week, goals, latest_reading, lean_mass
from trendline.week import ThisWeek, eats_more_unlogged, this_week

FILE = Path(__file__).parent.parent / "tests" / "people.json"
ABOUT = (
    "Made-up people, and what trendline 0.5.1 shows them if it stops using a first guess "
    "after eight weeks of food. Nobody real is in here. "
    "scripts/people.py writes this, so don't edit it."
)
START = dt.date(2026, 1, 5)
PHASES = {"lose": "cutting", "stay": "maintenance", "gain": "bulking"}
KCAL_PER_KG = 7700


def without_old_guess(
    weights: dict[dt.date, float],
    calories: dict[dt.date, float],
    guess: float | None = None,
) -> list[Estimate]:
    """Stops using a first guess after eight weeks of food, which 0.5.1 never does."""
    counted = [day for day in calories if min(weights) <= day < max(weights)]
    return estimates(weights, calories, None if len(counted) >= 56 else guess)


# The other scripts that need these changes import this file, so they're for them too.
trendline.week.estimates = without_old_guess

# What 0.5.1 does instead is use the newest DEXA or estimate, then the scale.
RELIABLE = ("dexa", "scale", "eye")
chart_body_fat = trendline.stats.body_fat


def only(readings: list[BodyFat], method: str) -> list[BodyFat]:
    return [fat for fat in readings if fat.method == method]


def best_lean(
    profile: Profile,
    history: list[Estimate],
    readings: list[BodyFat],
    *days: dt.date,
) -> LeanMass | None:
    """From the most reliable kind there is, with a scale's average up to each day."""
    for method in RELIABLE:
        for day in days:
            if lean := lean_mass(profile, history, only(readings, method), day):
                return lean
    return None


def best_basis(found: ThisWeek, week: Week) -> tuple[LeanMass | None, list[Goal]]:
    then = [day for day in found.history if day.date < week.now.date] + [week.now]
    lean = best_lean(found.profile, then, found.readings, week.since, found.day)
    return lean, goals(found.profile, lean, week.now.weight_kg)


def best_body_fat(
    profile: Profile, history: list[Estimate], readings: list[BodyFat], days: Days
) -> Stat:
    """Only ever draws the kind that's in use now."""
    if history and (lean := best_lean(profile, history, readings, history[-1].date)):
        readings = only(readings, lean.reading.method)
    return chart_body_fat(profile, history, readings, days)


def best_reading(readings: list[BodyFat]) -> BodyFat | None:
    return latest_reading(only(readings, "dexa") or readings)


trendline.week.weight_basis = best_basis
trendline.stats.body_fat = best_body_fat
trendline.body.latest_reading = best_reading


@dataclass
class Person:
    name: str
    kg: float
    tdee: float
    # The day each one starts, with its goal, rate and floor.
    settings: dict[int, tuple[str, float | None, int]]
    # What they say they burn. Without it, this app has no targets for three weeks.
    guess: int | None = None
    unit: str = "kg"
    days: int = 112
    # What they eat before they have a target, and how far from it they are after that.
    eats: int = 2300
    off_target: int = 0
    # How many days after new targets are due they accept them.
    late: int = 0
    # Weekdays they stop logging food on, from Monday as 0, how much more they eat then,
    # and the day that starts.
    skips: tuple[int, ...] = ()
    more_unlogged: int = 0
    skips_from: int = 28
    # Days they don't weigh themselves on, and how far out any mistyped weigh-ins are.
    unweighed: tuple[int, ...] = ()
    mistyped: dict[int, float] = field(default_factory=dict)


PEOPLE = [
    Person("loses weight, with a first guess", 95, 2750, {0: ("lose", 0.5, 1500)}, 2500),
    Person(
        "loses weight in lb, without a first guess",
        88,
        2500,
        {0: ("lose", 0.75, 1500)},
        unit="lb",
        eats=2100,
        off_target=60,
    ),
    Person("stays the same", 72, 2200, {0: ("stay", None, 1500)}, 2500, late=2),
    Person(
        "gains weight, without a first guess",
        61,
        2300,
        {0: ("gain", 0.25, 1500)},
        unweighed=(5, 6, 12, 40, 41, 42),
    ),
    Person(
        "reaches the lowest floor",
        58,
        1550,
        {0: ("lose", 0.75, 1200)},
        1600,
    ),
    Person(
        "reaches a higher floor, then lowers it",
        84,
        2200,
        {0: ("lose", 0.75, 1900), 59: ("lose", 0.75, 1600)},
        2300,
    ),
    Person(
        "loses much faster than they chose",
        102,
        3000,
        {0: ("lose", 0.25, 1500)},
        2700,
        off_target=-450,
    ),
    Person(
        "changes goal, rate and floor partway through weeks",
        79,
        2400,
        {
            0: ("lose", 0.5, 1500),
            28: ("lose", 0.25, 1500),
            39: ("lose", 0.25, 2150),
            52: ("stay", None, 2150),
            75: ("gain", 0.5, 1500),
            96: ("lose", 0.5, 1500),
        },
        2300,
        late=1,
    ),
    Person(
        "eats more at weekends, and doesn't log them",
        91,
        2700,
        {0: ("lose", 0.5, 1500)},
        2500,
        skips=(5, 6),
        more_unlogged=2600,
    ),
    Person(
        "mistypes some weigh-ins, and stops for two weeks",
        77,
        2350,
        {0: ("lose", 0.5, 1500)},
        2350,
        unit="lb",
        unweighed=tuple(range(63, 77)),
        mistyped={17: 9, 18: -7.5, 50: -30, 90: 90},
    ),
]


def profile(person: Person, day: int) -> Profile:
    """With an activity level that makes the formula's guess theirs."""
    goal, rate, floor = person.settings[max(on for on in person.settings if on <= day)]
    chosen: dict[str, Any] = {
        "phase": PHASES[goal],
        "rate": rate,
        "calorie_floor": floor,
        "weight_unit": person.unit,
    }
    if person.guess is None:
        return Profile(**chosen)
    chosen |= {"height_cm": 170, "age": 40, "formula": "midway"}
    guess = formula_tdee(Profile(**chosen, activity=1), person.kg)
    activity = person.guess / guess if guess else math.nan
    for close in (activity, math.nextafter(activity, 0), math.nextafter(activity, 9)):
        found = Profile(**chosen, activity=close)
        if formula_tdee(found, person.kg) == person.guess:
            return found
    raise ValueError(f"no activity level makes exactly {person.guess}")


def written(week: Week) -> dict[str, Any]:
    return {
        "start": str(week.start),
        "since": str(week.since),
        "kcal": week.kcal,
        "days": [day.kcal for day in week.days],
        "limit": week.limit,
        "without_kcal": week.without,
        "change_kg": (week.kcal - week.now.tdee) * 7 / KCAL_PER_KG,
    }


def shown(found: ThisWeek) -> dict[str, Any]:
    now = found.history[-1]
    low, high = now.tdee_range
    return {
        "trend_kg": now.weight_kg,
        "last_weighed": str(now.date),
        "left_out": [str(day.date) for day in found.history if day.set_aside],
        "tdee": now.tdee if found.has_tdee else None,
        "low": low,
        "high": high,
        "mostly_guess": now.mostly_guess,
    }


def live(person: Person, seed: int, folder: Path) -> list[dict[str, Any]]:
    """What they log and accept each day, and what they see before accepting."""
    chance = random.Random(seed)
    kg, ate, due = person.kg, None, 0
    days = []
    with Store(folder) as store:
        for number in range(person.days):
            today = START + dt.timedelta(days=number)
            store.save_profile(profile(person, number))
            weighed = None
            if number not in person.unweighed:
                noise = chance.gauss(0, 0.4) if number else 0
                weighed = round(kg + noise + person.mistyped.get(number, 0), 1)
                store.save(WeighIn(date=today, weight_kg=weighed))
            if ate is not None:
                store.save(Food(date=today - dt.timedelta(days=1), kcal=ate))

            found = this_week(store.read(), today)
            day = {"weight_kg": weighed, "kcal_yesterday": ate, **shown(found)}
            waiting = person.guess is None and number < 21
            week, offer = (None, None) if waiting else (found.saved, found.offer)
            due = due + 1 if offer else 0
            accepts = offer is not None and due > person.late
            day |= {
                "target": week.kcal if week else None,
                "offer": written(offer) if offer else None,
                "mention": not waiting and eats_more_unlogged(found),
                "accepts": accepts,
            }
            days.append(day)
            if offer and accepts:
                store.save_target(offer)
                week = offer

            eats = week.kcal + person.off_target if week else person.eats
            skips = number >= person.skips_from and today.weekday() in person.skips
            eats += person.more_unlogged * skips + chance.gauss(0, 150)
            ate = None if skips else round(eats)
            kg += (eats - person.tdee) / KCAL_PER_KG
    return days


def main() -> None:
    people = []
    for seed, person in enumerate(PEOPLE):
        with TemporaryDirectory() as folder:
            days = live(person, seed, Path(folder))
        settings = [
            {"day": day, "goal": goal, "rate": rate, "floor_kcal": floor}
            for day, (goal, rate, floor) in person.settings.items()
        ]
        people.append(
            {
                "name": person.name,
                "unit": person.unit,
                "guess_kcal": person.guess,
                "settings": settings,
                "days": days,
            }
        )
    every = [day for person in people for day in person["days"]]
    limits = {day["offer"]["limit"] for day in every if day["offer"]}
    if limits != {None, "cap", "results", "too fast", "floor"}:
        raise ValueError(f"these people only get {limits}")
    if not any(day["mention"] for day in every):
        raise ValueError("nobody seems to eat more on days they don't log")
    # One line for each day, so that a change is easy to see.
    text = json.dumps({"about": ABOUT, "first_day": str(START), "people": people})
    text = text.replace('{"weight_kg"', '\n{"weight_kg"').replace('{"name"', '\n{"name"')
    FILE.write_text(text + "\n")


if __name__ == "__main__":
    main()
