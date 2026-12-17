// JavaScript safe integers, including negative ready times for spare uses.
ghost const Safe: int := 9007199254740991
newtype {:nativeType "number", "long"} Millis = i: int | -Safe <= i <= Safe

class Pruning {
  static function BeforeDeadline<T>(combat: T, at: Millis, deadline: Millis, duration: Millis,
                                    elapsed: (T, Millis) -> Millis,
                                    ghost inputTime: int, ghost battleTime: int): (allowed: bool)
    ensures allowed <==> !(at >= deadline || elapsed(combat, at) >= duration)
    ensures allowed && inputTime <= at as int && battleTime <= elapsed(combat, at) as int
      ==> inputTime < deadline as int && battleTime < duration as int
  {
    at < deadline && elapsed(combat, at) < duration
  }

  static method MaxTriggers(elapsed: Millis, interval: Millis) returns (count: Millis)
    requires 0 <= elapsed as int < Safe && interval > 0
    ensures (count as int - 1) * interval as int <= elapsed as int < count as int * interval as int
  {
    count := 1;
    var left := elapsed;
    while left >= interval
      invariant 0 <= left && 1 <= count
      invariant left as int + count as int <= elapsed as int + 1
      invariant left as int + (count as int - 1) * interval as int == elapsed as int
      decreases left as int
    {
      count := count + 1;
      left := left - interval;
    }
  }

  static ghost function Max(a: int, b: int): int {
    if a > b then a else b
  }

  // Each cut is the total reduction since the preceding use. Applying it all
  // at once ignores reductions wasted while the skill was already ready.
  static ghost predicate CanUse(times: seq<int>, cuts: seq<nat>, now: int, ready: int, full: int,
                                span: nat, capacity: nat, budget: nat)
    decreases |times|
  {
    |times| > 0 && |times| == |cuts| && now <= times[0] &&
    cuts[0] <= budget && ready <= times[0] + cuts[0] &&
    (|times| == 1 ||
      (var next := Max(times[0], full - cuts[0]) + span;
       CanUse(times[1..], cuts[1..], times[0], next - (capacity - 1) * span, next,
              span, capacity, budget - cuts[0])))
  }

  static lemma UseBound(times: seq<int>, cuts: seq<nat>, now: int, ready: int, full: int,
                        span: nat, capacity: nat, budget: nat)
    requires CanUse(times, cuts, now, ready, full, span, capacity, budget)
    ensures 0 < |times| && now <= times[|times| - 1]
    ensures ready <= times[|times| - 1] + budget
    ensures |times| > 1 ==> Max(now, full) + (|times| - capacity) * span <= times[|times| - 1] + budget
    decreases |times|
  {
    if |times| > 1 {
      var next := Max(times[0], full - cuts[0]) + span;
      UseBound(times[1..], cuts[1..], times[0], next - (capacity - 1) * span, next,
               span, capacity, budget - cuts[0]);
      assert times[1..][|times| - 2] == times[|times| - 1];
      assert next + (|times| - 1 - capacity) * span <= times[|times| - 1] + budget - cuts[0];
      assert (|times| - capacity) * span == (|times| - 1 - capacity) * span + span;
    }
  }

  static method CooldownBlocked(now: Millis, ready: Millis, full: Millis, span: Millis,
                                capacity: Millis, earlier: Millis, at: Millis, cut: Millis,
                                ghost times: seq<int>, ghost cuts: seq<nat>) returns (blocked: bool)
    requires 0 <= now <= at && cut >= 0 && at as int + cut as int <= Safe
    requires span >= 0 && capacity >= 1 && earlier >= 0
    requires -Safe <= (earlier as int + 1 - capacity as int) * span as int
    requires Max(now as int, full as int) + (earlier as int + 1 - capacity as int) * span as int <= Safe
    ensures blocked <==>
      Max(ready as int, if earlier == 0 then now as int else
          Max(now as int, full as int) + (earlier as int + 1 - capacity as int) * span as int)
      > at as int + cut as int
    ensures blocked && |times| == earlier as int + 1 &&
            CanUse(times, cuts, now as int, ready as int, full as int, span as int, capacity as int, cut as int)
      ==> at as int < times[earlier as int]
  {
    var until := at + cut;
    var base := if full > now then full else now;
    blocked := ready > until || (earlier > 0 && base + (earlier - (capacity - 1)) * span > until);
    if CanUse(times, cuts, now as int, ready as int, full as int, span as int, capacity as int, cut as int) {
      UseBound(times, cuts, now as int, ready as int, full as int, span as int, capacity as int, cut as int);
    }
  }

  static ghost predicate CanPay(charge: real, recovered: real, spent: real, needed: real) {
    charge + recovered - spent >= needed
  }

  static method ChargeBlocked<T>(charge: T, gain: T, pending: T, margin: T, cost: T,
                                 add: (T, T) -> T, less: (T, T) -> bool, ghost value: T -> real)
                                 returns (blocked: bool)
    requires (var upper := add(add(add(charge, gain), pending), margin);
              less(upper, cost) == (value(upper) < value(cost)))
    ensures blocked <==> value(add(add(add(charge, gain), pending), margin)) < value(cost)
    ensures blocked ==> (forall recovered, spent, needed: real ::
      value(charge) + recovered <= value(add(add(add(charge, gain), pending), margin)) &&
      0.0 <= spent && value(cost) <= needed
      ==> !CanPay(value(charge), recovered, spent, needed))
  {
    blocked := less(add(add(add(charge, gain), pending), margin), cost);
  }
}
