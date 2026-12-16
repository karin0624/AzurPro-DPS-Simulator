// Dafny program BattleClock.dfy compiled into JavaScript
let _module = (function() {
  let $module = {};

  $module.__default = class __default {
    constructor () {
      this._tname = "_module._default";
    }
    _parentTraits() {
      return [];
    }
    static get MaxMillis() {
      return 9007199254740991;
    };
  };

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
    static _Is(__source) {
      let _0_i = new BigNumber(__source);
      return ((_dafny.ZERO).isLessThanOrEqualTo(_0_i)) && ((_0_i).isLessThanOrEqualTo(new BigNumber(9007199254740991)));
    }
  };

  $module.History = class History {
    constructor(tag) {
      this.$tag = tag;
    }
    static create_Empty(finish, total) {
      let $dt = new History(0);
      $dt.finish = finish;
      $dt.total = total;
      return $dt;
    }
    static create_Pause(finish, total, previous, start) {
      let $dt = new History(1);
      $dt.finish = finish;
      $dt.total = total;
      $dt.previous = previous;
      $dt.start = start;
      return $dt;
    }
    get is_Empty() { return this.$tag === 0; }
    get is_Pause() { return this.$tag === 1; }
    get dtor_finish() { return this.finish; }
    get dtor_total() { return this.total; }
    get dtor_previous() { return this.previous; }
    get dtor_start() { return this.start; }
    toString() {
      if (this.$tag === 0) {
        return "History.Empty" + "(" + _dafny.toString(this.finish) + ", " + _dafny.toString(this.total) + ")";
      } else if (this.$tag === 1) {
        return "History.Pause" + "(" + _dafny.toString(this.finish) + ", " + _dafny.toString(this.total) + ", " + _dafny.toString(this.previous) + ", " + _dafny.toString(this.start) + ")";
      } else  {
        return "<unexpected>";
      }
    }
    equals(other) {
      if (this === other) {
        return true;
      } else if (this.$tag === 0) {
        return other.$tag === 0 && this.finish === other.finish && this.total === other.total;
      } else if (this.$tag === 1) {
        return other.$tag === 1 && this.finish === other.finish && this.total === other.total && _dafny.areEqual(this.previous, other.previous) && this.start === other.start;
      } else  {
        return false; // unexpected
      }
    }
    static Default() {
      return _module.History.create_Empty(0, 0);
    }
    static Rtd() {
      return class {
        static get Default() {
          return History.Default();
        }
      };
    }
    ElapsedAt(at) {
      let _this = this;
      TAIL_CALL_START: while (true) {
        if ((_this).is_Empty) {
          return at;
        } else if ((at) < ((_this).dtor_start)) {
          let _in0 = (_this).dtor_previous;
          let _in1 = at;
          _this = _in0;
          ;
          at = _in1;
          continue TAIL_CALL_START;
        } else if ((at) < ((_this).dtor_finish)) {
          return ((_this).dtor_finish) - ((_this).dtor_total);
        } else {
          return (at) - ((_this).dtor_total);
        }
      }
    };
    ActionAt(elapsed) {
      let _this = this;
      TAIL_CALL_START: while (true) {
        if (((_this).is_Empty) || ((((_this).dtor_finish) - ((_this).dtor_total)) < (elapsed))) {
          return (elapsed) + ((_this).dtor_total);
        } else {
          let _in0 = (_this).dtor_previous;
          let _in1 = elapsed;
          _this = _in0;
          ;
          elapsed = _in1;
          continue TAIL_CALL_START;
        }
      }
    };
    Append(a, b) {
      let _this = this;
      return _module.History.create_Pause(b, ((_this).dtor_total) + ((b) - (a)), _this, a);
    };
  }

  $module.BattleClock = class BattleClock {
    constructor () {
      this._tname = "_module.BattleClock";
      this.history = _module.History.Default();
      this._duration = 0;
    }
    _parentTraits() {
      return [];
    }
    Init(d) {
      let _this = this;
      (_this)._duration = d;
      (_this).history = _module.History.create_Empty(0, 0);
      return;
    }
    Copy(clock) {
      let _this = this;
      (_this)._duration = (clock).duration;
      (_this).history = clock.history;
      return;
    }
    Fork() {
      let _this = this;
      let branch = undefined;
      let _nw0 = new _module.BattleClock();
      _nw0.Copy(_this);
      branch = _nw0;
      return branch;
    }
    Deadline() {
      let _this = this;
      return ((_this).duration) + ((_this.history).dtor_total);
    };
    CanApply(at, length) {
      let _this = this;
      return (((_this.history).is_Empty) || (((_this.history).dtor_start) <= (at))) && ((length) <= ((_module.__default.MaxMillis) - ((_this).Deadline())));
    };
    Apply(at, length) {
      let _this = this;
      if (((length) === (0)) || ((at) >= ((_this).Deadline()))) {
        return;
      }
      let _0_finish;
      _0_finish = (at) + (length);
      if (((_this.history).is_Pause) && ((at) <= ((_this.history).dtor_finish))) {
        if ((_0_finish) <= ((_this.history).dtor_finish)) {
          return;
        }
        (_this).history = ((_this.history).dtor_previous).Append((_this.history).dtor_start, _0_finish);
      } else {
        (_this).history = (_this.history).Append(at, _0_finish);
      }
      return;
    }
    ElapsedAt(at) {
      let _this = this;
      if ((at) >= ((_this.history).dtor_finish)) {
        return (at) - ((_this.history).dtor_total);
      } else {
        return (_this.history).ElapsedAt(at);
      }
    };
    ActionAt(elapsed) {
      let _this = this;
      return (_this.history).ActionAt(elapsed);
    };
    get duration() {
      let _this = this;
      return _this._duration;
    };
  };
  return $module;
})(); // end of module _module

export const { BattleClock } = _module;
