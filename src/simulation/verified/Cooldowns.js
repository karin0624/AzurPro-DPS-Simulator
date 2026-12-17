// Dafny program Cooldowns.dfy compiled into JavaScript
let _module = (function() {
  let $module = {};


  $module.Count = class Count {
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
    static _Is(__source) {
      let _0_i = new BigNumber(__source);
      return ((_dafny.ZERO).isLessThanOrEqualTo(_0_i)) && ((_0_i).isLessThanOrEqualTo(new BigNumber(9007199254740991)));
    }
  };

  $module.Cooldowns = class Cooldowns {
    constructor () {
      this._tname = "_module.Cooldowns";
    }
    _parentTraits() {
      return [];
    }
    static First(full, offset, interval, multiply, subtract) {
      return (subtract)(full, (multiply)(offset, interval));
    };
    static Initial(remaining, available, capacity, interval, multiply, add) {
      return (add)(remaining, (multiply)(((capacity) - (available)) - (1), interval));
    };
    static Use(at, full, interval, add, less) {
      let _0_later = (add)((((less)(full, at)) ? (at) : (full)), interval);
      return _0_later;
    };
    static Shorten(at, due, reduction, subtract, less) {
      let _0_shifted = (subtract)(due, reduction);
      if ((less)(_0_shifted, at)) {
        return at;
      } else {
        return _0_shifted;
      }
    };
  };
  return $module;
})(); // end of module _module

export const { Cooldowns } = _module;
