ghost const MaxMillis: int := 9007199254740991
newtype {:nativeType "number", "long"} Millis = n: int | 0 <= n <= MaxMillis
newtype {:nativeType "number", "long"} Depth = n: int | 0 <= n <= 3

class Selection<C, T> {
  static const MaxDepth: Depth := 3
  var longest: Depth
  var winner: C
  var best: T
  ghost var scored: bool
  ghost var depths: seq<Depth>
  ghost var scores: seq<(C, real, Depth)>
  ghost var index: int

  ghost predicate Valid()
    reads this
  {
    (if |depths| == 0 then longest == 0 else longest in depths) &&
    (forall d :: d in depths ==> d <= longest) &&
    scored == (|scores| > 0) &&
    (scored ==>
      0 <= index < |scores| && scores[index].0 == winner &&
      (forall i :: 0 <= i < |scores| ==> scores[i].2 == longest) &&
      (forall i :: 0 <= i < |scores| ==> scores[i].1 <= scores[index].1) &&
      (forall i :: 0 <= i < index ==> scores[i].1 < scores[index].1))
  }

  constructor Init(none: C, initial: T)
    ensures Valid() && depths == [] && scores == [] && winner == none
  {
    longest := 0;
    winner := none;
    best := initial;
    scored := false;
    depths := [];
    scores := [];
    index := 0;
  }

  static predicate Allowed(depth: Depth, sameMember: bool)
    requires 1 <= depth
    ensures Allowed(depth, sameMember) <==> !(depth > 1 && sameMember)
  {
    depth == 1 || !sameMember
  }

  method Observe(depth: Depth) returns (reset: bool)
    requires Valid() && 1 <= depth
    requires scored ==> longest == MaxDepth
    modifies this
    ensures Valid() && depths == old(depths) + [depth]
    ensures reset <==> depth > old(longest)
    ensures reset ==> longest == depth
    ensures !reset ==> longest == old(longest)
    ensures scores == old(scores) && best == old(best) && winner == old(winner)
  {
    reset := depth > longest;
    if reset { longest := depth; }
    depths := depths + [depth];
  }

  static function Span(start: Millis, finish: Millis): Millis
    ensures Span(start, finish) >= 1
    ensures Span(start, finish) as int == (if finish > start then finish as int - start as int else 1)
  {
    if finish > start then finish - start else 1
  }

  method Score(candidate: C, depth: Depth, prior: T, queued: T, baseline: T, start: Millis, finish: Millis,
               add: (T,T) -> T, subtract: (T,T) -> T, divide: (T,Millis) -> T,
               less: (T,T) -> bool, ghost value: T -> real)
    requires Valid() && longest > 0
    requires scored ==> value(best) == scores[index].1
    requires var rate := divide(subtract(add(prior, queued), baseline), Span(start, finish));
             less(best, rate) <==> !scored || value(best) < value(rate)
    modifies this
    ensures Valid() && (scored ==> value(best) == scores[index].1)
    ensures depth != longest ==> scores == old(scores) && winner == old(winner)
    ensures depth == longest ==> scored
    ensures depths == old(depths) && longest == old(longest)
    ensures depth == longest ==>
      scores == old(scores) +
        [(candidate, value(divide(subtract(add(prior, queued), baseline), Span(start, finish))), depth)]
  {
    if depth != longest { return; }
    var rate := divide(subtract(add(prior, queued), baseline), Span(start, finish));
    if less(best, rate) {
      assert !scored || value(best) < value(rate);
      forall i | 0 <= i < |scores|
        ensures scores[i].1 < value(rate)
      {
        assert scores[i].1 <= scores[index].1;
      }
      index := |scores|;
      winner := candidate;
      best := rate;
      scored := true;
    }
    scores := scores + [(candidate, value(rate), depth)];
  }
}
