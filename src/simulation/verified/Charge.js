// Dafny program Charge.dfy compiled into JavaScript
let _module = (function() {
  let $module = {};


  $module.Charge = class Charge {
    constructor () {
      this._tname = "_module.Charge";
    }
    _parentTraits() {
      return [];
    }
    static Gain(current, amount, full, add, less) {
      let _0_total = (add)(current, amount);
      if ((less)(full, _0_total)) {
        return full;
      } else {
        return _0_total;
      }
    };
    static Ready(current, cost, less) {
      return !((less)(current, cost));
    };
    static Spend(current, cost, subtract) {
      return (subtract)(current, cost);
    };
  };
  return $module;
})(); // end of module _module

export const { Charge } = _module;
