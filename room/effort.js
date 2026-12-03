// Livelap "feel" mode: the same workout described as effort levels, for riders without a power meter.
// Seven levels (the classic 7-level intensity ladder used by French coaches), shown in the US as
// "effort out of 10" with a talk test. Wording is our own. Pure functions, no DOM: unit-tested in node.
(function (g) {
  "use strict";
  // max = upper bound in % of FTP; hr = approximate band in fraction of max heart rate (null: too short for HR)
  var LEVELS = [
    { n: 1, name: "Very easy", rpe: "1–2", talk: "Chat freely", max: 56, hr: [0, 0.68] },
    { n: 2, name: "Easy", rpe: "3–4", talk: "You can talk in full sentences", max: 76, hr: [0.68, 0.78] },
    { n: 3, name: "Steady", rpe: "5–6", talk: "Short sentences only", max: 91, hr: [0.78, 0.86] },
    { n: 4, name: "Hard", rpe: "7", talk: "A few words at a time", max: 106, hr: [0.86, 0.92] },
    { n: 5, name: "Very hard", rpe: "8–9", talk: "No talking, breathe", max: 121, hr: [0.92, 1] },
    { n: 6, name: "Max effort", rpe: "9–10", talk: "Flat out, under a minute", max: 151, hr: null },
    { n: 7, name: "Sprint", rpe: "10", talk: "All out, a few seconds", max: Infinity, hr: null }
  ];
  var HR_LAG_S = 45; // heart rate needs time to rise: judge it only after this many seconds

  function level(pct) {
    for (var i = 0; i < LEVELS.length; i++) if (pct < LEVELS[i].max) return LEVELS[i];
    return LEVELS[LEVELS.length - 1];
  }
  // One field for "max heart rate or age": 100+ is a max HR, 10 to 99 is an age (Tanaka: 208 - 0.7 x age).
  function maxHrFrom(v) {
    v = parseInt(v, 10);
    if (!(v > 0)) return 0;
    if (v >= 100) return Math.min(230, v);
    if (v >= 10) return Math.round(208 - 0.7 * v);
    return 0;
  }
  function hrRange(lv, maxhr) {
    if (!lv || !lv.hr || !maxhr) return null;
    return [Math.round(Math.max(lv.hr[0], 0.5) * maxhr), Math.round(lv.hr[1] * maxhr)];
  }
  // Live state for a feel-mode rider. Never "under": a rider below the band is invited to build, not marked down.
  // -> "easy" | "settle" | "feel" (no HR) | "on" | "build" | "high"
  function state(step, into, hr, maxhr) {
    if (!step) return "feel";
    if (step.work === false || (step.work == null && step.pct < 75)) return "easy";
    var lv = level(step.pct), r = hrRange(lv, maxhr);
    if (!hr || !r) return "feel";
    if (into < Math.min(HR_LAG_S, step.dur * 0.5)) return "settle";
    if (hr < r[0]) return "build";
    if (hr > r[1] + 0.03 * maxhr) return "high";
    return "on";
  }
  // Points for one second: taking part is what counts (we cannot measure effort without a power meter).
  function points(st) {
    if (st === "easy" || st === "settle") return 1;
    return 2;
  }
  var RPE_BONUS = 10;

  g.Effort = { LEVELS: LEVELS, level: level, maxHrFrom: maxHrFrom, hrRange: hrRange, state: state, points: points, RPE_BONUS: RPE_BONUS, HR_LAG_S: HR_LAG_S };
})(typeof window !== "undefined" ? window : globalThis);
