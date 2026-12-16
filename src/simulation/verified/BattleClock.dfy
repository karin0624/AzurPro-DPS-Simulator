// JavaScript's Number.MAX_SAFE_INTEGER.
newtype {:nativeType "number", "long"} Millis = i: int | 0 <= i <= 9007199254740991
const MaxMillis: Millis := 9007199254740991

ghost opaque function Interval(start: int, finish: int): set<int>
  ensures forall t: int :: t in Interval(start, finish) <==> start <= t < finish
  ensures start <= finish ==> |Interval(start, finish)| == finish - start
  decreases finish - start
{
  if start < finish then {start} + Interval(start + 1, finish) else {}
}

ghost function Reading(stops: set<int>, at: int): int {
  at - |stops * Interval(0, at)|
}

lemma Monotone(stops: set<int>, a: int, b: int)
  requires 0 <= a <= b
  ensures Reading(stops, a) <= Reading(stops, b)
  decreases b - a
{
  if a < b {
    Monotone(stops, a + 1, b);
    if a in stops {
      assert stops * Interval(0, a + 1) == stops * Interval(0, a) + {a};
    } else {
      assert stops * Interval(0, a + 1) == stops * Interval(0, a);
    }
  }
}

ghost opaque predicate Earliest(stops: set<int>, elapsed: int, at: int) {
  0 <= at && Reading(stops, at) == elapsed &&
  forall t: int :: 0 <= t < at ==> Reading(stops, t) < elapsed
}

datatype History =
    Empty(finish: Millis, total: Millis)
  | Pause(finish: Millis, total: Millis, previous: History, start: Millis)
{
  ghost function Stops(): set<int> {
    if Empty? then {} else previous.Stops() + Interval(start as int, finish as int)
  }

  ghost predicate Valid() {
    total as int == |Stops()| &&
    (Empty? ==> finish == 0) &&
    (Pause? ==>
       previous.Valid() && start < finish &&
       (previous.Pause? ==> previous.finish < start) &&
       Stops() <= Interval(0, finish as int) &&
       total as int == |previous.Stops()| + finish as int - start as int &&
       total <= finish)
  }

  lemma Before(t: int)
    requires Pause? && t <= start as int
    ensures Reading(Stops(), t) == Reading(previous.Stops(), t)
  {
    assert Stops() * Interval(0, t) == previous.Stops() * Interval(0, t);
  }

  lemma During(t: int)
    requires Valid() && Pause? && start as int <= t <= finish as int
    ensures Reading(Stops(), t) == finish as int - total as int
  {
    assert Stops() == Stops() * Interval(0, t) + Interval(t, finish as int);
    assert Stops() * Interval(0, t) !! Interval(t, finish as int);
  }

  lemma After(t: int)
    requires Valid() && (Pause? ==> finish as int <= t)
    ensures Reading(Stops(), t) == t - total as int
  {
    assert Stops() * Interval(0, t) == Stops();
  }

  lemma AfterInverse(elapsed: int)
    requires Valid() && 0 <= elapsed
    requires Pause? ==> finish as int < elapsed + total as int
    ensures Earliest(Stops(), elapsed, elapsed + total as int)
  {
    reveal Earliest();
    var at := elapsed + total as int;
    After(at);
    forall t: int | 0 <= t < at
      ensures Reading(Stops(), t) < elapsed
    {
      After(at - 1);
      Monotone(Stops(), t, at - 1);
    }
  }

  function ElapsedAt(at: Millis): Millis
    requires Valid()
    ensures ElapsedAt(at) as int == Reading(Stops(), at as int)
  {
    if Empty? then at
    else if at < start then
      Before(at as int);
      previous.ElapsedAt(at)
    else if at < finish then
      During(at as int);
      finish - total
    else
      After(at as int);
      at - total
  }

  function ActionAt(elapsed: Millis): Millis
    requires Valid()
    requires elapsed as int + |Stops()| <= MaxMillis as int
    ensures Earliest(Stops(), elapsed as int, ActionAt(elapsed) as int)
    ensures ActionAt(elapsed) as int <= elapsed as int + |Stops()|
  {
    if Empty? || finish - total < elapsed then
      AfterInverse(elapsed as int);
      elapsed + total
    else
      TransferEarliest(elapsed as int, previous.ActionAt(elapsed) as int);
      previous.ActionAt(elapsed)
  }

  lemma TransferEarliest(elapsed: int, at: int)
    requires Valid() && Pause?
    requires elapsed <= finish as int - total as int
    requires at <= elapsed + |previous.Stops()|
    requires Earliest(previous.Stops(), elapsed, at)
    ensures Earliest(Stops(), elapsed, at)
  {
    reveal Earliest();
    Before(at);
    forall t: int | 0 <= t < at
      ensures Reading(Stops(), t) < elapsed
    {
      Before(t);
    }
  }

  function Append(a: Millis, b: Millis): History
    requires Valid() && a < b
    requires Pause? ==> finish < a
    ensures Append(a, b).Valid()
    ensures Append(a, b).Stops() == Stops() + Interval(a as int, b as int)
  {
    assert Stops() !! Interval(a as int, b as int);
    Pause(b, total + (b - a), this, a)
  }
}

class BattleClock {
  const duration: Millis
  var history: History

  ghost predicate Valid()
    reads this
  {
    history.Valid() &&
    duration as int + |history.Stops()| <= MaxMillis as int &&
    (history.Pause? ==> history.finish as int < duration as int + |history.Stops()|)
  }

  constructor Init(d: Millis)
    ensures Valid() && duration == d && history.Stops() == {}
  {
    duration := d;
    history := Empty(0, 0);
  }

  constructor Copy(clock: BattleClock)
    requires clock.Valid()
    ensures Valid() && duration == clock.duration && history == clock.history
  {
    duration := clock.duration;
    history := clock.history;
  }

  method Fork() returns (branch: BattleClock)
    requires Valid()
    ensures fresh(branch) && branch.Valid()
    ensures branch.duration == duration && branch.history == history
  {
    branch := new BattleClock.Copy(this);
  }

  function Deadline(): Millis
    reads this
    requires Valid()
    ensures Deadline() as int == duration as int + |history.Stops()|
    ensures Earliest(history.Stops(), duration as int, Deadline() as int)
  {
    history.AfterInverse(duration as int);
    duration + history.total
  }

  function CanApply(at: Millis, length: Millis): bool
    reads this
    requires Valid()
  {
    (history.Empty? || history.start <= at) && length <= MaxMillis - Deadline()
  }

  method Apply(at: Millis, length: Millis)
    modifies this
    requires Valid() && CanApply(at, length)
    ensures Valid()
    ensures history.Pause? ==> history.start <= at
    ensures forall other: BattleClock ::
              old(allocated(other)) && other != this ==> other.history == old(other.history)
    ensures history.Stops() == old(history.Stops()) +
                               (if at < old(Deadline()) then Interval(at as int, at as int + length as int) else {})
  {
    if length == 0 || at >= Deadline() {
      return;
    }
    var finish := at + length;
    if history.Pause? && at <= history.finish {
      if finish <= history.finish {
        assert Interval(at as int, finish as int) <= history.Stops();
        return;
      }
      assert Interval(history.start as int, finish as int) ==
             Interval(history.start as int, history.finish as int) + Interval(at as int, finish as int);
      history := history.previous.Append(history.start, finish);
    } else {
      history := history.Append(at, finish);
    }
  }

  function ElapsedAt(at: Millis): Millis
    reads this
    requires Valid()
    ensures ElapsedAt(at) as int == Reading(history.Stops(), at as int)
  {
    if at >= history.finish then
      history.After(at as int);
      at - history.total
    else
      history.ElapsedAt(at)
  }

  function ActionAt(elapsed: Millis): Millis
    reads this
    requires Valid()
    requires elapsed as int + |history.Stops()| <= MaxMillis as int
    ensures Earliest(history.Stops(), elapsed as int, ActionAt(elapsed) as int)
  {
    history.ActionAt(elapsed)
  }
}
