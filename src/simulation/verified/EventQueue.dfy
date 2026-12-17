// JavaScript safe integers and the maximum Array length.
newtype {:nativeType "number", "long"} Key = i: int | -9007199254740991 <= i <= 9007199254740991
ghost const MaxLength: int := 4294967295
newtype {:nativeType "number", "long"} Index = i: int | 0 <= i <= MaxLength

class Event {
  const at: Key
  const order: Key

  constructor(time: Key, registration: Key) {
    at := time;
    order := registration;
  }
}

class EventQueue {
  static predicate AtMost(a: Event, b: Event) {
    a.at < b.at || (a.at == b.at && a.order <= b.order)
  }

  static ghost opaque predicate Ordered(q: seq<Event>) {
    forall i, j :: 0 <= i < j < |q| ==> AtMost(q[i], q[j])
  }

  static ghost opaque predicate StableInsertion(pending: seq<Event>, added: Event, q: seq<Event>) {
    exists k :: 0 <= k <= |pending| &&
      q == pending[..k] + [added] + pending[k..] &&
      (forall i :: 0 <= i < k ==> AtMost(pending[i], added)) &&
      (forall i :: k <= i < |pending| ==> !AtMost(pending[i], added))
  }

  static lemma Insertion(pending: seq<Event>, added: Event, k: int, q: seq<Event>)
    requires Ordered(pending)
    requires 0 <= k <= |pending|
    requires q == pending[..k] + [added] + pending[k..]
    requires k > 0 ==> AtMost(pending[k - 1], added)
    requires forall i :: k <= i < |pending| ==> !AtMost(pending[i], added)
    ensures Ordered(q) && StableInsertion(pending, added, q)
    ensures multiset(q) == multiset(pending) + multiset{added}
  {
    reveal Ordered();
    reveal StableInsertion();
    assert pending == pending[..k] + pending[k..];
    forall i, j | 0 <= i < j < |q|
      ensures AtMost(q[i], q[j])
    {
      if j == k {
        if i < k - 1 {
          assert AtMost(pending[i], pending[k - 1]);
        }
      } else if i == k {
        assert !AtMost(pending[j - 1], added);
      } else {
        assert AtMost(pending[if i < k then i else i - 1],
                      pending[if j < k then j else j - 1]);
      }
    }
  }

  static method InsertLast(events: array<Event>)
    requires 1 <= events.Length <= MaxLength
    requires Ordered(events[..events.Length - 1])
    modifies events
    ensures Ordered(events[..])
    ensures StableInsertion(old(events[..events.Length - 1]),
                            old(events[events.Length - 1]), events[..])
    ensures multiset(events[..]) == multiset(old(events[..]))
  {
    var i := events.Length as Index - 1;
    var added := events[i];
    ghost var pending := events[..i];
    while i > 0 && !AtMost(events[i - 1], added)
      invariant i as int <= |pending| == events.Length - 1
      invariant events[..i] == pending[..i]
      invariant events[(i as int) + 1..] == pending[i..]
      invariant forall j :: i as int <= j < |pending| ==> !AtMost(pending[j], added)
    {
      assert events[i - 1] == pending[i - 1];
      assert pending[i - 1..] == [pending[i - 1]] + pending[i..];
      events[i] := events[i - 1];
      assert events[i..] == [events[i]] + events[(i as int) + 1..];
      i := i - 1;
    }
    events[i] := added;
    assert events[..] == pending[..i] + [added] + pending[i..];
    Insertion(pending, added, i as int, events[..]);
    assert old(events[..]) == pending + [added];
  }

  static lemma TakeFirst(q: seq<Event>)
    requires Ordered(q) && |q| > 0
    ensures Ordered(q[1..])
    ensures forall e :: e in q ==> AtMost(q[0], e)
    ensures q == [q[0]] + q[1..]
    ensures multiset(q) == multiset(q[1..]) + multiset{q[0]}
  {
    reveal Ordered();
    assert q == [q[0]] + q[1..];
    forall i, j | 0 <= i < j < |q[1..]|
      ensures AtMost(q[1..][i], q[1..][j])
    {
      assert AtMost(q[i + 1], q[j + 1]);
    }
    forall e | e in q
      ensures AtMost(q[0], e)
    {
      var i :| 0 <= i < |q| && q[i] == e;
    }
  }

  static function Due(events: array<Event>, through: Key): bool
    reads events
    requires events.Length <= MaxLength
    requires Ordered(events[..])
    ensures Due(events, through) <==> (exists e :: e in events[..] && e.at <= through)
    ensures Due(events, through) ==>
      0 < events.Length && events[0].at <= through && Ordered(events[1..]) &&
      (forall e :: e in events[..] ==> AtMost(events[0], e)) &&
      events[..] == [events[0]] + events[1..] &&
      multiset(events[..]) == multiset(events[1..]) + multiset{events[0]}
  {
    if events.Length as Index == 0 then false
    else
      TakeFirst(events[..]);
      events[0 as Index].at <= through
  }
}
