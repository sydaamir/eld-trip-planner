"""
HOS Engine - FMCSA 70hr/8-day property-carrying rules
Rules enforced:
  - 11hr driving limit per shift
  - 14hr on-duty window per shift
  - 10hr off-duty reset
  - 30min break after 8 cumulative driving hours
  - 70hr/8-day rolling cycle limit
  - Fuel stop every 1000 miles (30 min)
  - 1hr pickup + 1hr dropoff on-duty (not driving)
  - 0.5hr pre-trip + 0.5hr post-trip inspection
"""

from dataclasses import dataclass, field
from typing import List


@dataclass
class Stop:
    type: str
    location: str
    start_time: float
    duration: float
    miles_from_prev: float = 0.0
    description: str = ""

    @property
    def end_time(self):
        return self.start_time + self.duration

    @property
    def day(self):
        return int(self.start_time // 24) + 1


@dataclass
class LogEntry:
    status: str
    start_minutes: int
    end_minutes: int


@dataclass
class DailyLog:
    day_number: int
    date_label: str
    entries: List[LogEntry] = field(default_factory=list)
    total_off_duty: float = 0.0
    total_sleeper: float = 0.0
    total_driving: float = 0.0
    total_on_duty: float = 0.0
    remarks: List[str] = field(default_factory=list)


class TripPlanner:
    SPEED = 55.0  # mph average

    def __init__(self, origin, pickup, dropoff, total_miles, cycle_hours_used):
        self.origin = origin
        self.pickup = pickup
        self.dropoff = dropoff
        self.total_miles = total_miles

        # State
        self.current_time = 0.0
        self.cycle_hours = cycle_hours_used  # rolling 70hr counter
        self.miles_driven = 0.0
        self.miles_since_fuel = 0.0

        # Per-shift counters (reset after 10hr rest)
        self.shift_driving = 0.0       # 11hr limit
        self.shift_window_start = None  # 14hr window start
        self.drive_since_break = 0.0   # 8hr break rule

        self.stops: List[Stop] = []

    def _add(self, type_, loc, duration, miles=0, desc=""):
        s = Stop(type=type_, location=loc,
                 start_time=self.current_time, duration=duration,
                 miles_from_prev=miles, description=desc)
        self.stops.append(s)
        self.current_time += duration

        if type_ == 'drive':
            self.miles_driven += miles
            self.miles_since_fuel += miles
            self.shift_driving += duration
            self.drive_since_break += duration
            self.cycle_hours += duration
        elif type_ in ('pickup', 'dropoff', 'fuel', 'on_duty', 'rest_break'):
            self.cycle_hours += duration
        # off_duty does NOT count toward cycle

        if type_ != 'off_duty' and self.shift_window_start is None:
            self.shift_window_start = s.start_time

    def _do_rest(self, loc):
        """10-hour off-duty reset."""
        self._add('off_duty', loc, 10.0, desc='10-hr mandatory off-duty rest')
        self.shift_driving = 0.0
        self.drive_since_break = 0.0
        self.shift_window_start = None

    def _window_used(self):
        if self.shift_window_start is None:
            return 0.0
        return self.current_time - self.shift_window_start

    def _avail_drive(self):
        """Hours we can drive before hitting any limit."""
        a = 11.0 - self.shift_driving
        b = 14.0 - self._window_used() if self.shift_window_start is not None else 14.0
        c = 8.0 - self.drive_since_break
        d = 70.0 - self.cycle_hours
        return max(0.0, min(a, b, c, d))

    def _needs_rest(self):
        return self._avail_drive() <= 0.001

    def _maybe_break(self, loc):
        """Insert 30-min break if 8 cumulative drive hours reached."""
        if self.drive_since_break >= 8.0:
            self._add('rest_break', loc, 0.5,
                      desc='30-min mandatory rest break (§395.3(a)(3)(ii))')
            self.drive_since_break = 0.0

    def _maybe_fuel(self, loc):
        """Insert fuel stop every 1000 miles."""
        if self.miles_since_fuel >= 1000:
            self._add('fuel', loc, 0.5, desc='Fuel stop (≥1,000 miles)')
            self.miles_since_fuel = 0.0

    def _drive_miles(self, miles, from_loc, to_loc):
        """Drive exactly `miles`, inserting breaks/fuel/rests as needed."""
        remaining = miles
        while remaining > 0.001:
            if self._needs_rest():
                self._do_rest(f"{from_loc} — Truck Stop")
            avail = self._avail_drive()
            if avail <= 0.001:
                self._do_rest(f"{from_loc} — Truck Stop")
                continue

            # Cap chunk by fuel distance
            miles_to_next_fuel = max(0.001, 1000 - self.miles_since_fuel)
            chunk_miles = min(remaining, avail * self.SPEED, miles_to_next_fuel)
            chunk_hours = chunk_miles / self.SPEED

            if self.shift_window_start is None:
                self.shift_window_start = self.current_time

            dest = to_loc if chunk_miles >= remaining - 0.1 else from_loc
            self._add('drive', dest, chunk_hours, miles=chunk_miles,
                      desc=f'Driving: {from_loc} → {to_loc}')
            remaining -= chunk_miles

            self._maybe_break(dest)
            self._maybe_fuel(dest)

    def plan(self):
        miles_to_pickup = self.total_miles * 0.40
        miles_to_dropoff = self.total_miles * 0.60

        # Pre-trip
        self._add('on_duty', self.origin, 0.5, desc='Pre-trip inspection')

        # Drive origin → pickup
        self._drive_miles(miles_to_pickup, self.origin, self.pickup)

        # Pickup
        self._maybe_break(self.pickup)
        self._add('pickup', self.pickup, 1.0,
                  desc='Pickup — loading (1 hr on-duty not driving)')

        # Drive pickup → dropoff
        self._drive_miles(miles_to_dropoff, self.pickup, self.dropoff)

        # Dropoff
        self._maybe_break(self.dropoff)
        self._add('dropoff', self.dropoff, 1.0,
                  desc='Dropoff — unloading (1 hr on-duty not driving)')

        # Post-trip
        self._add('on_duty', self.dropoff, 0.5, desc='Post-trip inspection & paperwork')

        return self.stops


def plan_trip(origin, pickup, dropoff, total_miles, cycle_hours_used):
    planner = TripPlanner(origin, pickup, dropoff, total_miles, cycle_hours_used)
    stops = planner.plan()

    daily_logs = _build_logs(stops)

    total_driving = sum(s.duration for s in stops if s.type == 'drive')
    total_on_duty = sum(s.duration for s in stops if s.type in ('on_duty','pickup','dropoff','fuel','rest_break'))

    return {
        "stops": [_stop_dict(s) for s in stops],
        "daily_logs": [_log_dict(l) for l in daily_logs],
        "summary": {
            "total_miles": round(planner.miles_driven),
            "total_trip_hours": round(planner.current_time, 1),
            "total_driving_hours": round(total_driving, 1),
            "total_on_duty_hours": round(total_on_duty, 1),
            "total_days": len(daily_logs),
            "cycle_hours_at_end": round(planner.cycle_hours, 1),
        }
    }


def _stop_dict(s: Stop):
    return {
        "type": s.type,
        "location": s.location,
        "start_time": round(s.start_time, 3),
        "end_time": round(s.end_time, 3),
        "duration": round(s.duration, 3),
        "miles_from_prev": round(s.miles_from_prev),
        "day": s.day,
        "description": s.description,
        "start_hour_of_day": round(s.start_time % 24, 3),
        "end_hour_of_day": round(s.end_time % 24, 3),
    }


def _build_logs(stops: List[Stop]) -> List[DailyLog]:
    if not stops:
        return []
    max_time = max(s.end_time for s in stops)
    num_days = int(max_time // 24) + 1
    logs = []

    STATUS_MAP = {
        'drive': 'driving',
        'off_duty': 'off_duty',
        'pickup': 'on_duty',
        'dropoff': 'on_duty',
        'fuel': 'on_duty',
        'on_duty': 'on_duty',
        'rest_break': 'on_duty',
    }

    for day_idx in range(num_days):
        day_start = day_idx * 24.0
        day_end = day_start + 24.0
        minute_status = ['off_duty'] * 1440
        remarks = []

        for stop in stops:
            s_clip = max(stop.start_time, day_start) - day_start
            e_clip = min(stop.end_time, day_end) - day_start
            if e_clip <= 0 or s_clip >= 24:
                continue
            sm = max(0, int(s_clip * 60))
            em = min(1440, int(e_clip * 60))
            if em <= sm:
                em = sm + 1
            st = STATUS_MAP.get(stop.type, 'on_duty')
            for m in range(sm, em):
                minute_status[m] = st
            remarks.append(f"{_fmt(s_clip)}: {stop.description} @ {stop.location}")

        entries = []
        i = 0
        while i < 1440:
            cur = minute_status[i]
            j = i
            while j < 1440 and minute_status[j] == cur:
                j += 1
            entries.append(LogEntry(status=cur, start_minutes=i, end_minutes=j))
            i = j

        log = DailyLog(
            day_number=day_idx + 1,
            date_label=f"Day {day_idx + 1}",
            entries=entries,
            remarks=remarks[:10],
            total_off_duty=round(sum(1 for m in minute_status if m == 'off_duty') / 60, 2),
            total_driving=round(sum(1 for m in minute_status if m == 'driving') / 60, 2),
            total_on_duty=round(sum(1 for m in minute_status if m == 'on_duty') / 60, 2),
            total_sleeper=0.0,
        )
        logs.append(log)
    return logs


def _log_dict(log: DailyLog):
    return {
        "day_number": log.day_number,
        "date_label": log.date_label,
        "entries": [{"status": e.status, "start_minutes": e.start_minutes, "end_minutes": e.end_minutes} for e in log.entries],
        "totals": {
            "off_duty": log.total_off_duty,
            "sleeper": log.total_sleeper,
            "driving": log.total_driving,
            "on_duty": log.total_on_duty,
        },
        "remarks": log.remarks,
    }


def _fmt(hours: float) -> str:
    h = int(hours) % 24
    m = int((hours % 1) * 60)
    s = "AM" if h < 12 else "PM"
    return f"{h % 12 or 12}:{m:02d} {s}"
