class Charge {
  static ghost predicate Rounding(round: real -> real, current: real) {
    round(0.0) == 0.0 && round(current) == current &&
    forall x: real, y: real :: x <= y ==> round(x) <= round(y)
  }

  static function Gain<T>(current: T, amount: T, full: T,
                          add: (T,T) -> T, less: (T,T) -> bool,
                          ghost value: T -> real, ghost round: real -> real): T
    requires value(full) == 100.0
    requires Rounding(round, value(current))
    requires value(add(current, amount)) == round(value(current) + value(amount))
    requires less(full, add(current, amount)) == (value(full) < value(add(current, amount)))
    ensures value(amount) >= 0.0 && 0.0 <= value(current) <= 100.0 ==>
      value(current) <= value(Gain(current, amount, full, add, less, value, round)) <= 100.0
    ensures value(Gain(current, amount, full, add, less, value, round)) ==
      (if round(value(current) + value(amount)) >= 100.0 then 100.0
       else round(value(current) + value(amount)))
  {
    var total := add(current, amount);
    if less(full, total) then full else total
  }

  static function Ready<T>(current: T, cost: T, less: (T,T) -> bool, ghost value: T -> real): bool
    requires less(current, cost) == (value(current) < value(cost))
    ensures Ready(current, cost, less, value) <==> value(current) >= value(cost)
  {
    !less(current, cost)
  }

  static function Spend<T>(current: T, cost: T, subtract: (T,T) -> T,
                           ghost value: T -> real, ghost round: real -> real): T
    requires Rounding(round, value(current))
    requires value(subtract(current, cost)) == round(value(current) - value(cost))
    ensures value(Spend(current, cost, subtract, value, round)) == round(value(current) - value(cost))
    ensures 0.0 <= value(cost) <= value(current) <= 100.0 ==>
      0.0 <= value(Spend(current, cost, subtract, value, round)) <= value(current)
    ensures value(current) == value(cost) ==> value(Spend(current, cost, subtract, value, round)) == 0.0
  {
    subtract(current, cost)
  }
}
