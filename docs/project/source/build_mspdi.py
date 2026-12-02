"""Schedule the WBS and write Microsoft Project XML (MSPDI)."""
import datetime as dt
import math
import sys
from xml.sax.saxutils import escape

sys.path.insert(0, sys.argv[1])
from wbs import WBS  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402

_progress_path = os.path.join(os.path.dirname(os.path.abspath(sys.argv[1])), "progress.json")
PROGRESS = {}
STATUS_DATE = None
if os.path.exists(_progress_path):
    with open(_progress_path, encoding="utf-8") as fh:
        _doc = json.load(fh)
    PROGRESS = _doc.get("tasks", {})
    STATUS_DATE = _doc.get("updated")

PROJECT_NAME = "TURHC Connect – UX Overhaul and Feature Programme"
START = dt.date(2026, 12, 7)  # Monday
HOLIDAYS = {  # Trinidad & Tobago public holidays in the window
    dt.date(2026, 12, 25), dt.date(2026, 12, 28),  # Christmas, Boxing Day (obs.)
    dt.date(2027, 1, 1),
    dt.date(2027, 2, 8), dt.date(2027, 2, 9),  # Carnival (not official, office closed)
    dt.date(2027, 3, 26), dt.date(2027, 3, 29),  # Good Friday, Easter Monday
    dt.date(2027, 3, 30),  # Spiritual Baptist Liberation Day
    dt.date(2027, 5, 27),  # Corpus Christi
    dt.date(2027, 5, 31),  # Indian Arrival Day (obs.)
    dt.date(2027, 6, 21),  # Labour Day (obs.)
    dt.date(2027, 8, 2), dt.date(2027, 8, 31),
}


def is_workday(d):
    return d.weekday() < 5 and d not in HOLIDAYS


WORKDAYS = []
d = START
while len(WORKDAYS) < 1500:
    if is_workday(d):
        WORKDAYS.append(d)
    d += dt.timedelta(days=1)


def at(offset, finish=False):
    """Working-day offset → datetime (08:00–12:00, 13:00–17:00)."""
    day = math.floor(offset + 1e-9)
    frac = offset - day
    if finish and frac < 1e-9 and offset > 0:
        return dt.datetime.combine(WORKDAYS[day - 1], dt.time(17, 0))
    hours = frac * 8
    minutes = int(round(hours * 60))
    base = dt.datetime.combine(WORKDAYS[day], dt.time(8, 0)) + dt.timedelta(minutes=minutes)
    if hours > 4 + 1e-9 or (not finish and abs(hours - 4) < 1e-9):
        base += dt.timedelta(hours=1)  # lunch
    return base


# ---- flatten ---------------------------------------------------------------
tasks = []
by_key = {}


def flatten(node, parent, level, outline):
    t = dict(node)
    t.update(parent=parent, level=level, outline=outline, children=[])
    t["uid"] = len(tasks) + 1
    tasks.append(t)
    if t["key"]:
        by_key[t["key"]] = t
    if parent is not None:
        parent["children"].append(t)
    prev = None
    for i, kid in enumerate(node["kids"], 1):
        child = flatten(kid, t, level + 1, f"{outline}.{i}")
        if node["seq"] and prev is not None:
            child["pred"] = child["pred"] + [prev]
        prev = child
    return t


roots = []
for i, node in enumerate(WBS, 1):
    roots.append(flatten(node, None, 1, str(i)))

for t in tasks:
    resolved = []
    for p in t["pred"]:
        resolved.append(by_key[p] if isinstance(p, str) else p)
    t["pred"] = resolved


def leaves(t):
    if not t["children"]:
        return [t]
    out = []
    for c in t["children"]:
        out += leaves(c)
    return out


# ---- forward pass -----------------------------------------------------------
finish = {}
start = {}


def summary_finish(t):
    return max(finish[l["uid"]] for l in leaves(t))


def earliest(t):
    e = 0.0
    node = t
    while node is not None:
        for p in node["pred"]:
            e = max(e, summary_finish(p) if p["children"] else finish[p["uid"]])
        node = node["parent"]
    return e


changed = True
for l in [x for x in tasks if not x["children"]]:
    start[l["uid"]] = 0.0
    finish[l["uid"]] = float(l["d"])
while changed:
    changed = False
    for l in tasks:
        if l["children"]:
            continue
        e = earliest(l)
        f = e + float(l["d"])
        if abs(start[l["uid"]] - e) > 1e-9 or abs(finish[l["uid"]] - f) > 1e-9:
            start[l["uid"]], finish[l["uid"]] = e, f
            changed = True

for t in tasks:
    if t["children"]:
        ls = leaves(t)
        start[t["uid"]] = min(start[l["uid"]] for l in ls)
        finish[t["uid"]] = max(finish[l["uid"]] for l in ls)

project_finish = max(finish.values())

# ---- backward pass for critical path ----------------------------------------
successors = {t["uid"]: [] for t in tasks}
for t in tasks:
    targets = leaves(t)
    for p in t["pred"]:
        for src in leaves(p):
            for tgt in targets:
                successors[src["uid"]].append(tgt)

late_finish = {}
leaf_list = sorted([t for t in tasks if not t["children"]], key=lambda x: -finish[x["uid"]])
changed = True
for l in leaf_list:
    late_finish[l["uid"]] = project_finish
while changed:
    changed = False
    for l in leaf_list:
        succ = successors[l["uid"]]
        lf = min([late_finish[s["uid"]] - float(s["d"]) for s in succ], default=project_finish)
        if abs(late_finish[l["uid"]] - lf) > 1e-9:
            late_finish[l["uid"]] = lf
            changed = True
critical = {l["uid"] for l in leaf_list if abs(late_finish[l["uid"]] - finish[l["uid"]]) < 1e-6}
for t in tasks:
    if t["children"]:
        if any(l["uid"] in critical for l in leaves(t)):
            critical.add(t["uid"])


# ---- progress ---------------------------------------------------------------
used_keys = set()


def progress_for(t):
    keys = []
    if t["parent"] is not None:
        keys.append(f"{t['parent']['name']} > {t['name']}")
    keys.append(t["name"])
    for k in keys:
        if k in PROGRESS:
            used_keys.add(k)
            return PROGRESS[k]
    return None


for t in tasks:
    t["prog"] = progress_for(t) or {}
    t["cancelled"] = t["prog"].get("status") == "cancelled"


def pct_of(t):
    """Leaf: as recorded. Summary: duration-weighted over active leaves."""
    if not t["children"]:
        return 0 if t["cancelled"] else int(t["prog"].get("pct", 0))
    ls = [l for l in leaves(t) if not l["cancelled"] and l["d"] > 0]
    total = sum(l["d"] for l in ls)
    if total == 0:
        return int(t["prog"].get("pct", 0))
    return int(round(sum(l["d"] * pct_of(l) for l in ls) / total))


def date_at(s, finish=False):
    day = dt.date.fromisoformat(s)
    return dt.datetime.combine(day, dt.time(17, 0) if finish else dt.time(8, 0))


def actual_dates(t):
    """(ActualStart, ActualFinish) from progress; summaries roll up from leaves."""
    if not t["children"]:
        p = t["prog"]
        st = date_at(p["start"]) if p.get("start") else None
        fn = date_at(p["finish"], True) if p.get("finish") and pct_of(t) == 100 else None
        return st, fn
    pairs = [actual_dates(l) for l in leaves(t) if not l["cancelled"]]
    starts = [a for a, _ in pairs if a]
    st = min(starts) if starts else None
    fn = None
    if pct_of(t) == 100:
        fins = [b for _, b in pairs if b]
        fn = max(fins) if fins else None
    return st, fn


# ---- XML --------------------------------------------------------------------
def dur(days):
    minutes = int(round(days * 480))
    return f"PT{minutes // 60}H{minutes % 60}M0S"


def iso(x):
    return x.strftime("%Y-%m-%dT%H:%M:%S")


now = iso(dt.datetime.combine(dt.date.fromisoformat(STATUS_DATE), dt.time(17, 0))) if STATUS_DATE else iso(dt.datetime(2026, 12, 1, 9, 0))
out = []
w = out.append
w('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
w('<Project xmlns="http://schemas.microsoft.com/project">')
w("<SaveVersion>14</SaveVersion>")
w(f"<Name>{escape(PROJECT_NAME)}.xml</Name><Title>{escape(PROJECT_NAME)}</Title>")
w("<Author>Devon Dumas</Author><CreationDate>" + now + "</CreationDate>")
w("<ScheduleFromStart>1</ScheduleFromStart>")
w(f"<StartDate>{iso(at(0))}</StartDate><FinishDate>{iso(at(project_finish, True))}</FinishDate>")
w("<FYStartDate>1</FYStartDate><CriticalSlackLimit>0</CriticalSlackLimit><CurrencyDigits>2</CurrencyDigits>")
w("<CurrencySymbol>TT$</CurrencySymbol><CurrencyCode>TTD</CurrencyCode><CalendarUID>1</CalendarUID>")
w("<DefaultStartTime>08:00:00</DefaultStartTime><DefaultFinishTime>17:00:00</DefaultFinishTime>")
w("<MinutesPerDay>480</MinutesPerDay><MinutesPerWeek>2400</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth>")
w("<DefaultTaskType>1</DefaultTaskType><DurationFormat>7</DurationFormat><WorkFormat>2</WorkFormat>")
w("<NewTasksEffortDriven>0</NewTasksEffortDriven><NewTasksEstimated>0</NewTasksEstimated>")
w("<HonorConstraints>0</HonorConstraints><MultipleCriticalPaths>0</MultipleCriticalPaths>")
w("<CurrentDate>" + now + "</CurrentDate>")
if STATUS_DATE:
    w(f"<StatusDate>{STATUS_DATE}T17:00:00</StatusDate>")

# Calendar: Mon–Fri 08:00–12:00, 13:00–17:00 + TT public holidays as exceptions
w("<Calendars><Calendar><UID>1</UID><Name>Standard (TT)</Name><IsBaseCalendar>1</IsBaseCalendar><BaseCalendarUID>-1</BaseCalendarUID><WeekDays>")
for day_type in range(1, 8):
    if day_type in (1, 7):
        w(f"<WeekDay><DayType>{day_type}</DayType><DayWorking>0</DayWorking></WeekDay>")
    else:
        w(f"<WeekDay><DayType>{day_type}</DayType><DayWorking>1</DayWorking><WorkingTimes>"
          "<WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime>"
          "<WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime>"
          "</WorkingTimes></WeekDay>")
for h in sorted(HOLIDAYS):
    w(f"<WeekDay><DayType>0</DayType><DayWorking>0</DayWorking><TimePeriod>"
      f"<FromDate>{h.isoformat()}T00:00:00</FromDate><ToDate>{h.isoformat()}T23:59:00</ToDate></TimePeriod></WeekDay>")
w("</WeekDays></Calendar></Calendars>")

_all = [l for r in roots for l in leaves(r) if not l["cancelled"] and l["d"] > 0]
project_pct = int(round(sum(l["d"] * pct_of(l) for l in _all) / sum(l["d"] for l in _all)))
w("<Tasks>")
# Project summary task
w(f"<Task><UID>0</UID><ID>0</ID><Name>{escape(PROJECT_NAME)}</Name><Type>1</Type><IsNull>0</IsNull>"
  f"<OutlineNumber>0</OutlineNumber><OutlineLevel>0</OutlineLevel><Start>{iso(at(0))}</Start>"
  f"<Finish>{iso(at(project_finish, True))}</Finish><Duration>{dur(project_finish)}</Duration><DurationFormat>7</DurationFormat>"
  f"<Summary>1</Summary><Manual>0</Manual><PercentComplete>{project_pct}</PercentComplete></Task>")
for idx, t in enumerate(tasks, 1):
    is_summary = bool(t["children"])
    is_milestone = (not is_summary) and t["d"] == 0
    s, f = start[t["uid"]], finish[t["uid"]]
    d_days = f - s
    st = at(s)
    fn = at(f, finish=not is_milestone)
    if is_milestone:
        fn = st = at(s, finish=True) if s > 0 else at(0)
    parts = [
        f"<UID>{t['uid']}</UID>", f"<ID>{idx}</ID>", f"<Name>{escape(t['name'])}</Name>",
        "<Type>1</Type>", "<IsNull>0</IsNull>", f"<CreateDate>{now}</CreateDate>",
        f"<WBS>{t['outline']}</WBS>", f"<OutlineNumber>{t['outline']}</OutlineNumber>",
        f"<OutlineLevel>{t['level']}</OutlineLevel>", "<Priority>500</Priority>",
        f"<Start>{iso(st)}</Start>", f"<Finish>{iso(fn)}</Finish>",
        f"<Duration>{dur(d_days)}</Duration>", "<DurationFormat>7</DurationFormat>",
        "<ResumeValid>0</ResumeValid>", "<EffortDriven>0</EffortDriven>", "<Recurring>0</Recurring>",
        "<OverAllocated>0</OverAllocated>", "<Estimated>0</Estimated>",
        f"<Milestone>{1 if is_milestone else 0}</Milestone>",
        f"<Summary>{1 if is_summary else 0}</Summary>",
        f"<Critical>{1 if t['uid'] in critical else 0}</Critical>",
        "<Manual>0</Manual>", "<ConstraintType>0</ConstraintType>", "<CalendarUID>-1</CalendarUID>",
        f"<PercentComplete>{pct_of(t)}</PercentComplete>", f"<PercentWorkComplete>{pct_of(t)}</PercentWorkComplete>",
        f"<Active>{0 if t['cancelled'] else 1}</Active>",
    ]
    a_st, a_fn = actual_dates(t)
    if a_st and pct_of(t) > 0:
        parts.append(f"<ActualStart>{iso(a_st)}</ActualStart>")
        parts.append(f"<ActualDuration>{dur(d_days * pct_of(t) / 100)}</ActualDuration>")
        parts.append(f"<RemainingDuration>{dur(d_days * (100 - pct_of(t)) / 100)}</RemainingDuration>")
    if a_fn:
        parts.append(f"<ActualFinish>{iso(a_fn)}</ActualFinish>")
    notes = [n for n in (t.get("note"), t["prog"].get("note")) if n]
    if t["cancelled"]:
        notes.append("Cancelled.")
    if notes:
        parts.append(f"<Notes>{escape(' | '.join(notes))}</Notes>")
    for p in t["pred"]:
        parts.append(f"<PredecessorLink><PredecessorUID>{p['uid']}</PredecessorUID><Type>1</Type>"
                     "<CrossProject>0</CrossProject><LinkLag>0</LinkLag><LagFormat>7</LagFormat></PredecessorLink>")
    w("<Task>" + "".join(parts) + "</Task>")
w("</Tasks></Project>")

with open(sys.argv[2], "w", encoding="utf-8") as fh:
    fh.write("\n".join(out))

leaf_count = sum(1 for t in tasks if not t["children"] and t["d"] > 0)
ms = sum(1 for t in tasks if not t["children"] and t["d"] == 0)
print(f"tasks={len(tasks)} work_items={leaf_count} milestones={ms} "
      f"duration_days={project_finish} finish={at(project_finish, True):%a %d %b %Y}")
for key in ["M_P0", "M_P1", "M_DESIGN", "M_KIT", "M_DASH", "M_A", "M_B", "M_C", "M_LIVE", "M_END"]:
    t = by_key[key]
    print(f"  {t['name']:<50} {at(finish[t['uid']], True):%d %b %Y}  critical={t['uid'] in critical}")

unknown = sorted(set(PROGRESS) - used_keys)
if unknown:
    print(f"WARNING: {len(unknown)} progress keys matched no task:")
    for k in unknown:
        print("   ", k)
print(f"project complete: {project_pct}%  (status date {STATUS_DATE})")
for r in roots:
    print(f"  {pct_of(r):>3}%  {r['name']}")
