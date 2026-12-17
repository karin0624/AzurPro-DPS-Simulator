// JavaScript safe integers for the number of uses.
newtype {:nativeType "number", "long"} Count = i: int | 0 <= i <= 9007199254740991

class Cooldowns {
  static ghost predicate Available(full: real, capacity: int, interval: real, n: int, at: real) {
    1 <= n <= capacity && full <= at + (capacity - n) as real * interval
  }

  static function First<T>(full: T, offset: Count, interval: T,
                           multiply: (Count,T) -> T, subtract: (T,T) -> T,
                           ghost value: T -> real): (first: T)
    ensures first == subtract(full, multiply(offset, interval))
    ensures value(first) == value(full) - (offset as int) as real * value(interval) ==>
      forall t: real {:trigger Available(value(full), offset as int + 1, value(interval), 1, t)} :: value(first) <= t <==>
        Available(value(full), offset as int + 1, value(interval), 1, t)
  {
    subtract(full, multiply(offset, interval))
  }

  static function Initial<T>(remaining: T, available: Count, capacity: Count, interval: T,
                             multiply: (Count,T) -> T, add: (T,T) -> T,
                             ghost value: T -> real): (full: T)
    requires available < capacity
    ensures full == add(remaining, multiply(capacity - available - 1, interval))
    ensures value(full) == value(remaining) + (capacity as int - available as int - 1) as real * value(interval) ==>
      forall n: int, t: real {:trigger Available(value(full), capacity as int, value(interval), n, t)} :: 1 <= n <= capacity as int ==>
        (Available(value(full), capacity as int, value(interval), n, t)
         <==> value(remaining) + (n - available as int - 1) as real * value(interval) <= t)
  {
    add(remaining, multiply(capacity - available - 1, interval))
  }

  static ghost predicate SpentOne(at: real, full: real, interval: real, used: real) {
    forall capacity: int, n: int :: 1 <= n <= capacity && interval > 0.0 ==>
      (Available(used, capacity, interval, n, at) <==> Available(full, capacity, interval, n + 1, at))
  }

  static lemma Consume(at: real, full: real, interval: real, used: real)
    ensures used == (if at > full then at else full) + interval ==> SpentOne(at, full, interval, used)
  {
    if used != (if at > full then at else full) + interval { return; }
    forall capacity: int, n: int | 1 <= n <= capacity && interval > 0.0
      ensures Available(used, capacity, interval, n, at) <==> Available(full, capacity, interval, n + 1, at)
    {
      assert (capacity - n) as real == (capacity - (n + 1)) as real + 1.0;
      if n < capacity {
        assert (capacity - (n + 1)) as real * interval >= 0.0;
      }
    }
  }

  static function Use<T>(at: T, full: T, interval: T, add: (T,T) -> T, less: (T,T) -> bool,
                         ghost value: T -> real): (used: T)
    requires less(full, at) <==> value(full) < value(at)
    ensures used == add(if less(full, at) then at else full, interval)
    ensures value(used) == (if value(at) > value(full) then value(at) else value(full)) + value(interval)
      ==> SpentOne(value(at), value(full), value(interval), value(used))
  {
    var later := add(if less(full, at) then at else full, interval);
    Consume(value(at), value(full), value(interval), value(later));
    later
  }

  static function Shorten<T>(at: T, due: T, reduction: T, subtract: (T,T) -> T, less: (T,T) -> bool,
                             ghost value: T -> real): (adjusted: T)
    requires less(subtract(due, reduction), at) <==> value(subtract(due, reduction)) < value(at)
    ensures value(at) <= value(adjusted)
    ensures adjusted == at || adjusted == subtract(due, reduction)
    ensures value(adjusted) >= value(subtract(due, reduction))
    ensures value(subtract(due, reduction)) == value(due) - value(reduction) ==>
      forall capacity: int, interval: real, n: int, t: real ::
        0.0 <= interval && value(at) <= t ==>
        (Available(value(adjusted), capacity, interval, n, t)
         <==> Available(value(due), capacity, interval, n, t + value(reduction)))
  {
    var shifted := subtract(due, reduction);
    if less(shifted, at) then at else shifted
  }
}
