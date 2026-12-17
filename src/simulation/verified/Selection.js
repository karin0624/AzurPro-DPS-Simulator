// Dafny program Selection.dfy compiled into JavaScript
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

  $module.Depth = class Depth {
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
      let _0_n = new BigNumber(__source);
      return ((_dafny.ZERO).isLessThanOrEqualTo(_0_n)) && ((_0_n).isLessThanOrEqualTo(new BigNumber(3)));
    }
  };

  $module.Selection = class Selection {
    constructor () {
      this._tname = "_module.Selection";
      this.longest = 0;
      this.winner = undefined;
      this.best = undefined;
    }
    _parentTraits() {
      return [];
    }
    Init(none, initial) {
      let _this = this;
      (_this).longest = 0;
      (_this).winner = none;
      (_this).best = initial;
      return;
    }
    static Allowed(depth, sameMember) {
      return ((depth) === (1)) || (!(sameMember));
    };
    Observe(depth) {
      let _this = this;
      let reset = false;
      reset = (depth) > (_this.longest);
      if (reset) {
        (_this).longest = depth;
      }
      return reset;
    }
    static Span(start, finish) {
      if ((finish) > (start)) {
        return (finish) - (start);
      } else {
        return 1;
      }
    };
    Score(candidate, depth, prior, queued, baseline, start, finish, add, subtract, divide, less) {
      let _this = this;
      if ((depth) !== (_this.longest)) {
        return;
      }
      let _0_rate;
      _0_rate = (divide)((subtract)((add)(prior, queued), baseline), _module.Selection.Span(start, finish));
      if ((less)(_this.best, _0_rate)) {
        (_this).winner = candidate;
        (_this).best = _0_rate;
      }
      return;
    }
    static MaxDepth() {
      return 3;
    };
  };
  return $module;
})(); // end of module _module

export const { Selection } = _module;
