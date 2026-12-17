// Dafny program Marks.dfy compiled into JavaScript
let _module = (function() {
  let $module = {};


  $module.Amount = class Amount {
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

  $module.Marks = class Marks {
    constructor () {
      this._tname = "_module.Marks";
    }
    _parentTraits() {
      return [];
    }
    static Grant(current, amount) {
      if ((amount) > ((_module.Marks.Limit) - (current))) {
        return (_module.Marks.Limit) - (current);
      } else {
        return amount;
      }
    };
    static Consume(current, wanted, minimum) {
      let _0_count = (((current) < (wanted)) ? (current) : (wanted));
      if ((_0_count) < (minimum)) {
        return -1;
      } else {
        return _0_count;
      }
    };
    static Refund(consumed, wanted, refund) {
      if ((consumed) === (wanted)) {
        return refund;
      } else {
        return 0;
      }
    };
    static CanRepeat(current) {
      return (current) < (_module.Marks.Limit);
    };
    static Overflow(stock, roll) {
      let element = 0;
      let _0_count;
      _0_count = 0;
      let _1_i;
      _1_i = 0;
      while ((_1_i) < (9)) {
        if (_module.Marks.CanRepeat((stock)[_1_i])) {
          _0_count = (_0_count) + (1);
        }
        _1_i = (_1_i) + (1);
      }
      if ((_0_count) === (0)) {
        element = -1;
        return element;
      }
      let _2_scaled;
      _2_scaled = (roll) * (_0_count);
      _1_i = 0;
      let _3_rank;
      _3_rank = 0;
      while ((_1_i) < (9)) {
        if (_module.Marks.CanRepeat((stock)[_1_i])) {
          if ((_2_scaled) < (((_3_rank) + (1)) * (_module.Marks.HashRange))) {
            element = _1_i;
            return element;
          }
          _3_rank = (_3_rank) + (1);
        }
        _1_i = (_1_i) + (1);
      }
      return element;
    }
    static get Limit() {
      return 5;
    };
    static get HashRange() {
      return 4294967296;
    };
  };
  return $module;
})(); // end of module _module

export const { Marks } = _module;
