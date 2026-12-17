ghost const MaxLength: int := 4294967295
newtype {:nativeType "number", "long"} Index = i: int | 0 <= i <= MaxLength

class Row<T> {
  const ids: array<T>

  constructor(actions: array<T>) {
    ids := actions;
  }
}

class Branches {
  static ghost predicate Equality<T(!new)>(equal: (T,T) -> bool) {
    forall x: T, y: T :: equal(x,y) <==> x == y
  }

  static method Common<T(!new)>(a: array<T>, b: array<T>, equal: (T,T) -> bool) returns (n: Index)
    requires a.Length <= MaxLength && b.Length <= MaxLength
    requires Equality(equal)
    ensures n as int <= a.Length && n as int <= b.Length
    ensures a[..n] == b[..n]
    ensures n as int < a.Length && n as int < b.Length ==> a[n] != b[n]
  {
    n := 0;
    while n < a.Length as Index && n < b.Length as Index && equal(a[n], b[n])
      invariant n as int <= a.Length && n as int <= b.Length
      invariant a[..n] == b[..n]
      decreases a.Length - n as int
    {
      assert a[n] == b[n];
      n := n + 1;
    }
  }

  static ghost predicate SharedThrough<T(!new)>(row: Row<T>, other: Row<T>, k: nat)
    reads row.ids, other.ids
  {
    row != other && k < row.ids.Length && k < other.ids.Length &&
      row.ids[..k+1] == other.ids[..k+1]
  }

  static ghost predicate HasOther<T(!new)>(row: Row<T>, rows: array<Row<T>>, count: int, k: nat)
    requires 0 <= count <= rows.Length
    reads rows, row.ids, set r | r in rows[..] :: r.ids
  {
    exists j :: 0 <= j < count && SharedThrough(row, rows[j], k)
  }

  static lemma Extend<T(!new)>(row: Row<T>, rows: array<Row<T>>, i: int, k: nat)
    requires 0 <= i < rows.Length
    ensures HasOther(row, rows, i + 1, k) <==>
      HasOther(row, rows, i, k) || SharedThrough(row, rows[i], k)
  {
    if HasOther(row, rows, i + 1, k) {
      var j :| 0 <= j <= i && SharedThrough(row, rows[j], k);
      if j < i { assert HasOther(row, rows, i, k); }
    } else if HasOther(row, rows, i, k) {
      var j :| 0 <= j < i && SharedThrough(row, rows[j], k);
      assert HasOther(row, rows, i + 1, k);
    }
  }

  static method Shared<T(!new)>(row: Row<T>, rows: array<Row<T>>, equal: (T,T) -> bool) returns (shared: Index)
    requires rows.Length <= MaxLength && row.ids.Length <= MaxLength
    requires forall r :: r in rows[..] ==> r.ids.Length <= MaxLength
    requires Equality(equal)
    ensures shared as int <= row.ids.Length
    ensures forall k: nat :: k < shared as int <==>
      HasOther(row, rows, rows.Length, k)
  {
    shared := 0;
    for i: Index := 0 to rows.Length as Index
      invariant shared as int <= row.ids.Length
      invariant forall k: nat {:trigger HasOther(row, rows, i as int, k)} :: k < shared as int <==>
        HasOther(row, rows, i as int, k)
    {
      ghost var previous := shared;
      var other := rows[i];
      if other != row {
        assert other in rows[..];
        var n := Common(row.ids, other.ids, equal);
        forall k: nat
          ensures SharedThrough(row, other, k) <==> k < n as int
        {
          if k < n as int {
            assert row.ids[..k+1] == row.ids[..n][..k+1];
            assert other.ids[..k+1] == other.ids[..n][..k+1];
          } else if SharedThrough(row, other, k) {
            assert row.ids[n] == row.ids[..k+1][n] == other.ids[..k+1][n] == other.ids[n];
          }
        }
        if n > shared { shared := n; }
      }
      forall k: nat {:trigger HasOther(row, rows, i as int + 1, k)}
        ensures k < shared as int <==> HasOther(row, rows, i as int + 1, k)
      {
        assert k < previous as int <==> HasOther(row, rows, i as int, k);
        Extend(row, rows, i as int, k);
      }
    }
  }

  static predicate Exclusive<T(!new)>(at: Index, shared: Index, ghost row: Row<T>, ghost rows: array<Row<T>>)
    reads rows, row.ids, set r | r in rows[..] :: r.ids
    requires forall k: nat :: k < shared as int <==> HasOther(row, rows, rows.Length, k)
    ensures Exclusive(at, shared, row, rows) <==> !HasOther(row, rows, rows.Length, at as int)
  {
    at >= shared
  }

  static predicate NeedsCopy(exclusive: bool, atOrigin: bool)
    ensures NeedsCopy(exclusive, atOrigin) <==> !exclusive && atOrigin
  {
    !exclusive && atOrigin
  }

  static lemma Isolated<T(!new)>(at: Index, shared: Index, row: Row<T>, rows: array<Row<T>>,
                            origin: object, current: object, copy: object)
    requires forall k: nat :: k < shared as int <==> HasOther(row, rows, rows.Length, k)
    requires copy != origin
    ensures var target := if NeedsCopy(Exclusive(at, shared, row, rows), current == origin)
                          then copy else current;
            HasOther(row, rows, rows.Length, at as int) ==> target != origin
  {}
}
