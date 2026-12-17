// JavaScript's maximum array length.
ghost const MaxLength: int := 4294967295
newtype {:nativeType "number", "long"} Index = i: int | 0 <= i <= MaxLength

class Entry<T> {
  const damage: T

  constructor(value: T) {
    damage := value;
  }
}

class DamageTotals {
  static ghost function PrefixSum<T>(entries: seq<Entry<T>>, n: nat, zero: T, add: (T, T) -> T): T
    requires n <= |entries|
  {
    if n == 0 then zero
    else add(PrefixSum(entries, n - 1, zero, add), entries[n - 1].damage)
  }

  static method Total<T>(timeline: array<Entry<T>>, zero: T, add: (T, T) -> T) returns (total: T)
    requires timeline.Length <= MaxLength
    ensures total == PrefixSum(timeline[..], timeline.Length, zero, add)
  {
    total := zero;
    for i: Index := 0 to timeline.Length as Index
      invariant total == PrefixSum(timeline[..], i as int, zero, add)
    {
      total := add(total, timeline[i].damage);
    }
  }

  static function PerSecond<T>(total: T, duration: T, second: T, divide: (T, T) -> T): T
    ensures PerSecond(total, duration, second, divide) == divide(total, divide(duration, second))
  {
    var seconds := divide(duration, second);
    divide(total, seconds)
  }
}
