// Dafny program DamageTotals.dfy compiled into JavaScript
let _module = (function() {
  let $module = {};


  $module.Index = class Index {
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

  $module.Entry = class Entry {
    constructor () {
      this._tname = "_module.Entry";
      this._damage = undefined;
    }
    _parentTraits() {
      return [];
    }
    __ctor(value) {
      let _this = this;
      (_this)._damage = value;
      return;
    }
    get damage() {
      let _this = this;
      return _this._damage;
    };
  };

  $module.DamageTotals = class DamageTotals {
    constructor () {
      this._tname = "_module.DamageTotals";
    }
    _parentTraits() {
      return [];
    }
    static Total(timeline, zero, add) {
      let total = undefined;
      total = zero;
      let _hi0 = (timeline).length;
      for (let _0_i = 0; _0_i < _hi0; _0_i++) {
        total = (add)(total, ((timeline)[_0_i]).damage);
      }
      return total;
    }
    static PerSecond(total, duration, second, divide) {
      let _0_seconds = (divide)(duration, second);
      return (divide)(total, _0_seconds);
    };
  };
  return $module;
})(); // end of module _module

export const { DamageTotals } = _module;
