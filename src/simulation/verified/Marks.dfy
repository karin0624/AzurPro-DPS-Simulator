// JavaScript safe integers, with -1 for no consumption or no element.
ghost const Max: int := 9007199254740991
newtype {:nativeType "number", "long"} Amount = n: int | -1 <= n <= Max

class Marks {
  /** @see [Mark cap](../../../docs/specs/mechanics.md#刻印の効果) */
  static const Limit: Amount := 5

  static function Grant(current: Amount, amount: Amount): (granted: Amount)
    requires 0 <= current <= Limit && amount >= 0
    ensures 0 <= granted <= amount && granted <= Limit
    ensures current + granted <= Limit
    ensures current + granted == Limit || granted == amount
  {
    if amount > Limit - current then Limit - current else amount
  }

  static function Consume(current: Amount, wanted: Amount, minimum: Amount): (consumed: Amount)
    requires 0 <= current <= Limit && wanted >= 0 && minimum >= 0
    ensures consumed == -1 <==> current < minimum || wanted < minimum
    ensures consumed != -1 ==>
      minimum <= consumed <= wanted && consumed <= current &&
      0 <= current - consumed <= Limit &&
      (current < wanted ==> consumed == current) &&
      (current >= wanted ==> consumed == wanted)
  {
    var count := if current < wanted then current else wanted;
    if count < minimum then -1 else count
  }

  static function Refund(consumed: Amount, wanted: Amount, refund: Amount): (returned: Amount)
    requires consumed >= 0 && refund >= 0
    ensures consumed != wanted ==> returned == 0
    ensures consumed == wanted ==> returned == refund
  {
    if consumed == wanted then refund else 0
  }

  static ghost function AfterHit(current: Amount, wanted: Amount, minimum: Amount, refund: Amount): (stock: Amount)
    requires 0 <= current <= Limit && wanted >= 0 && minimum >= 0 && refund >= 0
    ensures 0 <= stock <= Limit
    ensures current < minimum || wanted < minimum ==> stock == current
    ensures minimum <= current < wanted ==> stock == 0
    ensures minimum <= wanted <= current ==>
      var total := current as int - wanted as int + refund as int;
      stock as int == (if total < Limit as int then total else Limit as int)
  {
    var consumed := Consume(current, wanted, minimum);
    if consumed == -1 then current
    else
      var remaining := current - consumed;
      remaining + Grant(remaining, Refund(consumed, wanted, refund))
  }

  static predicate CanRepeat(current: Amount)
    requires 0 <= current <= Limit
    ensures CanRepeat(current) <==> Grant(current, 1) == 1
  {
    current < Limit
  }

  static ghost function Available(stock: seq<Amount>, end: int): set<int>
    requires 0 <= end <= |stock|
  {
    set i | 0 <= i < end && stock[i] < Limit
  }

  static lemma Next(stock: seq<Amount>, i: int)
    requires 0 <= i < |stock|
    ensures |Available(stock, i + 1)| ==
      |Available(stock, i)| + (if stock[i] < Limit then 1 else 0)
  {
    if stock[i] < Limit {
      assert Available(stock, i + 1) == Available(stock, i) + {i};
    } else {
      assert Available(stock, i + 1) == Available(stock, i);
    }
  }

  static const HashRange: Amount := 4294967296

  static method Overflow(stock: array<Amount>, roll: Amount) returns (element: Amount)
    requires stock.Length == 9 && 0 <= roll < HashRange
    requires forall i :: 0 <= i < 9 ==> 0 <= stock[i] <= Limit
    ensures element == -1 <==> Available(stock[..], 9) == {}
    ensures element != -1 ==> element as int in Available(stock[..], 9)
    ensures element != -1 ==> Grant(stock[element], 1) == 1
    ensures element != -1 ==>
      |Available(stock[..], element as int)| ==
        (roll as int * |Available(stock[..], 9)|) / HashRange as int
  {
    var count: Amount := 0;
    var i: Amount := 0;
    while i < 9
      invariant 0 <= count <= i <= 9
      invariant count as int == |Available(stock[..], i as int)|
    {
      Next(stock[..], i as int);
      if CanRepeat(stock[i]) { count := count + 1; }
      i := i + 1;
    }
    if count == 0 { return -1; }
    var scaled := roll * count;
    assert 0 <= scaled < count * HashRange;
    i := 0;
    var rank: Amount := 0;
    while i < 9
      invariant 0 <= rank <= i <= 9
      invariant rank as int == |Available(stock[..], i as int)|
      invariant rank * HashRange <= scaled
    {
      Next(stock[..], i as int);
      if CanRepeat(stock[i]) {
        if scaled < (rank + 1) * HashRange { return i; }
        rank := rank + 1;
      }
      i := i + 1;
    }
    assert false;
  }
}
