// Dafny program Branches.dfy compiled into JavaScript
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

  $module.Row = class Row {
    constructor () {
      this._tname = "_module.Row";
      this._ids = [];
    }
    _parentTraits() {
      return [];
    }
    __ctor(actions) {
      let _this = this;
      (_this)._ids = actions;
      return;
    }
    get ids() {
      let _this = this;
      return _this._ids;
    };
  };

  $module.Branches = class Branches {
    constructor () {
      this._tname = "_module.Branches";
    }
    _parentTraits() {
      return [];
    }
    static Common(a, b, equal) {
      let n = 0;
      n = 0;
      while ((((n) < ((a).length)) && ((n) < ((b).length))) && ((equal)((a)[n], (b)[n]))) {
        n = (n) + (1);
      }
      return n;
    }
    static Shared(row, rows, equal) {
      let shared = 0;
      shared = 0;
      let _hi0 = (rows).length;
      for (let _0_i = 0; _0_i < _hi0; _0_i++) {
        let _1_other;
        _1_other = (rows)[_0_i];
        if ((_1_other) !== (row)) {
          let _2_n;
          let _out0;
          _out0 = _module.Branches.Common((row).ids, (_1_other).ids, equal);
          _2_n = _out0;
          if ((_2_n) > (shared)) {
            shared = _2_n;
          }
        }
      }
      return shared;
    }
    static Exclusive(at, shared) {
      return (at) >= (shared);
    };
    static NeedsCopy(exclusive, atOrigin) {
      return (!(exclusive)) && (atOrigin);
    };
  };
  return $module;
})(); // end of module _module

export const { Branches } = _module;
