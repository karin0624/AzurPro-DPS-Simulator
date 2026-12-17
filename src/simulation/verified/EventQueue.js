// Dafny program EventQueue.dfy compiled into JavaScript
let _module = (function() {
  let $module = {};


  $module.Key = class Key {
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
      return ((new BigNumber(-9007199254740991)).isLessThanOrEqualTo(_0_i)) && ((_0_i).isLessThanOrEqualTo(new BigNumber(9007199254740991)));
    }
  };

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

  $module.Event = class Event {
    constructor () {
      this._tname = "_module.Event";
      this._at = 0;
      this._order = 0;
    }
    _parentTraits() {
      return [];
    }
    __ctor(time, registration) {
      let _this = this;
      (_this)._at = time;
      (_this)._order = registration;
      return;
    }
    get at() {
      let _this = this;
      return _this._at;
    };
    get order() {
      let _this = this;
      return _this._order;
    };
  };

  $module.EventQueue = class EventQueue {
    constructor () {
      this._tname = "_module.EventQueue";
    }
    _parentTraits() {
      return [];
    }
    static AtMost(a, b) {
      return (((a).at) < ((b).at)) || ((((a).at) === ((b).at)) && (((a).order) <= ((b).order)));
    };
    static InsertLast(events) {
      let _0_i;
      _0_i = ((events).length) - (1);
      let _1_added;
      _1_added = (events)[_0_i];
      while (((_0_i) > (0)) && (!(_module.EventQueue.AtMost((events)[(_0_i) - (1)], _1_added)))) {
        (events)[(_0_i)] = (events)[(_0_i) - (1)];
        _0_i = (_0_i) - (1);
      }
      (events)[(_0_i)] = _1_added;
      return;
    }
    static Due(events, through) {
      if (((events).length) === (0)) {
        return false;
      } else {
        return (((events)[(0)]).at) <= (through);
      }
    };
  };
  return $module;
})(); // end of module _module

export const { EventQueue } = _module;
