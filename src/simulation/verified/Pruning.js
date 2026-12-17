// Dafny program Pruning.dfy compiled into JavaScript
let _module = (function() {
  let $module = {};


  $module.Millis = class Millis {
    constructor () {
    }
    _parentTraits() {
      return [];
    }
    static *IntegerRange(lo, hi) {
      while (lo.isLessThan(hi)) {
        yield lo.toNumber();
        lo = lo.plus(1);
      }
    }
    static get Default() {
      return 0;
    }
  };

  $module.Pruning = class Pruning {
    constructor () {
      this._tname = "_module.Pruning";
    }
    _parentTraits() {
      return [];
    }
    static BeforeDeadline(combat, at, deadline, duration, elapsed) {
      return ((at) < (deadline)) && (((elapsed)(combat, at)) < (duration));
    };
    static MaxTriggers(elapsed, interval) {
      let count = 0;
      count = 1;
      let _0_left;
      _0_left = elapsed;
      while ((_0_left) >= (interval)) {
        count = (count) + (1);
        _0_left = (_0_left) - (interval);
      }
      return count;
    }
    static CooldownBlocked(now, ready, full, span, capacity, earlier, at, cut) {
      let blocked = false;
      let _0_until;
      _0_until = (at) + (cut);
      let _1_base;
      if ((full) > (now)) {
        _1_base = full;
      } else {
        _1_base = now;
      }
      blocked = ((ready) > (_0_until)) || (((earlier) > (0)) && (((_1_base) + (((earlier) - ((capacity) - (1))) * (span))) > (_0_until)));
      return blocked;
    }
    static ChargeBlocked(charge, gain, pending, margin, cost, add, less) {
      let blocked = false;
      blocked = (less)((add)((add)((add)(charge, gain), pending), margin), cost);
      return blocked;
    }
  };
  return $module;
})(); // end of module _module

export const { Pruning } = _module;
