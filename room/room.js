// Livelap live room (web prototype). One page, two roles: rider and coach.
// Live data, chat and the video handshake go through Supabase Realtime broadcast (nothing stored);
// video and audio go browser to browser (WebRTC). ?local=1 = tabs of one browser, ?sim=1 = simulated rider.
(function () {
  "use strict";
  var SUPABASE_URL = "https://fnwdctvtjotfdksrguqv.supabase.co";
  var SUPABASE_ANON_KEY = "sb_publishable_2sunB5to4FRe1bTwpjFnoQ_oedF5I69"; // publishable key: public by design

  var $ = function (id) { return document.getElementById(id); };
  var qs = new URLSearchParams(location.search);
  var LOCAL = qs.get("local") === "1";
  var SIM = qs.get("sim") === "1";
  var SOLO = false; // a rider alone: the page runs the workout clock itself, no live server

  // ---------- icons (inline SVG, stroke = currentColor) ----------
  var I = {
    cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/></svg>',
    camOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3M3 3l18 18"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4"/></svg>',
    micOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4M3 3l18 18"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 010 6M19 6a8 8 0 010 12"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6"/></svg>',
    fire: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-4 5-4 7-1-1-2-2-2-4-2 2-3 5-3 9 0 4 3 7 7 7z"/></svg>',
    clap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 13l-3-3a1.5 1.5 0 012-2l4 4M9 9l-2-2a1.5 1.5 0 012-2l5 5M12 7l-1-1a1.5 1.5 0 012-2l5 5c2 2 2 6-1 8s-6 2-8 0l-4-4a1.5 1.5 0 012-2l2 2M18 2l1-1M21 5l1-1M20 2l2-1"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>'
  };
  var REACT = { fire: ["Fire", I.fire], clap: ["Clap", I.clap], bolt: ["Power", I.bolt] };

  // ---------- workouts (percent of FTP, seconds) ----------
  var PLANS = {
    quick: { name: "Quick check · 6 min", steps: [
      ["Warm-up", 55, 60], ["Tempo", 80, 60], ["Threshold", 100, 60], ["Recovery", 50, 45], ["VO2max", 115, 45], ["Cool-down", 50, 90]] },
    threshold: { name: "Threshold 5 × 4 min · 40 min", steps: [].concat(
      [["Warm-up", 55, 300], ["Build", 70, 180]],
      [1, 2, 3, 4, 5].reduce(function (a, i) { return a.concat([["Threshold " + i + "/5", 100, 240], ["Recovery", 55, 120]]); }, []),
      [["Cool-down", 50, 300]]) },
    sweetspot: { name: "Sweet spot 3 × 8 min · 45 min", steps: [].concat(
      [["Warm-up", 55, 360], ["Build", 72, 180]],
      [1, 2, 3].reduce(function (a, i) { return a.concat([["Sweet spot " + i + "/3", 90, 480], ["Recovery", 55, 180]]); }, []),
      [["Cool-down", 50, 300]]) },
    vo2: { name: "VO2max 6 × 2 min · 35 min", steps: [].concat(
      [["Warm-up", 55, 360], ["Opener", 90, 60], ["Easy", 55, 120]],
      [1, 2, 3, 4, 5, 6].reduce(function (a, i) { return a.concat([["VO2max " + i + "/6", 115, 120], ["Recovery", 50, 120]]); }, []),
      [["Cool-down", 50, 300]]) }
  };
  // A coach's own session, written in watts for one rider (ref = that rider's FTP). Riders with another FTP get the
  // same session scaled to theirs. Each block: name, watts [low, high], duration (s), cadence [low, high], cue.
  PLANS.aeroforce = { name: "Aero tempo + force · 60 min", ref: 280,
    notes: "Drink 29 oz (850 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [].concat(
      [["Warm-up 1/4", [70, 80], 150, [80, 85]], ["Warm-up 2/4", [100, 110], 150, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]]],
      [["Aero tempo", [200, 210], 360, [80, 85], "Aero position", 1], ["Aero surge", [260, 270], 120, [90, 95], "Aero position", 1], ["Easy", [160, 170], 120, [80, 85], "Sit up"]],
      [1, 2].reduce(function (a, k) {
        return a.concat([["Force " + k + "/2 · block 1", [200, 210], 120, [70, 75], "Sit up, big gear", 1], ["Force " + k + "/2 · block 2", [240, 250], 120, [70, 75], "Sit up, big gear", 1],
          ["Force " + k + "/2 · block 3", [200, 210], 120, [70, 75], "Sit up, big gear", 1], ["Force " + k + "/2 · block 4", [260, 270], 120, [70, 75], "Sit up, big gear", 1], ["Easy", [160, 170], 120, [80, 85], "Sit up"]]);
      }, []),
      [["Aero tempo", [200, 210], 360, [80, 85], "Aero position", 1], ["Aero surge", [260, 270], 120, [90, 95], "Aero position", 1], ["Easy", [160, 170], 120, [80, 85], "Sit up"]],
      [["Cool-down 1/2", [130, 140], 150, [80, 85]], ["Cool-down 2/2", [100, 110], 150, [85, 90]]]) };
  PLANS.return2x = { name: "Comeback tempo 2 × 12 min · 45 min", ref: 280,
    notes: "Drink 25 oz (750 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [].concat([["Warm-up 1/4", [70, 80], 150, [80, 85]], ["Warm-up 2/4", [100, 110], 150, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]]],
      [1, 2].reduce(function (a, k) {
        var cue = k === 1 ? "Sit up" : "Aero position";
        return a.concat([["Set " + k + "/2 · tempo", [180, 190], 240, [80, 85], cue, 1], ["Set " + k + "/2 · step up", [220, 230], 120, [80, 85], cue, 1],
          ["Set " + k + "/2 · tempo +", [200, 210], 180, [80, 85], cue, 1], ["Set " + k + "/2 · surge", [240, 250], 60, [80, 85], cue, 1], ["Set " + k + "/2 · easy", [160, 170], 150, [80, 85], cue]]);
      }, []),
      [["Cool-down 1/2", [130, 140], 150, [80, 85]], ["Cool-down 2/2", [100, 110], 150, [85, 90]]]) };
  PLANS.returnpos = { name: "Comeback positions · 45 min", ref: 280,
    notes: "Drink 25 oz (750 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [].concat([["Warm-up 1/4", [70, 80], 150, [80, 85]], ["Warm-up 2/4", [100, 110], 150, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]]],
      [["Tempo", [200, 210], 210, [80, 85], "Sit up", 1], ["Aero", [160, 170], 90, [80, 85], "Aero position"],
       ["Tempo +", [220, 230], 210, [80, 85], "Sit up", 1], ["Aero", [160, 170], 90, [80, 85], "Aero position"],
       ["Steady", [180, 190], 300, [80, 85], "Sit up", 1],
       ["Tempo +", [220, 230], 210, [80, 85], "Sit up", 1], ["Aero", [160, 170], 90, [80, 85], "Aero position"],
       ["Tempo", [200, 210], 210, [80, 85], "Sit up", 1], ["Aero", [160, 170], 90, [80, 85], "Aero position"]],
      [["Cool-down 1/2", [130, 140], 150, [80, 85]], ["Cool-down 2/2", [100, 110], 150, [85, 90]]]) };
  PLANS.return3 = { name: "Comeback 3 · 2 × 8 min · 45 min", ref: 280,
    notes: "Drink 25 oz (750 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [].concat([["Warm-up 1/4", [70, 80], 300, [80, 85]], ["Warm-up 2/4", [100, 110], 300, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]]],
      [1, 2].reduce(function (a, k) {
        var cue = k === 1 ? "Sit up" : "Aero position", other = k === 1 ? "Aero position" : "Sit up";
        return a.concat([["Set " + k + "/2 · tempo", [200, 210], 120, [80, 85], cue, 1], ["Set " + k + "/2 · steady", [180, 190], 240, [80, 85], cue, 1],
          ["Set " + k + "/2 · tempo", [200, 210], 60, [80, 85], cue, 1], ["Set " + k + "/2 · lift", [220, 230], 60, [80, 85], cue, 1], ["Set " + k + "/2 · easy", [160, 170], 120, [80, 85], other]]);
      }, []),
      [["Cool-down 1/2", [130, 140], 150, [80, 85]], ["Cool-down 2/2", [100, 110], 150, [85, 90]]]) };
  PLANS.return4 = { name: "Comeback 4 · 2 × 10 min · 45 min", ref: 280,
    notes: "Set 1 sitting up, set 2 in aero. Drink 25 oz (750 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [].concat([["Warm-up 1/4", [70, 80], 300, [80, 85]], ["Warm-up 2/4", [100, 110], 300, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]]],
      [1, 2].reduce(function (a, k) {
        var cue = k === 1 ? "Sit up" : "Aero position", n = "Set " + k + "/2 · ";
        return a.concat([[n + "tempo", [200, 210], 60, [80, 85], cue, 1], [n + "steady", [180, 190], 60, [80, 85], cue, 1], [n + "lift", [220, 230], 60, [80, 85], cue, 1], [n + "easy", [160, 170], 120, [80, 85], cue],
          [n + "lift", [220, 230], 60, [80, 85], cue, 1], [n + "steady", [180, 190], 60, [80, 85], cue, 1], [n + "tempo", [200, 210], 60, [80, 85], cue, 1], [n + "easy", [160, 170], 120, [80, 85], cue]]);
      }, []),
      [["Cool-down 1/2", [130, 140], 150, [80, 85]], ["Cool-down 2/2", [100, 110], 150, [85, 90]]]) };
  PLANS.return5 = { name: "Comeback 5 (C3) · 2 × 10 + 2 × 10 min · 60 min", ref: 280,
    notes: "First rep of each set in aero, second sitting up. Drink 29 oz (850 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [].concat([["Warm-up 1/4", [70, 80], 150, [80, 85]], ["Warm-up 2/4", [100, 110], 150, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]]],
      [1, 2].reduce(function (a, k) {
        var cue = k === 1 ? "Aero position" : "Sit up", n = "Set A " + k + "/2 · ";
        return a.concat([[n + "tempo +", [220, 230], 180, [80, 85], cue, 1], [n + "tempo", [200, 210], 240, [80, 85], cue, 1], [n + "push", [260, 270], 60, [80, 85], cue, 1], [n + "easy", [160, 170], 120, [80, 85], cue]]);
      }, []),
      [1, 2].reduce(function (a, k) {
        var cue = k === 1 ? "Aero position" : "Sit up", n = "Set B " + k + "/2 · ";
        return a.concat([[n + "tempo", [200, 210], 150, [80, 85], cue, 1], [n + "threshold", [240, 250], 150, [80, 85], cue, 1], [n + "tempo +", [220, 230], 150, [80, 85], cue, 1], [n + "easy spin", [160, 170], 150, [90, 95], cue]]);
      }, []),
      [["Cool-down 1/2", [130, 140], 150, [80, 85]], ["Cool-down 2/2", [100, 110], 150, [85, 90]]]) };
  PLANS.return6 = { name: "Comeback 6 (C4) · 3 × 8 min aero · 45 min", ref: 280,
    notes: "Each 8-min block in aero, each 2-min recovery sitting up. Drink 25 oz (750 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [["Warm-up 1/4", [70, 80], 150, [80, 85]], ["Warm-up 2/4", [100, 110], 150, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]],
      ["Aero 1/3 · steady", [180, 190], 480, [80, 85], "Aero position", 1], ["Sit up · easy", [140, 150], 120, [80, 85], "Sit up"],
      ["Aero 2/3 · tempo", [200, 210], 120, [80, 85], "Aero position", 1], ["Aero 2/3 · steady", [180, 190], 240, [80, 85], "Aero position", 1],
      ["Aero 2/3 · tempo", [200, 210], 60, [80, 85], "Aero position", 1], ["Aero 2/3 · lift", [240, 250], 60, [80, 85], "Aero position", 1], ["Sit up · easy", [160, 170], 120, [80, 85], "Sit up"],
      ["Aero 3/3 · steady", [180, 190], 480, [80, 85], "Aero position", 1], ["Sit up · easy", [140, 150], 120, [80, 85], "Sit up"]] };
  PLANS.return7 = { name: "Comeback 7 · tempo 3-2:30-5-2:30-3 · 45 min", ref: 280,
    notes: "Whole session sitting up. Drink 25 oz (750 mL) during the session. Shift gears to hit both the cadence and the power ranges.",
    steps: [["Warm-up 1/4", [70, 80], 150, [80, 85]], ["Warm-up 2/4", [100, 110], 150, [85, 90]], ["Warm-up 3/4", [130, 140], 300, [85, 90]], ["Warm-up 4/4", [160, 170], 300, [85, 90]],
      ["Tempo 1/5", [200, 210], 180, [80, 85], "Sit up", 1], ["Easy", [160, 170], 120, [80, 85], "Sit up"],
      ["Tempo 2/5", [200, 210], 150, [80, 85], "Sit up", 1], ["Easy", [160, 170], 150, [80, 85], "Sit up"],
      ["Tempo 3/5", [200, 210], 300, [80, 85], "Sit up", 1], ["Easy", [160, 170], 150, [80, 85], "Sit up"],
      ["Tempo 4/5", [200, 210], 150, [80, 85], "Sit up", 1], ["Easy", [160, 170], 120, [80, 85], "Sit up"],
      ["Tempo 5/5", [200, 210], 180, [80, 85], "Sit up", 1], ["Cool-down 1/2", [130, 140], 150, [80, 85]], ["Cool-down 2/2", [100, 110], 150, [85, 90]]] };
  function steps(key, ref) {
    var P = PLANS[key] || PLANS.quick;
    if (!P.ref) return P.steps.map(function (s) { return { name: s[0], pct: s[1], dur: s[2] }; });
    ref = +ref || P.ref;
    return P.steps.map(function (s) {
      var o = { name: s[0], pct: (s[1][0] + s[1][1]) / 2 / ref * 100, lo: s[1][0] / ref * 100, hi: s[1][1] / ref * 100, dur: s[2] };
      if (s[3]) o.cad = s[3]; if (s[4]) o.cue = s[4]; o.work = !!s[5];
      return o;
    });
  }
  // intensity used for judging: a coach's session says which blocks are work, whatever their % of FTP
  function wp(step) { return !step ? null : step.work === true ? Math.max(75, step.pct) : step.work === false ? Math.min(74, step.pct) : step.pct; }
  function planNotes(key) { return (PLANS[key] && PLANS[key].notes) || ""; }
  // watts for one rider: "200–210" for a range, "205" for a single target
  function wTxt(step, ftp, mult) {
    if (!step) return "--";
    var f = ftp * mult;
    if (step.lo != null) return Math.round(step.lo / 100 * f) + "–" + Math.round(step.hi / 100 * f);
    return String(Math.round(step.pct / 100 * f));
  }
  function cadTxt(step) { return step && step.cad ? step.cad[0] + "–" + step.cad[1] + " rpm" : ""; }
  function totalOf(st) { return st.reduce(function (t, s) { return t + s.dur; }, 0); }
  function at(st, e) {
    var t = 0;
    for (var i = 0; i < st.length; i++) {
      if (e < t + st[i].dur) return { i: i, step: st[i], remaining: t + st[i].dur - e, into: e - t, next: st[i + 1] || null };
      t += st[i].dur;
    }
    return { i: st.length, step: null, remaining: 0, next: null, done: true };
  }
  var ZC = ["#8a94a6", "#3b82f6", "#22a55b", "#d9a400", "#ea6a12", "#e03b3b"];
  var ZN = ["Recovery", "Endurance", "Tempo", "Threshold", "VO2max", "Anaerobic"];
  function zoneIdx(pct) { return pct < 56 ? 0 : pct < 76 ? 1 : pct < 91 ? 2 : pct < 106 ? 3 : pct < 121 ? 4 : 5; }
  function hrZone(hr, max) { if (!hr || !max) return null; var r = hr / max; return r < 0.6 ? 1 : r < 0.7 ? 2 : r < 0.8 ? 3 : r < 0.9 ? 4 : 5; }
  function clock(s) { s = Math.max(0, Math.ceil(s)); var m = Math.floor(s / 60); return m + ":" + ("0" + (s % 60)).slice(-2); }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function np(ws) { // normalized power: 30 s rolling average, 4th power mean
    if (ws.length < 30) return null;
    var roll = [], sum = 0;
    for (var i = 0; i < ws.length; i++) { sum += ws[i]; if (i >= 30) sum -= ws[i - 30]; if (i >= 29) roll.push(Math.pow(sum / 30, 4)); }
    return Math.round(Math.pow(avg(roll), 0.25));
  }
  // Training load from 1 s samples: NP, IF = NP / FTP, TSS = hours x IF^2 x 100
  function load(ws, ftp) {
    var n = np(ws);
    if (!n || !ftp) return { np: n, if_: null, tss: null };
    var IF = n / ftp;
    return { np: n, if_: IF, tss: Math.round(ws.length / 3600 * IF * IF * 100) };
  }
  function initials(n) { return String(n || "?").trim().slice(0, 2).toUpperCase(); }
  function vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  // ---------- state ----------
  var me = { id: Math.random().toString(36).slice(2, 10), name: "", ftp: 200, maxhr: 0, role: "athlete", mode: "power" };
  var EF = window.Effort;
  function setMode(m) {
    me.mode = m === "feel" ? "feel" : "power";
    document.body.classList.toggle("feel", me.mode === "feel");
    ["j-feel", "d-feel"].forEach(function (id) { if ($(id)) $(id).setAttribute("aria-pressed", String(me.mode === "feel")); });
    ["j-power", "d-power"].forEach(function (id) { if ($(id)) $(id).setAttribute("aria-pressed", String(me.mode === "power")); });
    if (me.mode === "feel" && typeof power !== "undefined" && power && (power.control || power.fec)) { power.ergOff(); lastErgTarget = null; }
  }
  var room = (qs.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  var riders = {}; // id -> {name, ftp, maxhr, mult, w, hr, cad, pts, streak, at, hist:[], log:[]}
  var session = { plan: null, steps: null, elapsed: 0, running: false, mult: 100, recvAt: 0, coachAt: 0, startLocal: 0 };
  var myMult = 100, ergOn = true, lastErgTarget = null;
  var live = { w: null, wAt: 0, cad: null, cadAt: 0, bpm: null, bpmAt: 0, balance: null, ws: [] };
  function pushW(w) { var t = Date.now(); live.w = w; live.wAt = t; live.ws.push({ t: t, w: w }); while (live.ws.length && t - live.ws[0].t > AVG_S * 1000) live.ws.shift(); }
  // Displayed and judged watts: 10 s average, restarted at each new interval so a change of target shows quickly.
  var AVG_S = 10;
  function wAvg() {
    var t = Date.now(), from = Math.max(t - AVG_S * 1000, game.stepAt || 0);
    var xs = live.ws.filter(function (x) { return x.t >= from; });
    if (!xs.length) xs = live.ws.slice(-1);
    return xs.length ? avg(xs.map(function (x) { return x.w; })) : null;
  }
  var game = { pts: 0, streak: 0, best: 0, lastIdx: -1, stepLog: [], ws: [], trace: [] };
  var transport = null;

  function elapsedNow() {
    if (me.role === "coach" || SOLO) return session.running ? session.elapsed + (Date.now() - session.startLocal) / 1000 : session.elapsed;
    return session.running ? session.elapsed + (Date.now() - session.recvAt) / 1000 : session.elapsed;
  }
  function current() {
    if (!session.steps) return null;
    var e = elapsedNow(), c = at(session.steps, e);
    c.elapsed = e; c.total = totalOf(session.steps);
    c.target = c.step ? Math.round(c.step.pct / 100 * me.ftp * session.mult / 100 * myMult / 100) : null;
    return c;
  }
  function targetFor(r, step) { return step ? step.pct / 100 * r.ftp * session.mult / 100 * (r.mult || 100) / 100 : null; }
  // ---------- scoring, shared by the rider and the coach screens ----------
  // ratio = 10 s average power (restarted each interval) / personal target; into = seconds since the interval started.
  var GRACE_S = 5; // the trainer needs a few seconds to change resistance
  function tolerance(stepPct) { return stepPct >= 106 ? 0.10 : 0.05; } // ±5% up to threshold, ±10% for VO2max and above
  // A coach's watt range is the target zone (never narrower than ±2.5 %); plain % steps use the tolerance.
  function tolFor(step, stepPct) {
    if (step && step.lo != null && step.hi != null && step.pct) return Math.max((step.hi - step.lo) / 2 / step.pct, 0.025);
    return tolerance(stepPct != null ? stepPct : step ? wp(step) : 100);
  }
  function judge(ratio, stepPct, into, noData, step) {
    if (noData) return "none";
    if (stepPct < 75) return "easy";
    if (into != null && into < GRACE_S) return "settle";
    if (ratio == null) return "none";
    var tol = tolFor(step, stepPct);
    if (ratio < 1 - tol) return "under";
    if (ratio > 1 + tol) return "over";
    return "on";
  }
  // points for one second -> {pts, streak}
  function pointsFor(st, ratio, streak, pedaling) {
    if (st === "on") { streak += 1; return { pts: 2 * Math.min(3, 1 + Math.floor(streak / 30) * 0.5), streak: streak }; }
    if (st === "settle" || st === "easy") return { pts: pedaling ? 1 : 0, streak: streak };
    if (st === "over") return { pts: 1, streak: 0 };
    if (st === "under") return { pts: ratio != null && ratio > 0.8 ? 1 : 0, streak: 0 };
    return { pts: 0, streak: 0 };
  }
  function bandClass(ratio, stepPct, step) { // colour of a % of target in lists
    if (ratio == null || stepPct == null || stepPct < 75) return "";
    var tol = tolFor(step, stepPct);
    return ratio < 1 - tol ? "under" : ratio > 1 + tol ? "over" : "on";
  }

  // ---------- transport ----------
  function connect() {
    var H = {
      m: function (p) {
        if (!p || !p.id || p.id === me.id) return;
        var r = riders[p.id] || (riders[p.id] = { hist: [], log: [] });
        r.name = String(p.name || "Rider").slice(0, 20); r.ftp = +p.ftp || 200; r.maxhr = +p.maxhr || 0; r.mult = +p.mult || 100;
        r.w = typeof p.w === "number" ? p.w : null; r.wa = typeof p.wa === "number" ? p.wa : r.w; r.hr = typeof p.hr === "number" ? p.hr : null; r.cad = typeof p.cad === "number" ? p.cad : null;
        r.fc = p.fc === "easy" || p.fc === "ok" || p.fc === "hard" ? p.fc : null;
        r.pts = +p.pts || 0; r.streak = +p.streak || 0; r.cam = !!p.cam; r.at = Date.now(); r.mode = p.mode === "feel" ? "feel" : "power";
        if (r.w != null) { r.hist.push(r.w); if (r.hist.length > 90) r.hist.shift(); }
        if (me.role === "coach") coachLog(p.id, r);
      },
      state: function (p) {
        if (me.role === "coach" || !p) return;
        if (session.ref !== (+p.ref || 0) && session.plan === p.plan) { session.ref = +p.ref || 0; session.steps = steps(p.plan, session.ref); }
        if (session.plan !== p.plan || (+p.elapsed || 0) < session.elapsed - 5) { session.plan = p.plan; session.ref = +p.ref || 0; session.steps = steps(p.plan, session.ref); game.lastIdx = -1; game.ws = []; game.trace = []; game.pts = 0; game.streak = 0; newTalk(); }
        session.elapsed = +p.elapsed || 0; session.running = !!p.running; session.mult = +p.mult || 100;
        session.recvAt = Date.now(); session.coachAt = Date.now(); session.coachName = String(p.coach || "Coach").slice(0, 20);
        coachVideoInfo(p);
      },
      video: function (p) { if (p) coachVideoInfo(p); },
      rtc: function (p) {
        if (!p || p.to !== me.id) return;
        if (p.type === "poffer" || p.type === "panswer") { if (me.role !== "coach") meshRtc(p); return; }
        if (me.role === "coach") coachRtc(p); else riderRtc(p);
      },
      talk: function (p) { if (p && me.role === "coach") { var r = riders[p.id]; if (r) r.talking = !!p.on; var card = $("rc-" + p.id); if (card) card.classList.toggle("talking", !!p.on); } },
      msg: function (p) { if (p && p.text && (!p.to || p.to === me.id)) toast((p.to ? "Private · " : "") + String(p.from || "Coach").slice(0, 20) + ": " + String(p.text).slice(0, 140), "coach"); },
      chat: function (p) { if (p && p.text) addChat(p); },
      cheer: function (p) { if (p && p.to === me.id) { toast(String(p.from || "Coach").slice(0, 20) + " cheers you on!", "cheer"); floatReact("clap", String(p.from || "Coach")); vibrate([60, 40, 60]); } },
      debrief: function (p) {
        if (!p || p.to !== me.id || me.role === "coach") return;
        $("debrief-text").textContent = String(p.text || "").slice(0, 3000);
        $("debrief-sheet").hidden = false; toast("Your coach sent your debrief", "coach");
      },
      adj: function (p) { if (p && p.to === me.id && me.role !== "coach") { myMult = Math.max(70, Math.min(130, +p.mult || 100)); lastErgTarget = null; toast("Your coach set your intensity to " + myMult + "%", "coach"); } },
      rpe: function (p) {
        if (!p || me.role !== "coach" || !riders[p.id]) return;
        var v = Math.round(+p.v), i = Math.round(+p.i);
        if (v >= 1 && v <= 10 && i >= 0) { (riders[p.id].rpe = riders[p.id].rpe || {})[i] = v; riders[p.id].lastRpe = v; }
      },
      react: function (p) { if (p && REACT[p.kind]) floatReact(p.kind, String(p.from || "").slice(0, 20)); }
    };
    function deliver(type, payload) { if (H[type]) H[type](payload); }
    if (LOCAL) {
      var bc = new BroadcastChannel("livelap-" + room);
      bc.onmessage = function (e) { deliver(e.data.type, e.data.payload); };
      setConn(true);
      return { send: function (type, payload) { bc.postMessage({ type: type, payload: payload }); } };
    }
    if (!SUPABASE_ANON_KEY || !window.supabase) { setConn(false, "Live server not configured"); return { send: function () {} }; }
    var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { realtime: { params: { eventsPerSecond: 30 } } });
    var ch = client.channel("livelap-" + room, { config: { broadcast: { self: false } } });
    Object.keys(H).forEach(function (ev) { ch.on("broadcast", { event: ev }, function (m) { deliver(ev, m.payload); }); });
    ch.subscribe(function (status) {
      if (status === "SUBSCRIBED") setConn(true);
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setConn(false, "Reconnecting…");
    });
    return { send: function (type, payload) { ch.send({ type: "broadcast", event: type, payload: payload }); } };
  }
  function setConn(ok, why) { var el = $("conn"); el.textContent = ok ? "Live" : (why || "Offline"); el.className = "pill " + (ok ? "live" : "warn"); }
  function send(t, p) { if (transport) transport.send(t, p); }

  // ---------- toasts, reactions, confetti ----------
  function toast(text, kind, onTap) {
    var el = $("msg"); el.textContent = text; el.className = "toast " + (kind || "") + (onTap ? " tap" : ""); el.hidden = false;
    el.onclick = onTap ? function () { el.onclick = null; el.hidden = true; onTap(); } : null;
    clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; el.onclick = null; }, onTap ? 12000 : 7000);
  }
  function floatReact(kind, from) {
    var box = $(me.role === "coach" ? "fx-c" : "fx-r"); if (!box || !REACT[kind]) return;
    var s = document.createElement("div"); s.className = "float";
    s.style.left = (10 + Math.random() * 70) + "%";
    s.innerHTML = '<span class="ic">' + REACT[kind][1] + "</span>";
    var n = document.createElement("small"); n.textContent = from || ""; s.appendChild(n);
    box.appendChild(s); setTimeout(function () { s.remove(); }, 2600);
  }
  function confetti() {
    var box = $("fx"); if (!box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (var i = 0; i < 50; i++) {
      var c = document.createElement("i"); c.className = "conf";
      c.style.left = Math.random() * 100 + "%"; c.style.background = ZC[i % 6];
      c.style.animationDelay = Math.random() * 0.4 + "s"; c.style.transform = "rotate(" + Math.random() * 360 + "deg)";
      box.appendChild(c); (function (x) { setTimeout(function () { x.remove(); }, 2600); })(c);
    }
  }
  var actx = null;
  function beep(f, d) {
    try {
      if (!actx) return;
      var o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = f; g.gain.value = 0.08; o.connect(g); g.connect(actx.destination);
      o.start(); o.stop(actx.currentTime + (d || 0.12));
    } catch (e) {}
  }
  document.addEventListener("click", function () { try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) {} }, { once: false });

  // ---------- chat ----------
  var chatLog = [];
  function addChat(p) {
    chatLog.push({ from: String(p.from || "Someone").slice(0, 20), text: String(p.text).slice(0, 200), coach: p.role === "coach", mine: p.id === me.id });
    if (chatLog.length > 50) chatLog.shift();
    var list = $(me.role === "coach" ? "chat-list-c" : "chat-list");
    list.innerHTML = chatLog.map(function (m) {
      return '<li class="' + (m.mine ? "me" : "") + (m.coach ? " coach" : "") + '"><b>' + esc(m.mine ? "You" : m.from) + (m.coach && !m.mine ? " · coach" : "") + "</b> " + esc(m.text) + "</li>";
    }).join("");
    list.scrollTop = list.scrollHeight;
    if (me.role !== "coach" && p.id !== me.id && $("chat-sheet").hidden) {
      unread++; $("chat-n").textContent = unread; $("chat-n").hidden = false;
    }
  }
  var unread = 0;
  function initSheets() {
    $("chat-btn").onclick = function () { $("chat-sheet").hidden = false; $("set-sheet").hidden = true; unread = 0; $("chat-n").hidden = true; var l = $("chat-list"); l.scrollTop = l.scrollHeight; };
    $("chat-close").onclick = function () { $("chat-sheet").hidden = true; };
    $("debrief-close").onclick = function () { $("debrief-sheet").hidden = true; };
    $("gear").hidden = false;
    $("gear").onclick = function () { renderRides(); $("set-sheet").hidden = !$("set-sheet").hidden; $("chat-sheet").hidden = true; };
    $("set-close").onclick = function () { $("set-sheet").hidden = true; };
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { $("chat-sheet").hidden = true; $("set-sheet").hidden = true; } });
  }
  function sendChat(text) {
    text = String(text || "").trim().slice(0, 200);
    if (!text) return;
    var p = { id: me.id, from: me.name, role: me.role, text: text };
    send("chat", p); addChat(p);
  }
  function initChat() {
    var sfx = me.role === "coach" ? "-c" : "";
    var input = $("chat-text" + sfx);
    $("chat-send" + sfx).onclick = function () { sendChat(input.value); input.value = ""; };
    input.onkeydown = function (e) { if (e.key === "Enter") { sendChat(input.value); input.value = ""; } };
    [].forEach.call(document.querySelectorAll("[data-quick]"), function (b) { b.onclick = function () { sendChat(b.getAttribute("data-quick")); }; });
  }

  // ---------- sensors ----------
  var power = null, hrm = null;
  function stale(t, ms) { return !t || Date.now() - t > (ms || 4000); }
  function sensorUi(kind, state, info) {
    var el = $(kind === "hr" ? "s-hr" : "s-pw");
    var label = { connecting: "Connecting…", connected: "Connected", reconnecting: "Reconnecting…", disconnected: "Not connected" }[state] || state;
    el.querySelector(".st").textContent = label + (info && info.name ? " · " + info.name : "");
    el.className = "sensor " + state;
    var ok = [$("s-pw"), $("s-hr")].filter(function (x) { return x.classList.contains("connected"); }).length;
    $("gear-dot").className = "sdot" + (ok === 2 ? " ok" : ok === 1 ? " part" : "");
    if (kind === "power") {
      $("erg-row").hidden = !(state === "connected" && info && info.erg);
      ergInfo = state === "connected" ? info || {} : null;
      if (state === "connected" && info) el.querySelector(".st").textContent += info.erg ? " · ERG ready (" + info.ergKind + ")" : " · no ERG";
    }
  }
  var ergInfo = null;
  function ergText() {
    if (!ergInfo) return "";
    if (!ergInfo.erg) return "No ERG: " + (ergInfo.ergWhy || "this trainer can't be controlled");
    if (!ergOn) return "ERG off · turn it on in Sensors";
    if (!session.running) return "ERG ready";
    return lastErgTarget ? "ERG on · trainer set to " + lastErgTarget + " W" : "ERG on";
  }
  function initSensors() {
    var B = window.LivelapBLE;
    power = new B.Link("power", {
      state: function (s, i) { sensorUi("power", s, i); },
      data: function (d) { var t = Date.now(); if (d.w != null) pushW(d.w); if (d.cad != null) { live.cad = d.cad; live.cadAt = t; } if (d.balance) live.balance = d.balance; },
      log: function (t) { toast(t); }
    });
    hrm = new B.Link("hr", {
      state: function (s, i) { sensorUi("hr", s, i); },
      data: function (d) { if (d.bpm != null) { live.bpm = d.bpm; live.bpmAt = Date.now(); } },
      log: function (t) { toast(t); }
    });
    $("c-pw").onclick = function () { power.pick(); };
    $("c-hr").onclick = function () { hrm.pick(); };
    $("erg").onchange = function () { ergOn = $("erg").checked; lastErgTarget = null; if (!ergOn) power.ergOff(); };
    if (!B.available() && !SIM) toast("No Bluetooth here: on iPhone open this page in Bluefy, on Android use Chrome.");
  }
  function simTick() {
    var c = current(), t = c && c.target ? c.target : me.ftp * 0.5, k = Date.now() / 1000, seed = me.id.charCodeAt(0) % 7;
    var drift = c && c.step && c.step.pct >= 100 ? 0.9 + seed * 0.025 : 0.98;
    live.cad = Math.round(86 + seed + 4 * Math.sin(k / 5)); live.cadAt = Date.now();
    if (me.mode === "feel") { // no power meter: heart rate only, a little under or over the band depending on the rider
      var pc = c && c.step ? Math.min(110, c.step.pct) : 50;
      live.bpm = Math.round((me.maxhr || 185) * (0.55 + 0.31 * pc / 110) + seed * 1.5 + 2 * Math.sin(k / 7)); live.bpmAt = Date.now();
      return;
    }
    pushW(Math.round(t * (drift + 0.06 * Math.sin(k / 3 + seed))));
    live.bpm = Math.round(105 + seed * 3 + (t / me.ftp) * 60); live.bpmAt = Date.now();
  }

  // =====================================================================
  // VIDEO (WebRTC star: each rider <-> coach). Riders open the connection.
  // =====================================================================
  var ICE = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };
  var rtc = { local: null, camOn: true, micOn: true, peers: {}, live: false, coachCam: true, coachId: null, pc: null, joined: false, cam: null, mic: null, lastOffer: 0, sound: false };
  var RTC_OK = !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  function rtcSend(to, type, data) { send("rtc", { from: me.id, to: to, type: type, data: data }); }
  function gathered(pc) {
    return new Promise(function (res) {
      if (pc.iceGatheringState === "complete") return res();
      var t = setTimeout(res, 2500);
      pc.addEventListener("icegatheringstatechange", function () { if (pc.iceGatheringState === "complete") { clearTimeout(t); res(); } });
    });
  }
  function desc(pc) { return { type: pc.localDescription.type, sdp: pc.localDescription.sdp }; }
  function errName(e) { return e && (e.name || e.message) || String(e); }
  function capVideo(pc, bps) {
    pc.getSenders().forEach(function (snd) {
      if (snd.track && snd.track.kind === "video" && snd.getParameters) {
        var prm = snd.getParameters(); if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
        prm.encodings[0].maxBitrate = bps; snd.setParameters(prm).catch(function () {});
      }
    });
  }
  function setToggle(btn, on, iconOn, iconOff, labelOn, labelOff) {
    btn.innerHTML = (on ? iconOn : iconOff) + "<span>" + (on ? labelOn : labelOff) + "</span>";
    btn.classList.toggle("on", !!on); btn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  // ----- coach -----
  function coachStartMedia() {
    if (!RTC_OK) { $("cam-state").textContent = "Video isn't supported in this browser. Use Chrome on a computer."; return; }
    $("cam-state").textContent = "Allow the camera and microphone…";
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } }, audio: { echoCancellation: true, noiseSuppression: true } })
      .then(function (s) {
        rtc.local = s; rtc.live = true; rtc.camOn = true; rtc.micOn = true;
        var v = $("cam-self"); v.srcObject = s; v.hidden = false;
        coachMediaUi(); coachBroadcast();
      }, function (e) { $("cam-state").textContent = "Camera blocked (" + errName(e) + "). Allow camera and microphone for this site."; });
  }
  function coachMediaUi() {
    var has = !!rtc.local;
    $("cam-go").hidden = has; $("cam-tools").hidden = !has;
    setToggle($("t-cam"), rtc.camOn, I.cam, I.camOff, "Camera on", "Camera off");
    setToggle($("t-mic"), rtc.micOn, I.mic, I.micOff, "Mic on", "Muted");
    $("cam-self").classList.toggle("dim", !rtc.camOn);
    var n = Object.keys(rtc.peers).filter(function (id) { return rtc.peers[id].pc.connectionState === "connected"; }).length;
    $("cam-state").textContent = has ? "Live · " + n + (n === 1 ? " rider connected" : " riders connected") : "Turn on your camera so riders see and hear you.";
  }
  function coachToggle(kind) {
    if (!rtc.local) return;
    var on = kind === "video" ? (rtc.camOn = !rtc.camOn) : (rtc.micOn = !rtc.micOn);
    rtc.local.getTracks().forEach(function (t) { if (t.kind === kind) t.enabled = on; });
    coachMediaUi(); coachBroadcast();
  }
  function dropPeer(id) {
    var e = rtc.peers[id]; if (!e) return;
    try { e.pc.close(); } catch (x) {}
    delete rtc.peers[id];
    var card = $("rc-" + id); if (card) { card.classList.remove("cam"); card.querySelector("video").srcObject = null; }
    coachMediaUi();
  }
  function coachRtc(p) {
    if (p.type !== "offer" || !rtc.local || !p.data || !p.data.desc) return;
    var name = String(p.data.name || "Rider").slice(0, 20);
    if (rtc.peers[p.from]) dropPeer(p.from);
    else if (Object.keys(rtc.peers).length >= 8) return;
    var pc = new RTCPeerConnection(ICE), entry = { pc: pc, mic: !!p.data.mic };
    rtc.peers[p.from] = entry;
    if (!riders[p.from]) riders[p.from] = { name: name, ftp: 200, hist: [], log: [], at: Date.now() };
    var card = ensureCard(p.from);
    card.querySelector(".mici").innerHTML = p.data.mic ? I.mic : I.micOff;
    var vS = new MediaStream(), aS = new MediaStream();
    pc.ontrack = function (ev) {
      if (ev.track.kind === "video") { vS.addTrack(ev.track); var v = card.querySelector("video"); v.srcObject = vS; v.play().catch(function () {}); card.classList.toggle("cam", !!p.data.cam); }
      else { aS.addTrack(ev.track); var a = card.querySelector("audio"); a.srcObject = aS; a.play().catch(function () {}); }
    };
    pc.onconnectionstatechange = function () {
      if (pc.connectionState === "connected") capVideo(pc, 600000);
      if ((pc.connectionState === "failed" || pc.connectionState === "closed") && rtc.peers[p.from] === entry) dropPeer(p.from);
      coachMediaUi();
    };
    pc.setRemoteDescription(p.data.desc).then(function () {
      return Promise.all(pc.getTransceivers().map(function (tr) {
        var kind = tr.receiver && tr.receiver.track && tr.receiver.track.kind;
        var track = rtc.local.getTracks().filter(function (t) { return t.kind === kind; })[0];
        if (!track) return null;
        tr.direction = "sendrecv";
        return tr.sender.replaceTrack(track);
      }));
    }).then(function () { return pc.createAnswer(); }).then(function (a) { return pc.setLocalDescription(a); })
      .then(function () { return gathered(pc); }).then(function () { rtcSend(p.from, "answer", desc(pc)); })
      .catch(function (e) { $("cam-state").textContent = "Video error with " + name + ": " + errName(e); });
  }

  // ----- rider -----
  function coachVideoInfo(p) {
    if (me.role === "coach") return;
    var was = rtc.live;
    rtc.live = !!p.live; rtc.coachCam = p.cam !== false;
    if (p.cid) rtc.coachId = String(p.cid).slice(0, 20);
    if (!rtc.live && rtc.pc) { try { rtc.pc.close(); } catch (x) {} rtc.pc = null; }
    if (rtc.live && !was) toast("The coach is live on camera", "coach");
    riderMediaUi();
  }
  function riderConnect() {
    if (rtc.pc) { try { rtc.pc.close(); } catch (x) {} }
    rtc.pc = null;
    if (!rtc.joined || !rtc.live || !rtc.coachId) { riderMediaUi(); return; }
    var pc = new RTCPeerConnection(ICE); rtc.pc = pc; rtc.lastOffer = Date.now();
    if (rtc.cam) pc.addTrack(rtc.cam.getVideoTracks()[0], rtc.cam); else pc.addTransceiver("video", { direction: "recvonly" });
    if (rtc.mic) pc.addTrack(rtc.mic.getAudioTracks()[0], rtc.mic); else pc.addTransceiver("audio", { direction: "recvonly" });
    var remote = new MediaStream();
    pc.ontrack = function (ev) {
      remote.addTrack(ev.track);
      var v = $("cam-coach"); if (v.srcObject !== remote) v.srcObject = remote;
      v.muted = !rtc.sound; v.play().catch(function () {});
    };
    pc.onconnectionstatechange = function () { if (pc.connectionState === "connected") capVideo(pc, 300000); riderMediaUi(); };
    pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).then(function () { return gathered(pc); })
      .then(function () { if (rtc.pc === pc) rtcSend(rtc.coachId, "offer", { desc: desc(pc), name: me.name, cam: !!rtc.cam, mic: !!rtc.mic }); })
      .catch(function (e) { $("video-status").textContent = "Video error: " + errName(e); });
    riderMediaUi();
  }
  function riderRtc(p) {
    if (p.type === "answer" && rtc.pc && rtc.pc.signalingState === "have-local-offer") rtc.pc.setRemoteDescription(p.data).catch(function (e) { $("video-status").textContent = "Video error: " + errName(e); });
  }
  function riderTick() {
    riderMediaUi();
    if (!rtc.joined || !rtc.live || !rtc.coachId) return;
    var st = rtc.pc ? rtc.pc.connectionState : "none";
    if (st === "connected") return;
    if (!rtc.pc || st === "failed" || st === "closed" || Date.now() - rtc.lastOffer > 12000) riderConnect();
  }
  function riderCam() {
    if (rtc.cam) {
      rtc.cam.getTracks().forEach(function (t) { t.stop(); }); rtc.cam = null;
      selfTile(); riderConnect(); meshReset(); return;
    }
    if (!RTC_OK) return;
    $("video-status").textContent = "Allow the camera…";
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 } } }).then(function (s) {
      rtc.cam = s; if (!rtc.joined) { rtc.joined = true; rtc.sound = true; }
      selfTile(); riderConnect(); meshReset();
    }, function (e) { $("video-status").textContent = "Camera blocked (" + errName(e) + "). Allow it in the browser settings."; });
  }
  // Push-to-talk: the mic is sent to the coach muted, and opens only while the button is held.
  var talking = false;
  function setTalk(on) {
    if (!rtc.mic) return;
    talking = !!on;
    rtc.mic.getAudioTracks().forEach(function (t) { t.enabled = talking; });
    $("v-mic").classList.toggle("talking", talking);
    send("talk", { id: me.id, on: talking });
    riderMediaUi();
  }
  function riderMicSetup() {
    if (rtc.mic || !RTC_OK) return;
    $("video-status").textContent = "Allow the microphone…";
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) {
      s.getAudioTracks().forEach(function (t) { t.enabled = false; });
      rtc.mic = s; if (!rtc.joined) { rtc.joined = true; rtc.sound = true; }
      riderConnect(); toast("Hold the Talk button to speak to the coach");
    }, function (e) { $("video-status").textContent = "Microphone blocked (" + errName(e) + "). Allow it in the browser settings."; });
  }
  function riderMediaUi() {
    var st = rtc.pc ? rtc.pc.connectionState : "new";
    var connected = st === "connected";
    $("vid-off").hidden = rtc.joined && connected && rtc.coachCam;
    $("vid-off").textContent = !RTC_OK ? "Video isn't supported in this browser" : !rtc.live ? "The coach's camera is off" : !rtc.joined ? "Tap Watch to see the coach" : st === "failed" ? "Video blocked by this network. Live data still works." : !connected ? "Connecting to the coach…" : "The coach turned the camera off";
    setToggle($("v-watch"), rtc.joined, I.eye, I.eye, "Watching", "Watch");
    setToggle($("v-sound"), rtc.sound, I.sound, I.soundOff, "Sound on", "Sound off");
    setToggle($("v-cam"), !!rtc.cam, I.cam, I.camOff, "Camera on", "Camera off");
    setToggle($("v-mic"), talking, I.mic, I.micOff, talking ? "Talking…" : "Hold to talk", rtc.mic ? "Hold to talk" : "Enable talk");
    $("v-mic").classList.toggle("talking", talking);
    $("v-watch").disabled = !rtc.live;
    $("video-status").textContent = !rtc.live ? "" : connected ? (talking ? "The coach hears you" : "") : rtc.joined ? "Connecting…" : "";
  }
  function initRiderVideo() {
    $("v-watch").onclick = function () { if (!RTC_OK) return; rtc.joined = !rtc.joined; if (rtc.joined) { rtc.sound = true; } riderConnect(); meshReset(); };
    $("v-sound").onclick = function () { rtc.sound = !rtc.sound; var v = $("cam-coach"); v.muted = !rtc.sound; v.play().catch(function () {}); riderMediaUi(); };
    $("v-cam").onclick = riderCam;
    var mic = $("v-mic");
    mic.onclick = function () { if (!rtc.mic) riderMicSetup(); };
    function down(e) { if (!rtc.mic) return; e.preventDefault(); setTalk(true); }
    function up() { if (talking) setTalk(false); }
    mic.addEventListener("pointerdown", down); mic.addEventListener("pointerup", up); mic.addEventListener("pointerleave", up); mic.addEventListener("pointercancel", up);
    mic.addEventListener("keydown", function (e) { if ((e.key === " " || e.key === "Enter") && rtc.mic && !talking) { e.preventDefault(); setTalk(true); } });
    mic.addEventListener("keyup", function (e) { if (e.key === " " || e.key === "Enter") up(); });
    mic.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    setInterval(riderTick, 2000);
    setInterval(meshTick, 2000);
    riderMediaUi();
  }

  // ----- rider <-> rider thumbnails (direct, video only, only from riders with their camera on) -----
  var MESH_MAX = 6;
  var mesh = {}; // other rider id -> {pc, sig, at}
  function meshSig(otherCam) { return (rtc.cam ? "1" : "0") + (otherCam ? "1" : "0"); }
  function meshClose(id) { var m = mesh[id]; if (!m) return; try { m.pc.close(); } catch (x) {} delete mesh[id]; var t = $("pt-" + id); if (t) { t.classList.remove("cam"); t.querySelector("video").srcObject = null; } }
  function meshReset() { Object.keys(mesh).forEach(meshClose); }
  function meshTick() {
    var now = Date.now();
    var others = Object.keys(riders).filter(function (id) { return now - (riders[id].at || 0) < 10000; });
    Object.keys(mesh).forEach(function (id) { if (others.indexOf(id) < 0 || !rtc.joined) meshClose(id); });
    if (!rtc.joined || !RTC_OK) return;
    others.slice(0, MESH_MAX).forEach(function (id) {
      var r = riders[id], want = !!rtc.cam || !!r.cam, m = mesh[id];
      if (!want) { if (m) meshClose(id); return; }
      if (me.id > id) return; // the rider with the smaller id opens the connection
      var sig = meshSig(r.cam), st = m ? m.pc.connectionState : "none";
      if (m && m.sig === sig && (st === "connected" || now - m.at < 12000)) return;
      meshOffer(id, sig);
    });
  }
  function meshPc(id) {
    var pc = new RTCPeerConnection(ICE);
    pc.ontrack = function (ev) {
      var t = tileFor(id); if (!t) return;
      var v = t.querySelector("video"); v.srcObject = ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]); v.play().catch(function () {});
      t.classList.add("cam");
      ev.track.onmute = function () { t.classList.remove("cam"); }; ev.track.onunmute = function () { t.classList.add("cam"); };
    };
    pc.onconnectionstatechange = function () { if (pc.connectionState === "connected") capVideo(pc, 150000); if (pc.connectionState === "failed") meshClose(id); };
    return pc;
  }
  function meshOffer(id, sig) {
    meshClose(id);
    var pc = meshPc(id); mesh[id] = { pc: pc, sig: sig, at: Date.now() };
    if (rtc.cam) pc.addTrack(rtc.cam.getVideoTracks()[0], rtc.cam); else pc.addTransceiver("video", { direction: "recvonly" });
    pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).then(function () { return gathered(pc); })
      .then(function () { if (mesh[id] && mesh[id].pc === pc) rtcSend(id, "poffer", { desc: desc(pc) }); }).catch(function () {});
  }
  function meshRtc(p) {
    if (!rtc.joined || !RTC_OK) return;
    if (p.type === "poffer") {
      meshClose(p.from);
      var pc = meshPc(p.from); mesh[p.from] = { pc: pc, sig: "answer", at: Date.now() };
      pc.setRemoteDescription(p.data.desc).then(function () {
        var tr = pc.getTransceivers()[0];
        if (tr && rtc.cam) { tr.direction = "sendrecv"; return tr.sender.replaceTrack(rtc.cam.getVideoTracks()[0]); }
      }).then(function () { return pc.createAnswer(); }).then(function (a) { return pc.setLocalDescription(a); })
        .then(function () { return gathered(pc); }).then(function () { rtcSend(p.from, "panswer", desc(pc)); }).catch(function () {});
    } else if (p.type === "panswer") {
      var m = mesh[p.from];
      if (m && m.pc.signalingState === "have-local-offer") m.pc.setRemoteDescription(p.data).catch(function () {});
    }
  }

  // =====================================================================
  // RIDER SCREEN
  // =====================================================================
  var RING = 2 * Math.PI * 88;
  function renderRider() {
    var now = Date.now();
    var w = stale(live.wAt) ? null : live.w, cad = stale(live.cadAt) ? null : live.cad, bpm = stale(live.bpmAt) ? null : live.bpm;
    var c = current(), coachGone = !SOLO && (!session.coachAt || now - session.coachAt > 6000);
    var ready = !!(c && !coachGone);
    $("wait").hidden = ready; $("ride").hidden = !ready;
    $("r-w").textContent = w == null ? "--" : Math.round(wAvg());
    $("r-cad").textContent = cad == null ? "--" : cad;
    $("r-hr").textContent = bpm == null ? "--" : bpm;
    $("r-hr").parentNode.style.display = me.mode === "feel" && bpm == null ? "none" : "";
    $("r-cad").parentNode.style.display = me.mode === "feel" && cad == null ? "none" : "";
    $("r-check").hidden = !(c && c.step && !c.done && session.running);
    var hz = hrZone(bpm, me.maxhr);
    $("r-hrz").textContent = hz ? "Z" + hz + " · " + Math.round(bpm / me.maxhr * 100) + "% max" : "heart rate";
    $("r-pts").textContent = Math.round(game.pts);
    $("r-streak").textContent = me.mode === "feel" ? (game.streak >= 60 ? Math.floor(game.streak / 60) + " min with the group" : "ride with the group = points") : game.streak >= 5 ? game.streak + " s streak" : "on target = points";
    $("r-streak").classList.toggle("hot", game.streak >= 30);
    $("r-mult").textContent = myMult + "%";
    var L = load(game.ws, me.ftp);
    $("r-np").textContent = L.np ? L.np : "--";
    $("r-if").textContent = L.if_ ? L.if_.toFixed(2) : "--";
    $("r-tss").textContent = L.tss != null ? L.tss : "--";
    $("r-avg").textContent = game.ws.length ? Math.round(avg(game.ws)) : "--";
    $("r-bal").textContent = live.balance ? "L " + live.balance.left + " / R " + live.balance.right : "";
    if (!c) { renderBoard(w, { step: null, target: null }); return; }
    var zi = c.step ? zoneIdx(c.step.pct) : 0;
    $("athlete").style.setProperty("--glow", ZC[zi]);
    if (c.done) {
      $("r-iname").textContent = "Session complete"; $("r-count").textContent = "0:00"; $("r-target").textContent = "--";
      var LL = load(game.ws, me.ftp);
      $("r-next").textContent = "Great work. " + Math.round(game.pts) + " Lap points" + (LL.np ? " · NP " + LL.np + " W · IF " + LL.if_.toFixed(2) + " · TSS " + LL.tss : "") + "."; $("r-state").textContent = "Done"; $("r-state").className = "state on";
      ring(1, "on");
    } else if (me.mode === "feel") {
      var lv = EF.level(c.step.pct), rg = EF.hrRange(lv, me.maxhr), fs = EF.state(c.step, c.into, bpm, me.maxhr), nl = c.next ? EF.level(c.next.pct) : null;
      var band = rg ? rg[0] + "-" + rg[1] + " bpm" : "";
      $("r-iname").textContent = c.step.name + " · Level " + lv.n;
      $("r-zone").textContent = lv.name; $("r-zone").style.background = ZC[zi];
      $("r-count").textContent = clock(c.remaining);
      $("r-count").classList.toggle("final", c.remaining <= 5 && session.running);
      $("r-iprog").style.width = Math.min(100, c.into / c.step.dur * 100) + "%";
      $("r-w").textContent = lv.rpe;
      $("r-next").textContent = nl ? "Next · " + c.next.name + " · " + clock(c.next.dur) + " · Level " + nl.n + ", " + nl.name.toLowerCase() + (c.next.cad ? " · " + cadTxt(c.next) : "") : "Last interval, give it all";
      var fl = { easy: "Easy · " + lv.talk.toLowerCase(), settle: lv.talk + (band ? " · aim " + band : ""), feel: lv.talk, on: "Right in the zone · " + band, build: "A little more · aim " + band, high: "Ease off a little · aim " + band }[fs];
      if (!session.running) fl = SOLO ? "Paused" : "Paused by the coach";
      $("r-state").textContent = fl; $("r-state").className = "state " + fs;
      ring(c.into / c.step.dur * 1.5, fs);
    } else {
      $("r-iname").textContent = c.step.name + " · " + Math.round(c.step.pct) + "% FTP";
      $("r-zone").textContent = ZN[zi]; $("r-zone").style.background = ZC[zi];
      $("r-count").textContent = clock(c.remaining);
      $("r-count").classList.toggle("final", c.remaining <= 5 && session.running);
      $("r-iprog").style.width = Math.min(100, c.into / c.step.dur * 100) + "%";
      $("r-target").textContent = wTxt(c.step, me.ftp, session.mult / 100 * myMult / 100);
      $("r-next").textContent = c.next ? "Next · " + c.next.name + " · " + clock(c.next.dur) + " · " + wTxt(c.next, me.ftp, session.mult / 100 * myMult / 100) + " W" + (c.next.cad ? " · " + cadTxt(c.next) : "") : "Last interval, give it all";
      var a3 = w == null ? null : wAvg();
      var ratio = a3 == null ? null : a3 / c.target;
      var st = judge(ratio, wp(c.step), c.into, w == null, c.step);
      var label = { on: "On target", under: "Push +" + Math.max(1, Math.round(c.target - a3)) + " W", over: "Ease off −" + Math.max(1, Math.round(a3 - c.target)) + " W", easy: "Easy, recover", settle: "Settle in · " + wTxt(c.step, me.ftp, session.mult / 100 * myMult / 100) + " W", none: "No power data" }[st];
      if (!session.running) label = SOLO ? "Paused" : "Paused by the coach";
      $("r-state").textContent = label; $("r-state").className = "state " + st;
      ring(ratio == null ? 0 : ratio, st, wp(c.step) >= 75 ? tolFor(c.step) : null);
      if (me.mode !== "feel" && ergOn && power && (power.control || power.fec) && c.target && c.target !== lastErgTarget && session.running) { lastErgTarget = c.target; power.setErg(c.target); }
    }
    $("r-erg").textContent = me.mode === "feel" ? "" : ergText();
    $("r-coach").textContent = SOLO ? "Solo ride · tips from the Livelap co-coach" : "with " + (session.coachName || "Coach");
    if (SOLO) {
      $("s-pause").textContent = c.done ? "My debrief" : session.running ? "Pause" : "Resume";
      $("s-skip").style.display = c.done ? "none" : ""; $("s-end").textContent = c.done ? "New workout" : "End";
    }
    $("r-cue").hidden = !(c.step && c.step.cue); $("r-cue").textContent = c.step && c.step.cue ? c.step.cue : "";
    $("r-cadt").textContent = c.step && c.step.cad ? "cadence · target " + cadTxt(c.step) : "cadence";
    $("r-notes").textContent = planNotes(session.plan);
    // essentials on top of the coach video
    if (c.done) { $("o-iname").textContent = "Session complete"; $("o-count").textContent = ""; $("o-state").hidden = true; }
    else {
      $("o-iname").textContent = c.step.name + " · " + (me.mode === "feel" ? "Level " + EF.level(c.step.pct).n : Math.round(c.step.pct) + "%") + (c.step.cue ? " · " + c.step.cue : "");
      $("o-lv").textContent = "L" + EF.level(c.step.pct).n; $("o-rpe").textContent = EF.level(c.step.pct).rpe + "/10";
      $("o-count").textContent = clock(c.remaining);
      $("o-state").hidden = false; $("o-state").textContent = $("r-state").textContent; $("o-state").className = $("r-state").className;
    }
    $("o-w").textContent = w == null ? "--" : Math.round(wAvg() || w);
    $("o-target").textContent = c.step ? wTxt(c.step, me.ftp, session.mult / 100 * myMult / 100) : "--";
    renderProfile($("r-profile"), c, game.trace);
    renderBoard(w, c);
  }
  // Gauge: full circle = 150 % of target. zone = half-width of the target zone (null: no zone, e.g. recovery).
  function ringPos(r) { return Math.max(0, Math.min(1, r / 1.5)); }
  function ring(ratio, st, zone) {
    var f = ringPos(ratio);
    var arc = $("ring-arc"), band = $("ring-band");
    if (zone) {
      var a = ringPos(1 - zone), b = ringPos(1 + zone);
      band.style.display = ""; band.style.strokeDasharray = (b - a) * RING + " " + RING; band.style.strokeDashoffset = String(-a * RING);
      $("tick-lo").setAttribute("transform", "rotate(" + (360 * a + 90) + " 100 100)");
      $("tick-hi").setAttribute("transform", "rotate(" + (360 * b + 90) + " 100 100)");
      $("tick-lo").style.display = $("tick-hi").style.display = "";
    } else { band.style.display = "none"; $("tick-lo").style.display = $("tick-hi").style.display = "none"; }
    arc.style.strokeDashoffset = String(RING * (1 - f));
    arc.setAttribute("class", "arc " + st);
  }
  var lastRanks = {};
  function tileFor(id) {
    var t = $("pt-" + id);
    if (t) return t;
    t = document.createElement("div"); t.className = "pt"; t.id = "pt-" + id;
    t.innerHTML = '<video playsinline autoplay muted></video><span class="ini"></span><span class="rk"></span><span class="pp"></span><span class="nm"></span><span class="pc"></span>';
    t.querySelector("video").setAttribute("playsinline", "");
    $("strip").appendChild(t);
    return t;
  }
  function selfTile() {
    var t = tileFor("me"); t.classList.add("you");
    var v = t.querySelector("video");
    if (rtc.cam) { if (v.srcObject !== rtc.cam) { v.srcObject = rtc.cam; v.play().catch(function () {}); } t.classList.add("cam"); }
    else { v.srcObject = null; t.classList.remove("cam"); }
  }
  function renderBoard(w, c) {
    var now = Date.now();
    var rows = Object.keys(riders).filter(function (id) { return now - riders[id].at < 15000; }).map(function (id) {
      var r = riders[id], t = targetFor(r, c.step), a = r.wa != null ? r.wa : avg(r.hist.slice(-3));
      return { id: id, tile: id, name: r.name, feel: r.mode === "feel", pct: r.mode !== "feel" && a != null && t ? a / t : null, pts: r.pts || 0, streak: r.streak || 0 };
    });
    var mine = w == null ? null : wAvg();
    rows.push({ id: me.id, tile: "me", name: me.name || "You", you: true, feel: me.mode === "feel", pct: me.mode !== "feel" && mine != null && c.target ? mine / c.target : null, pts: game.pts, streak: game.streak });
    rows.sort(function (a, b) { return b.pts - a.pts; });
    var keep = {};
    rows.forEach(function (r, i) {
      var t = tileFor(r.tile); keep[t.id] = 1;
      var prev = lastRanks[r.id], cls = bandClass(r.pct, c.step ? wp(c.step) : null, c.step);
      t.className = "pt" + (r.you ? " you" : "") + (cls ? " " + cls : "") + (t.classList.contains("cam") ? " cam" : "");
      t.style.order = String(i);
      var ini = t.querySelector(".ini"); ini.textContent = initials(r.name); ini.style.background = ZC[(r.name.charCodeAt(0) || 0) % 6];
      t.querySelector(".rk").innerHTML = (i + 1) + (prev == null || prev === i ? "" : prev > i ? '<span class="mv up">▲</span>' : '<span class="mv down">▼</span>');
      t.querySelector(".pp").textContent = Math.round(r.pts);
      t.querySelector(".nm").textContent = r.you ? "You" : r.name;
      var pc = t.querySelector(".pc"); pc.textContent = r.feel ? "Feel" : r.pct == null ? "--" : Math.round(r.pct * 100) + "%"; pc.className = "pc " + cls;
    });
    [].forEach.call($("strip").children, function (t) { if (!keep[t.id]) { var id = t.id.slice(3); meshClose(id); t.remove(); } });
    lastRanks = {}; rows.forEach(function (r, i) { lastRanks[r.id] = i; });
    $("r-riders").textContent = rows.length + (rows.length > 1 ? " riders" : " rider");
  }
  // once per second: points, streak, interval celebration
  function riderSecond() {
    var c = current();
    if (!c || !session.running) return;
    var w = stale(live.wAt) ? null : live.w;
    if (c.done) { celebrate(); talkEnd(); return; }
    if (game.lastIdx !== -1 && c.i !== game.lastIdx) celebrate();
    if (c.i !== game.lastIdx) { game.lastIdx = c.i; game.stepAt = Date.now(); game.stepLog = []; game.stepPct = wp(c.step); game.stepLv = c.step.pct; game.stepName = c.step.name; setFeelCheck(null); vibrate(120); beep(880, 0.2); }
    if (c.remaining <= 3.5 && c.remaining > 0.5) beep(660, 0.08);
    var a3 = w == null ? null : wAvg();
    var ratio = a3 == null ? null : a3 / c.target;
    var hrNow = stale(live.bpmAt) ? null : live.bpm;
    var st = me.mode === "feel" ? EF.state(c.step, c.into, hrNow, me.maxhr) : judge(ratio, wp(c.step), c.into, w == null, c.step);
    game.ws.push(w || 0);
    game.trace.push({ e: c.elapsed, p: w == null ? null : w / me.ftp * 100, hr: hrNow });
    if (game.trace.length > 7200) game.trace.shift();
    game.stepLog.push(st);
    if (SOLO) { solo.log.push({ e: Math.round(c.elapsed), i: c.i, into: c.into, w: w, hr: hrNow, cad: stale(live.cadAt) ? null : live.cad, t: Math.round(c.target) }); if (solo.log.length > 7200) solo.log.shift(); }
    var got = me.mode === "feel" ? { pts: EF.points(st), streak: game.streak + 1 } : pointsFor(st, ratio, game.streak, !!w);
    game.pts += got.pts; game.streak = got.streak;
    if (!talk) newTalk();
    recordSecond(c);
    deliver(talk.tick(talkSample(c)));
    game.best = Math.max(game.best, game.streak);
  }
  function celebrate() {
    if (!game.stepLog || !game.stepLog.length || game.stepPct < 75) { game.stepLog = []; return; }
    var judged = game.stepLog.filter(function (s) { return s !== "settle"; });
    if (!judged.length && me.mode !== "feel") { game.stepLog = []; return; }
    var on = judged.filter(function (s) { return s === "on"; }).length, pct = judged.length ? Math.round(on / judged.length * 100) : 0;
    $("cel-title").textContent = game.stepName + " done";
    game.rpeFor = game.lastIdx;
    if (me.mode === "feel") {
      $("cel-pct").textContent = "Done"; $("cel-pct").className = "word";
      $("cel-sub").textContent = "Level " + EF.level(game.stepLv).n + " completed · tap your effort for +" + EF.RPE_BONUS + " points";
      pct = 100;
    } else {
      $("cel-pct").textContent = pct + "%"; $("cel-pct").className = "";
      $("cel-sub").textContent = pct >= 80 ? "on target · great control" : pct >= 50 ? "on target · keep it steady" : "on target · next one, find your rhythm";
    }
    $("cel").hidden = false; clearTimeout(celebrate.t); celebrate.t = setTimeout(function () { $("cel").hidden = true; }, 9000);
    if (pct >= 70) confetti();
    vibrate([80, 60, 80]);
    game.stepLog = [];
  }

  // =====================================================================
  // COACH SCREEN
  // =====================================================================
  var selected = null;
  function coachLog(id, r) {
    var c = current();
    if (!c || c.done || !session.running) return;
    r.log.push({ e: Math.round(c.elapsed), i: c.i, into: c.into, w: r.w, hr: r.hr, cad: r.cad, t: Math.round(targetFor(r, c.step)) });
    if (r.log.length > 7200) r.log.shift();
  }
  function groupTrace() { // average of every rider, second by second, power as % of each rider's FTP
    var by = {};
    Object.keys(riders).forEach(function (id) {
      var r = riders[id];
      (r.log || []).forEach(function (x) {
        var b = by[x.e] || (by[x.e] = { p: 0, n: 0, hr: 0, nh: 0 });
        if (x.w != null) { b.p += x.w / r.ftp * 100; b.n++; }
        if (x.hr) { b.hr += x.hr; b.nh++; }
      });
    });
    return Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).map(function (e) {
      var b = by[e]; return { e: e, p: b.n ? b.p / b.n : null, hr: b.nh ? b.hr / b.nh : null };
    });
  }
  function riderStats(r) {
    var ws = r.log.map(function (x) { return x.w || 0; }), hrs = r.log.filter(function (x) { return x.hr; }).map(function (x) { return x.hr; });
    var cads = r.log.filter(function (x) { return x.cad; }).map(function (x) { return x.cad; });
    var judged = r.log.map(function (x, k) { // same rule as the rider: 3 s average, settle-in seconds not judged
      var s = session.steps[x.i]; if (!s || !x.t) return null;
      var win = r.log.slice(Math.max(0, k - 2), k + 1).filter(function (y) { return y.w != null; });
      var a3 = win.length ? avg(win.map(function (y) { return y.w; })) : null;
      return judge(a3 == null ? null : a3 / x.t, wp(s), x.into, x.w == null, s);
    }).filter(function (st) { return st === "on" || st === "under" || st === "over" || st === "none"; });
    var work = judged, onT = judged.filter(function (st) { return st === "on"; }).length;
    var zones = [0, 0, 0, 0, 0, 0]; ws.forEach(function (w) { zones[zoneIdx(w / r.ftp * 100)]++; });
    var L = load(ws, r.ftp);
    return {
      secs: r.log.length, avgW: ws.length ? Math.round(avg(ws)) : null, np: L.np, if_: L.if_, tss: L.tss, kj: Math.round(ws.reduce(function (a, b) { return a + b; }, 0) / 1000),
      avgHr: hrs.length ? Math.round(avg(hrs)) : null, maxHr: hrs.length ? Math.max.apply(null, hrs) : null, avgCad: cads.length ? Math.round(avg(cads)) : null,
      comp: r.mode !== "feel" && work.length ? Math.round(onT / work.length * 100) : null, zones: zones
    };
  }
  function intervalTable(r) {
    return session.steps.map(function (s, i) {
      var xs = r.log.filter(function (x) { return x.i === i; });
      if (!xs.length) return null;
      var aw = avg(xs.map(function (x) { return x.w || 0; })), at_ = avg(xs.map(function (x) { return x.t; }));
      var hr = xs.filter(function (x) { return x.hr; }).map(function (x) { return x.hr; }), cd = xs.filter(function (x) { return x.cad; }).map(function (x) { return x.cad; });
      return { rpe: r.rpe && r.rpe[i], lv: EF.level(s.pct).n, name: s.name, pct: wp(s), t: Math.round(at_), w: Math.round(aw), r: at_ ? Math.round(aw / at_ * 100) : null, hr: hr.length ? Math.round(avg(hr)) : null, cad: cd.length ? Math.round(avg(cd)) : null };
    }).filter(Boolean);
  }
  function ensureCard(id) {
    var card = $("rc-" + id);
    if (card) return card;
    card = document.createElement("div"); card.className = "rc"; card.id = "rc-" + id;
    card.innerHTML =
      '<div class="rv"><video playsinline autoplay muted></video><audio autoplay></audio>' +
      '<div class="avatar"></div>' +
      '<div class="ov-top"><b class="nm"></b><span class="mici"></span><span class="chip"></span></div>' +
      '<div class="ov-bot"><span class="pct">--</span><span class="wt"></span></div><div class="hl"></div></div>' +
      '<canvas class="spark" width="300" height="56"></canvas>' +
      '<div class="kv"><div><small>Heart rate</small><b class="k-hr">--</b></div><div><small>Cadence</small><b class="k-cad">--</b></div><div><small class="l-ftp">NP · IF</small><b class="k-ftp">--</b></div>' +
      '<div><small>This interval</small><b class="k-int">--</b></div><div><small>On target · session</small><b class="k-comp">--</b></div><div><small>Lap points</small><b class="k-pts">--</b></div></div>' +
      '<div class="acts"><button data-a="cheer">Cheer</button><button data-a="down" aria-label="Lower this rider\'s intensity">−5%</button><span class="k-mult">100%</span><button data-a="up" aria-label="Raise this rider\'s intensity">+5%</button><button data-a="mute">Mute</button><button data-a="detail" class="p">Details</button></div>';
    card.querySelector("video").setAttribute("playsinline", "");
    card.setAttribute("data-id", id);
    $("grid").appendChild(card);
    return card;
  }
  function drawSpark(cv, r, c) {
    var ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    var xs = r.log.slice(-90); if (xs.length < 2) return;
    if (r.mode === "feel") { // heart rate instead of power
      var hm = r.maxhr || 200, hy = function (v) { return H - 4 - (v - hm * 0.4) / (hm * 0.6) * (H - 8); };
      ctx.strokeStyle = PC.hr; ctx.lineWidth = 2; ctx.beginPath(); var st0 = false;
      xs.forEach(function (x, i) { if (!x.hr) return; if (st0) ctx.lineTo(i / 89 * W, hy(x.hr)); else { ctx.moveTo(i / 89 * W, hy(x.hr)); st0 = true; } }); ctx.stroke();
      return;
    }
    var max = Math.max.apply(null, xs.map(function (x) { return Math.max(x.w || 0, x.t || 0); }).concat([r.ftp * 1.2]));
    var X = function (i) { return i / 89 * W; }, Y = function (v) { return H - 4 - v / max * (H - 8); };
    ctx.strokeStyle = PC.curEdge; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.beginPath();
    xs.forEach(function (x, i) { if (i) ctx.lineTo(X(i), Y(x.t)); else ctx.moveTo(X(i), Y(x.t)); }); ctx.stroke();
    ctx.setLineDash([]); ctx.strokeStyle = PC.power; ctx.lineWidth = 2; ctx.beginPath();
    xs.forEach(function (x, i) { if (i) ctx.lineTo(X(i), Y(x.w || 0)); else ctx.moveTo(X(i), Y(x.w || 0)); }); ctx.stroke();
  }
  function renderCoach() {
    var now = Date.now(), c = current();
    $("c-start").textContent = !session.steps || (!session.running && elapsedNow() === 0) ? "Start session" : session.running ? "Pause" : (c && c.done ? "Restart" : "Resume");
    $("c-mult").textContent = session.mult + "%";
    if (c && !c.done) {
      $("c-iname").textContent = c.step.name + " · " + Math.round(c.step.pct) + "% FTP · L" + EF.level(c.step.pct).n + (c.step.cad ? " · " + cadTxt(c.step) : "") + (c.step.cue ? " · " + c.step.cue : ""); $("c-count").textContent = clock(c.remaining);
      $("c-next").textContent = c.next ? "Next · " + c.next.name + " · " + clock(c.next.dur) + " · " + Math.round(c.next.pct) + "% FTP · L" + EF.level(c.next.pct).n : "Last interval";
    } else if (c && c.done) { $("c-iname").textContent = "Session complete"; $("c-count").textContent = "0:00"; $("c-next").textContent = "Open a rider's details for the debrief."; }
    else { $("c-iname").textContent = "Not started"; $("c-count").textContent = "--:--"; $("c-next").textContent = "Pick a workout, share the link, then start."; }
    if (c) renderProfile($("c-profile"), c, groupTrace());
    var ids = Object.keys(riders).filter(function (id) { return now - riders[id].at < 60000 || rtc.peers[id]; });
    var counts = { on: 0, under: 0, over: 0, none: 0, easy: 0, settle: 0, feel: 0, build: 0, high: 0 }, comps = [], hot = [];
    ids.forEach(function (id) {
      var r = riders[id], card = ensureCard(id), isStale = now - (r.at || 0) > 5000;
      var t = c && c.step ? targetFor(r, c.step) : null, a = r.wa != null ? r.wa : avg((r.hist || []).slice(-3));
      var ratio = a != null && t ? a / t : null;
      var feel = r.mode === "feel";
      var st = feel ? (isStale ? "none" : c && c.step ? EF.state(c.step, c.into, r.hr, r.maxhr) : "easy")
        : c && c.step ? judge(ratio, wp(c.step), c.into, isStale || r.w == null, c.step) : (isStale ? "none" : "easy");
      var hrHigh = r.maxhr && r.hr && r.hr >= 0.95 * r.maxhr;
      counts[st]++;
      var s = r.log && r.log.length ? riderStats(r) : null;
      if (s && s.comp != null) comps.push(s.comp);
      if (hrHigh) hot.push(r.name + " · heart rate " + r.hr + " (" + Math.round(r.hr / r.maxhr * 100) + "% max)");
      else if (st === "under" && c && c.step) hot.push(r.name + " · " + Math.round(ratio * 100) + "% of target");
      else if (st === "none" && c && session.running) hot.push(r.name + " · no power data");
      card.className = "rc " + (hrHigh ? "hr" : st) + (card.classList.contains("cam") ? " cam" : "") + (selected === id ? " sel" : "") + (r.talking ? " talking" : "");
      card.querySelector(".chip").dataset.talk = r.talking ? "1" : "";
      card.style.order = String((hrHigh ? 0 : { none: 1, under: 2, over: 3, build: 3, high: 3, on: 4, feel: 4, easy: 5, settle: 5 }[st]) * 100 + (r.name || "").charCodeAt(0) % 100);
      card.querySelector(".nm").textContent = r.name;
      card.querySelector(".avatar").textContent = initials(r.name);
      card.querySelector(".chip").textContent = r.talking ? "Talking" : hrHigh ? "HR high" : r.fc ? { easy: "Says: too easy", ok: "Says: just right", hard: "Says: too hard" }[r.fc] : { on: feel ? "In HR range" : "On target", under: "Under", over: "Over", none: "No data", easy: "Easy", settle: "Settling in", feel: "By feel", build: "Below HR range", high: "Above HR range" }[st];
      var flv = c && c.step ? EF.level(c.step.pct) : null, frg = flv ? EF.hrRange(flv, r.maxhr) : null;
      card.querySelector(".pct").textContent = feel ? (flv ? "L" + flv.n : "--") : ratio == null ? "--" : Math.round(ratio * 100) + "%";
      card.querySelector(".wt").textContent = feel ? (r.hr ? r.hr : "--") + (frg ? " / " + frg[0] + "-" + frg[1] : "") + " bpm" : (r.wa == null ? "--" : r.wa) + (t ? " / " + Math.round(t) : "") + " W";
      var hz = hrZone(r.hr, r.maxhr);
      card.querySelector(".k-hr").textContent = r.hr ? r.hr + (hz ? " · Z" + hz : "") : "--";
      card.querySelector(".k-cad").textContent = r.cad == null ? "--" : r.cad + " rpm";
      card.querySelector(".l-ftp").textContent = feel ? "Last effort" : "NP · IF";
      card.querySelector(".k-ftp").textContent = feel ? (r.lastRpe ? r.lastRpe + " / 10" : "--") : s && s.np ? s.np + " W · " + s.if_.toFixed(2) : "after 30 s";
      var itab = c && c.step && r.log ? r.log.filter(function (x) { return x.i === c.i; }) : [];
      var iavg = itab.length ? avg(itab.map(function (x) { return x.w || 0; })) : null, it = itab.length ? avg(itab.map(function (x) { return x.t; })) : null;
      var ihr = itab.filter(function (x) { return x.hr; });
      card.querySelector(".k-int").textContent = feel ? (ihr.length ? Math.round(avg(ihr.map(function (x) { return x.hr; }))) + " bpm" : "--") : iavg != null && it ? Math.round(iavg) + " W · " + Math.round(iavg / it * 100) + "%" : "--";
      card.querySelector(".k-comp").textContent = s && s.comp != null ? s.comp + "%" : "--";
      card.querySelector(".k-pts").textContent = Math.round(r.pts || 0) + (r.streak >= 30 ? " · streak" : "");
      card.querySelector(".k-mult").textContent = (r.mult || 100) + "%";
      [].forEach.call(card.querySelectorAll('[data-a="down"],[data-a="up"],.k-mult'), function (el) { el.hidden = feel; });
      drawSpark(card.querySelector(".spark"), r, c);
    });
    Object.keys(riders).forEach(function (id) { if (ids.indexOf(id) < 0) { var el = $("rc-" + id); if (el) el.remove(); } });
    $("grid-empty").hidden = ids.length > 0;
    var easy = c && c.step && wp(c.step) < 75;
    $("g-riders").textContent = ids.length;
    $("g-on").textContent = easy ? "easy" : counts.on + " / " + ids.length;
    $("g-comp").textContent = comps.length ? Math.round(avg(comps)) + "%" : "--";
    $("g-alerts").innerHTML = hot.length ? hot.slice(0, 4).map(function (h) { return "<li>" + esc(h) + "</li>"; }).join("") : "<li class=\"muted\">Nothing to flag</li>";
    if (selected) renderDetail();
  }
  function renderDetail() {
    var r = riders[selected];
    if (!r) { closeDetail(); return; }
    $("d-name").textContent = r.name;
    $("d-meta").textContent = (r.mode === "feel" ? "Rides by feel" : "FTP " + r.ftp + " W") + (r.maxhr ? " · max HR " + r.maxhr : "") + (r.mode === "feel" ? "" : " · intensity " + (r.mult || 100) + "%");
    var s = r.log.length ? riderStats(r) : null;
    var kv = [["Time", s ? clock(s.secs) : "--"], ["Avg power", s && s.avgW != null ? s.avgW + " W" : "--"], ["Normalized (NP)", s && s.np ? s.np + " W" : "after 30 s"], ["IF", s && s.if_ ? s.if_.toFixed(2) : "--"], ["TSS", s && s.tss != null ? String(s.tss) : "--"],
      ["Work", s ? s.kj + " kJ" : "--"], ["On target", s && s.comp != null ? s.comp + "%" : "--"], ["Avg HR", s && s.avgHr ? s.avgHr + " bpm" : "--"],
      ["Max HR", s && s.maxHr ? s.maxHr + " bpm" : "--"], ["Avg cadence", s && s.avgCad ? s.avgCad + " rpm" : "--"]];
    $("d-kv").innerHTML = kv.map(function (x) { return "<div><small>" + x[0] + "</small><b>" + x[1] + "</b></div>"; }).join("");
    var z = s ? s.zones : [0, 0, 0, 0, 0, 0], zt = z.reduce(function (a, b) { return a + b; }, 0) || 1;
    $("d-zones").innerHTML = z.map(function (n, i) { return n ? '<i style="flex:' + n + ";background:" + ZC[i] + '" title="' + ZN[i] + " " + Math.round(n / zt * 100) + '%"></i>' : ""; }).join("");
    $("d-zl").textContent = z.map(function (n, i) { return n ? "Z" + (i + 1) + " " + Math.round(n / zt * 100) + "%" : null; }).filter(Boolean).join(" · ");
    drawDetail($("d-chart"), r);
    var rows = intervalTable(r);
    $("d-table").innerHTML = "<tr><th>Interval</th><th>Level</th><th>Target</th><th>Avg</th><th>% target</th><th>HR</th><th>Cad.</th><th>Effort</th></tr>" + rows.map(function (x) {
      var cls = bandClass(x.r == null ? null : x.r / 100, x.pct);
      return "<tr><td>" + esc(x.name) + "</td><td>L" + x.lv + "</td><td>" + x.t + " W</td><td>" + x.w + " W</td><td class=\"" + cls + "\">" + (x.r == null ? "--" : x.r + "%") + "</td><td>" + (x.hr || "--") + "</td><td>" + (x.cad || "--") + "</td><td>" + (x.rpe ? x.rpe + "/10" : "--") + "</td></tr>";
    }).join("");
    var db = window.CoCoach && session.steps ? window.CoCoach.debrief(r, session.steps, me.name) : null;
    $("d-tip").textContent = db ? db.head + (db.ftpNote ? ". " + db.ftpNote : "") + " Next: " + db.tip : tipFor(r, s, rows);
  }
  function tipFor(r, s, rows) {
    if (!s || !rows.length) return "Data appears as soon as the rider pedals during the session.";
    var work = rows.filter(function (x) { return x.pct >= 75 && x.r != null; });
    var last = work[work.length - 1];
    if (r.maxhr && s.maxHr && s.maxHr >= 0.95 * r.maxhr) return "Heart rate reached " + Math.round(s.maxHr / r.maxhr * 100) + "% of max: check in, and consider −5%.";
    if (last && last.r < 90) return "Below target on " + last.name + " (" + last.r + "%). The FTP may be set too high: try −5% for this rider.";
    if (last && last.r > 110) return "Above target on " + last.name + " (" + last.r + "%). The FTP may be too low: suggest a test or +5%.";
    if (s.avgCad && s.avgCad < 80) return "Low cadence (" + s.avgCad + " rpm on average): encourage a lighter gear, 85–95 rpm.";
    if (s.comp != null && s.comp >= 85) return "Very steady (" + s.comp + "% on target). Good moment for a personal cheer.";
    return "Steady so far. Watch the next work interval.";
  }
  function drawDetail(cv, r) {
    var dpr = window.devicePixelRatio || 1, Wc = cv.clientWidth || 600, Hc = 200;
    if (cv.width !== Wc * dpr) { cv.width = Wc * dpr; cv.height = Hc * dpr; }
    var ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, Wc, Hc);
    var tot = totalOf(session.steps || [{ dur: 60 }]), xs = r.log;
    var max = Math.max(r.ftp * 1.5, Math.max.apply(null, xs.map(function (x) { return x.w || 0; }).concat([0])));
    var X = function (e) { return 32 + e / tot * (Wc - 40); }, Y = function (v) { return Hc - 20 - v / max * (Hc - 30); };
    ctx.fillStyle = "#93a3b8"; ctx.font = "11px sans-serif";
    [0.5, 1, 1.5].forEach(function (f) { var y = Y(r.ftp * f); ctx.fillText(Math.round(r.ftp * f) + "", 0, y + 4); ctx.strokeStyle = "#1d2b40"; ctx.beginPath(); ctx.moveTo(32, y); ctx.lineTo(Wc - 8, y); ctx.stroke(); });
    var e0 = 0;
    (session.steps || []).forEach(function (s) { // target blocks
      var t = s.pct / 100 * r.ftp * session.mult / 100 * (r.mult || 100) / 100;
      ctx.fillStyle = PC.done; ctx.fillRect(X(e0) + 0.75, Y(t), Math.max(0, X(e0 + s.dur) - X(e0) - 1.5), Hc - 20 - Y(t)); e0 += s.dur;
    });
    if (xs.length > 1) {
      ctx.strokeStyle = PC.power; ctx.lineWidth = 1.6; ctx.beginPath();
      xs.forEach(function (x, i) { var px = X(x.e), py = Y(x.w || 0); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); ctx.stroke();
      var hx = xs.filter(function (x) { return x.hr; });
      if (hx.length > 1) {
        var hmax = r.maxhr || 200;
        ctx.strokeStyle = PC.hr; ctx.lineWidth = 1.2; ctx.beginPath();
        hx.forEach(function (x, i) { var px = X(x.e), py = Hc - 20 - x.hr / hmax * (Hc - 30); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); ctx.stroke();
      }
    }
    ctx.fillStyle = "#93a3b8"; ctx.fillText("power (orange) · target (blocks) · heart rate (red)", 32, Hc - 4);
  }
  function openDetail(id) { selected = id; $("detail").hidden = false; renderDetail(); }
  function closeDetail() { selected = null; $("detail").hidden = true; }

  function coachBroadcast() {
    send("video", { live: !!rtc.local, cam: rtc.camOn, cid: me.id });
    if (!session.steps) return;
    var e = elapsedNow();
    if (session.running && e >= totalOf(session.steps)) { session.elapsed = totalOf(session.steps); session.running = false; }
    send("state", { plan: session.plan, ref: session.ref || 0, elapsed: elapsedNow(), running: session.running, mult: session.mult, coach: me.name, live: !!rtc.local, cam: rtc.camOn, cid: me.id });
  }
  // ---------- co-coach: live cues and debriefs ----------
  var cool = {}, cueSig = null, drafts = {}, sentDb = {}, autoOpened = false;
  function coachCues() {
    if (!window.CoCoach) return;
    var now = Date.now(), c = current();
    var list = Object.keys(riders).filter(function (id) { return now - (riders[id].at || 0) < 20000; }).map(function (id) {
      var r = riders[id];
      return { id: id, name: r.name, mode: r.mode, rpe: r.rpe, ftp: r.ftp, maxhr: r.maxhr, mult: r.mult, log: r.log || [], hr: r.hr, cad: r.cad, stale: session.running && now - (r.at || 0) > 8000 };
    });
    var cs = c && !c.done ? window.CoCoach.cues(list, { steps: session.steps, cur: c, running: session.running }) : [];
    cs = cs.filter(function (x) { return !(cool[x.id + ":" + x.type] > now) && !(cool[x.id + ":*"] > now); }).slice(0, 4);
    var sig = cs.map(function (x) { return x.id + x.type + x.text; }).join("|");
    if (sig === cueSig) return;
    cueSig = sig;
    var ul = $("cues");
    if (!cs.length) { ul.innerHTML = '<li class="muted">' + (c && c.step && wp(c.step) >= 75 ? "Everyone is on track." : "Suggestions appear here during work intervals.") + "</li>"; return; }
    ul.innerHTML = cs.map(function (x) {
      var n = esc(String(x.name).split(" ")[0]), b = "";
      if (x.action === "msg" && x.msg) b += '<button class="p" data-cue="msg">Send to ' + n + "</button>";
      if (x.action === "down") b += '<button class="p" data-cue="down">−5% for ' + n + "</button>";
      b += '<button data-cue="cheer">Cheer</button><button data-cue="dismiss">Dismiss</button>';
      return '<li class="cue ' + x.type + '" data-id="' + esc(x.id) + '" data-type="' + x.type + '" data-msg="' + esc(x.msg || "") + '"><i></i><div><div class="ct">' + esc(x.text) + "</div>" +
        (x.msg ? '<div class="cm">Message: “' + esc(x.msg) + "”</div>" : "") + '<div class="ca">' + b + "</div></div></li>";
    }).join("");
  }
  function cueAction(ev) {
    var b = ev.target.closest("button[data-cue]"), li = ev.target.closest("li.cue"); if (!b || !li) return;
    var id = li.getAttribute("data-id"), type = li.getAttribute("data-type"), msg = li.getAttribute("data-msg"), r = riders[id], a = b.getAttribute("data-cue"), now = Date.now();
    if (!r) return;
    if (a === "msg") { send("msg", { to: id, text: msg, from: me.name || "Coach" }); toast("Sent to " + r.name + ": " + msg); cool[id + ":" + type] = now + 120000; }
    else if (a === "down") {
      r.mult = Math.max(70, (r.mult || 100) - 5); send("adj", { to: id, mult: r.mult });
      if (msg) send("msg", { to: id, text: msg, from: me.name || "Coach" });
      toast(r.name + "'s intensity: " + r.mult + "%"); cool[id + ":*"] = now + 180000;
    }
    else if (a === "cheer") { send("cheer", { to: id, from: me.name || "Coach" }); toast("Cheer sent to " + r.name); cool[id + ":" + type] = now + 300000; }
    else { cool[id + ":" + type] = now + 180000; }
    cueSig = null; coachCues();
  }
  function renderDebriefs(focusId) {
    if (!window.CoCoach || !session.steps) { $("db-list").innerHTML = '<p class="muted">Start a session first: debriefs are written from each rider\'s data.</p>'; return; }
    var ids = Object.keys(riders).filter(function (id) { return (riders[id].log || []).length; });
    if (!ids.length) { $("db-list").innerHTML = '<p class="muted">No rider data yet.</p>'; return; }
    $("db-list").innerHTML = "";
    ids.forEach(function (id) {
      var r = riders[id], d = window.CoCoach.debrief(r, session.steps, me.name);
      var box = document.createElement("div"); box.className = "dbi"; box.id = "dbi-" + id;
      var h = document.createElement("div"); h.innerHTML = "<b></b><div class=\"small muted\"></div>";
      h.querySelector("b").textContent = r.name; h.querySelector("div").textContent = d.head;
      var ta = document.createElement("textarea"); ta.id = "db-text-" + id; ta.value = drafts[id] != null ? drafts[id] : d.text; ta.setAttribute("aria-label", "Debrief for " + r.name);
      ta.oninput = function () { drafts[id] = ta.value; };
      var row = document.createElement("div"); row.className = "row";
      var btn = document.createElement("button"); btn.className = "p"; btn.textContent = sentDb[id] ? "Send again" : "Send to " + r.name;
      var st = document.createElement("span"); st.className = "sent"; st.textContent = sentDb[id] ? "Sent" : "";
      btn.onclick = function () { sendDebrief(id, ta.value); btn.textContent = "Send again"; st.textContent = "Sent"; };
      row.appendChild(btn); row.appendChild(st);
      box.appendChild(h); box.appendChild(ta); box.appendChild(row);
      $("db-list").appendChild(box);
    });
    if (focusId && $("dbi-" + focusId)) $("dbi-" + focusId).scrollIntoView({ block: "start" });
  }
  function sendDebrief(id, text) {
    text = String(text || "").trim(); if (!text) return;
    send("debrief", { to: id, text: text.slice(0, 3000), from: me.name || "Coach" });
    sentDb[id] = true; toast("Debrief sent to " + (riders[id] ? riders[id].name : "rider"));
  }
  function openDebriefs(focusId) { $("debriefs").hidden = false; renderDebriefs(focusId); }
  function initCoCoach() {
    $("cues").onclick = cueAction;
    $("db-open").onclick = function () { openDebriefs(); };
    $("db-close").onclick = function () { $("debriefs").hidden = true; };
    $("db-all").onclick = function () {
      var n = 0;
      [].forEach.call(document.querySelectorAll("#db-list textarea"), function (ta) { var id = ta.id.slice(8); if (!sentDb[id]) { sendDebrief(id, ta.value); n++; } });
      renderDebriefs(); toast(n ? n + " debriefs sent" : "All debriefs were already sent");
    };
    $("d-debrief").onclick = function () { var id = selected; closeDetail(); openDebriefs(id); };
    setInterval(function () {
      coachCues();
      var c = current();
      if (c && c.done && !autoOpened && Object.keys(riders).length) { autoOpened = true; openDebriefs(); toast("Session complete: review and send the debriefs"); }
      if (c && !c.done) autoOpened = false;
    }, 2000);
  }
  function initCoach() {
    initCoCoach();
    var sel = $("c-plan");
    sel.innerHTML = Object.keys(PLANS).map(function (k) { return '<option value="' + k + '">' + PLANS[k].name + "</option>"; }).join("");
    $("c-refw").hidden = !PLANS[sel.value].ref; $("c-notes").textContent = planNotes(sel.value);
    function load(k) {
      session.plan = k; session.ref = PLANS[k].ref ? (+$("c-ref").value || PLANS[k].ref) : 0; session.steps = steps(k, session.ref);
      $("c-refw").hidden = !PLANS[k].ref; $("c-notes").textContent = planNotes(k); session.elapsed = 0; delete $("c-profile").dataset.plan; Object.keys(riders).forEach(function (id) { riders[id].log = []; }); }
    $("c-start").onclick = function () {
      var c = current();
      if (!session.steps || (c && c.done)) { load(sel.value); session.running = true; session.startLocal = Date.now(); }
      else if (session.running) { session.elapsed = elapsedNow(); session.running = false; }
      else { session.running = true; session.startLocal = Date.now(); }
      coachBroadcast();
    };
    sel.onchange = function () { if (PLANS[sel.value].ref) $("c-ref").value = PLANS[sel.value].ref; if (!session.running) { load(sel.value); coachBroadcast(); } else { $("c-refw").hidden = !PLANS[sel.value].ref; } };
    $("c-ref").onchange = function () {
      var v = Math.max(80, Math.min(500, parseInt($("c-ref").value, 10) || 0)); if (!v || !PLANS[session.plan] || !PLANS[session.plan].ref) return;
      $("c-ref").value = v; session.ref = v; session.steps = steps(session.plan, v); delete $("c-profile").dataset.plan; coachBroadcast();
    };
    function shift(sec) { if (!session.steps) return; session.elapsed = Math.max(0, elapsedNow() + sec); session.startLocal = Date.now(); coachBroadcast(); }
    $("c-add").onclick = function () { shift(-30); };
    $("c-skip").onclick = function () { var c = current(); if (c && !c.done) shift(c.remaining); };
    $("c-down").onclick = function () { session.mult = Math.max(70, session.mult - 5); coachBroadcast(); };
    $("c-up").onclick = function () { session.mult = Math.min(130, session.mult + 5); coachBroadcast(); };
    $("c-send").onclick = function () { var t = $("c-text").value.trim(); if (!t) return; send("msg", { text: t, from: me.name || "Coach" }); toast("Sent to everyone: " + t); $("c-text").value = ""; };
    $("cam-go").onclick = coachStartMedia;
    $("t-cam").onclick = function () { coachToggle("video"); };
    $("t-mic").onclick = function () { coachToggle("audio"); };
    $("grid").onclick = function (ev) {
      var b = ev.target.closest("button"), card = ev.target.closest(".rc"); if (!card) return;
      var id = card.getAttribute("data-id"), r = riders[id]; if (!r) return;
      var a = b ? b.getAttribute("data-a") : "detail";
      if (a === "cheer") { send("cheer", { to: id, from: me.name || "Coach" }); toast("Cheer sent to " + r.name); }
      else if (a === "down" || a === "up") { r.mult = Math.max(70, Math.min(130, (r.mult || 100) + (a === "up" ? 5 : -5))); send("adj", { to: id, mult: r.mult }); toast(r.name + "'s intensity: " + r.mult + "%"); }
      else if (a === "mute") { var au = card.querySelector("audio"); au.muted = !au.muted; b.textContent = au.muted ? "Unmute" : "Mute"; }
      else if (a === "detail") openDetail(id);
    };
    $("d-close").onclick = closeDetail;
    $("d-send").onclick = function () { var t = $("d-text").value.trim(); if (!t || !selected) return; send("msg", { to: selected, text: t, from: me.name || "Coach" }); toast("Sent to " + riders[selected].name + ": " + t); $("d-text").value = ""; };
    $("d-cheer").onclick = function () { if (selected) { send("cheer", { to: selected, from: me.name || "Coach" }); toast("Cheer sent"); } };
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (selected) closeDetail(); $("debriefs").hidden = true; } });
    coachMediaUi();
  }

  // ---------- shared: workout profile ----------
  // Heights of the target blocks and of the overlay share one scale: % of FTP.
  function pctH(pct) { return Math.max(0, Math.min(100, (pct - 30) / 0.9)); }
  // Workout chart: target blocks in one color (done / current / ahead), actual power and heart rate on top.
  var PC = { ahead: "#1a2638", done: "#3a5c88", cur: "#5683bd", curEdge: "#a9c8f0", power: "#ff8a2a", hr: "#ff5a5a" };
  function renderProfile(el, c, trace) {
    var st = session.steps;
    if (!st) { el.innerHTML = ""; return; }
    var tot = totalOf(st);
    if (!el.querySelector("canvas")) el.innerHTML = '<canvas class="trace" aria-hidden="true"></canvas>';
    drawWorkout(el.querySelector("canvas"), st, tot, c, trace || []);
    var sfx = me.role === "coach" ? "-c" : "";
    $("t-done" + sfx).textContent = clock(Math.min(c.elapsed, tot));
    $("t-left" + sfx).textContent = clock(Math.max(0, tot - c.elapsed));
  }
  // trace: [{e: seconds into the workout, p: power in % of FTP, hr: bpm}]
  function drawWorkout(cv, st, tot, c, trace) {
    var dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    var X = function (e) { return e / tot * W; }, Y = function (h) { return H - h / 100 * H; };
    var now = c ? c.elapsed : 0, t0 = 0;
    st.forEach(function (s, i) {
      var x0 = X(t0), x1 = X(t0 + s.dur), y = Y(Math.max(14, pctH(s.pct))), cur = c && !c.done && c.i === i;
      var gap = Math.min(1.5, (x1 - x0) / 4);
      ctx.fillStyle = cur ? PC.cur : PC.ahead; ctx.fillRect(x0 + gap / 2, y, x1 - x0 - gap, H - y);
      var doneTo = Math.min(x1, X(now));
      if (doneTo > x0 && !cur) { ctx.fillStyle = PC.done; ctx.fillRect(x0 + gap / 2, y, Math.max(0, doneTo - x0 - gap), H - y); }
      if (cur) { ctx.strokeStyle = PC.curEdge; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + gap / 2 + 0.75, y + 0.75, x1 - x0 - gap - 1.5, H - y - 1.5); }
      t0 += s.dur;
    });
    function line(vals, color, width) {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = "round"; ctx.beginPath();
      var on = false, lastE = -9;
      trace.forEach(function (x, i) {
        var v = vals[i];
        if (v == null || x.e - lastE > 5) on = false;
        if (v != null) { var px = X(x.e), py = Y(v); if (on) ctx.lineTo(px, py); else { ctx.moveTo(px, py); on = true; } }
        lastE = x.e;
      });
      ctx.stroke();
    }
    if (trace.length > 1) {
      var hr = trace.map(function (x) { return x.hr ? Math.max(0, Math.min(100, (x.hr - 80) / 1.2)) : null; });
      var pw = trace.map(function (x, i) { // 3 s smoothing so the line reads at a glance
        var a = trace.slice(Math.max(0, i - 2), i + 1).filter(function (y) { return y.p != null; });
        return a.length ? pctH(a.reduce(function (t, y) { return t + y.p; }, 0) / a.length) : null;
      });
      line(hr, PC.hr, 1.5);
      line(pw, PC.power, 2.2);
    }
    if (c) { ctx.fillStyle = "#f3f6fa"; ctx.fillRect(Math.min(W - 2, X(now)) - 1, 0, 2, H); }
  }

  // ---------- co-coach voice (talk.js): banner + spoken words ----------
  var talk = null, voiceOn = store("ll-voice") === "on"; // banner only by default; voice is opt-in (Sensors)
  function newTalk() { talk = window.CoTalk ? window.CoTalk.create({ name: me.name }) : null; game.ended = false; game.rec = null; game.saved = null; if ($("debrief-dl")) $("debrief-dl").hidden = true; }
  function speak(text) {
    if (!voiceOn || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    try {
      var u = new SpeechSynthesisUtterance(text); u.lang = "en-US"; u.rate = 1.05;
      var v = speechSynthesis.getVoices().filter(function (x) { return /^en-US/i.test(x.lang); })[0]; if (v) u.voice = v;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) {}
  }
  function unlockVoice() { try { if (window.speechSynthesis && window.SpeechSynthesisUtterance) { var u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } } catch (e) {} }
  function setMult(d, why) { myMult = Math.max(70, Math.min(130, myMult + d)); lastErgTarget = null; if (why) toast(why, "coach"); }
  function deliver(m) {
    if (!m) return;
    if (m.action === "down" || m.action === "downSession") setMult(-5);
    if (m.action === "up") setMult(5);
    if (m.action === "offerDown") toast(m.text + " Tap here to accept.", "coach", function () { setMult(-5, "Done: 5% off. Nice and smooth."); speak("Done. 5% off."); });
    else toast(m.text, "coach");
    speak(m.text);
  }
  function talkSample(c) {
    var w = stale(live.wAt) ? null : live.w, a = w == null ? null : wAvg(), hr = stale(live.bpmAt) ? null : live.bpm;
    var lv = c.step ? EF.level(c.step.pct) : null, rest = session.steps.slice(c.i + 1), mult = session.mult / 100 * myMult / 100;
    var toWork = null, t0 = c.remaining;
    if (c.step && !(wp(c.step) >= 75)) { for (var k = 0; k < rest.length; k++) { if (wp(rest[k]) >= 75) { toWork = t0; break; } t0 += rest[k].dur; } }
    return { t: Math.round(c.elapsed), total: totalOf(session.steps), running: session.running, i: c.i, step: c.step, next: c.next, into: c.into, remaining: c.remaining,
      mode: me.mode, w: w, avg: a, ratio: a == null || !c.target ? null : a / c.target, tol: c.step ? tolFor(c.step) : 0.05, target: c.target,
      nextTgt: c.next ? wTxt(c.next, me.ftp, mult) : null, cad: stale(live.cadAt) ? null : live.cad, hr: hr, maxhr: me.maxhr, beginner: me.mode === "feel",
      level: lv, nextLevel: c.next ? EF.level(c.next.pct) : null, band: lv ? EF.hrRange(lv, me.maxhr) : null, live: !SOLO, toWork: toWork,
      lastWorkDone: game.lastIdx >= 0 && !rest.some(function (x) { return wp(x) >= 75; }) && !(c.step && wp(c.step) >= 75) };
  }
  function talkEnd() {
    if (!talk || game.ended) return;
    game.ended = true;
    saveRide();
    var text = talk.end(window.Rides ? window.Rides.weekMinutes(loadRides(), Date.now()) : 0);
    setTimeout(function () { toast(text, "coach"); speak(text); }, 1500);
  }

  // ---------- ride history (this browser only) and export for Strava / Garmin / TrainingPeaks ----------
  function loadRides() { try { return JSON.parse(store("ll-rides") || "[]"); } catch (e) { return []; } }
  function keepRides(list) {
    var R = window.Rides;
    try { localStorage.setItem("ll-rides", JSON.stringify(R.prune(list))); return true; } catch (e) {}
    try { localStorage.setItem("ll-rides", JSON.stringify(R.prune(list, 4))); return true; } catch (e) { return false; }
  }
  function recordSecond(c) {
    if (!c || c.done) return;
    var now = Date.now(), r = game.rec || (game.rec = { start: now, ts: [], w: [], hr: [], cad: [] });
    var t = Math.round((now - r.start) / 1000);
    if (r.ts.length && t <= r.ts[r.ts.length - 1]) return;
    r.ts.push(t); r.w.push(stale(live.wAt) ? null : live.w); r.hr.push(stale(live.bpmAt) ? null : live.bpm); r.cad.push(stale(live.cadAt) ? null : live.cad);
  }
  function saveRide() {
    var r = game.rec;
    if (!window.Rides || !r || r.ts.length < 60 || game.saved) return game.saved || null;
    var ride = { id: me.id + "-" + r.start, start: r.start, name: (PLANS[session.plan] || {}).name || "Ride", mode: me.mode, ftp: me.ftp,
      ts: r.ts, w: r.w, hr: r.hr, cad: r.cad, pts: Math.round(game.pts) };
    ride.sum = window.Rides.summary(ride);
    var list = loadRides(); list.push(ride);
    if (!keepRides(list)) toast("This ride couldn't be saved: the browser's storage is full.");
    game.saved = ride; renderRides();
    if ($("debrief-dl")) $("debrief-dl").hidden = false;
    return ride;
  }
  function downloadRide(ride) {
    var R = window.Rides, text = R.toTcx(ride), name = R.fileName(ride), type = "application/vnd.garmin.tcx+xml";
    try {
      var file = new File([text], name, { type: type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(function () {}); return; }
    } catch (e) {}
    try {
      var url = URL.createObjectURL(new Blob([text], { type: type })), a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    } catch (e) { toast("Download isn't supported in this browser."); }
  }
  function renderRides() {
    var ul = $("rides"); if (!ul || !window.Rides) return;
    var list = loadRides().slice().reverse();
    if (!list.length) { ul.innerHTML = '<li class="muted small">Your finished rides appear here (on this phone only).</li>'; return; }
    ul.innerHTML = list.map(function (r) {
      var s = r.sum || window.Rides.summary(r), d = new Date(r.start);
      var when = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + " · " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      var stats = [Math.round(s.secs / 60) + " min", s.np ? "NP " + s.np + " W" : null, s.tss != null ? "TSS " + s.tss : null, s.avgHr ? "HR " + s.avgHr : null, r.pts ? r.pts + " pts" : null].filter(Boolean).join(" · ");
      return '<li><div><b>' + esc(r.name) + '</b><div class="small muted">' + esc(when) + "</div><div class=\"small\">" + esc(stats) + "</div></div>" +
        '<div class="rbtn">' + (r.ts ? '<button data-dl="' + esc(r.id) + '">.tcx</button>' : '<span class="small muted">summary only</span>') +
        '<button data-del="' + esc(r.id) + '" aria-label="Delete this ride">Delete</button></div></li>';
    }).join("");
  }
  function initRides() {
    $("rides").onclick = function (ev) {
      var b = ev.target.closest("button"); if (!b) return;
      var id = b.getAttribute("data-dl") || b.getAttribute("data-del"), list = loadRides(), r = list.filter(function (x) { return x.id === id; })[0];
      if (!r) return;
      if (b.hasAttribute("data-dl")) downloadRide(r);
      else if (confirm("Delete this ride from this phone?")) { keepRides(list.filter(function (x) { return x.id !== id; })); renderRides(); }
    };
    $("debrief-dl").onclick = function () { if (game.saved) downloadRide(game.saved); };
    if ($("s-rides")) $("s-rides").onclick = function () { renderRides(); $("set-sheet").hidden = false; $("rides").scrollIntoView({ block: "start" }); };
    // leaving mid-ride: keep what was ridden if it's at least 5 minutes
    window.addEventListener("pagehide", function () { if (game.rec && game.rec.ts.length >= 300 && !game.saved) saveRide(); });
    renderRides();
  }

  // ---------- feel check: no sensor needed, the rider says how it feels ----------
  function setFeelCheck(v) {
    me.fc = v;
    [].forEach.call(document.querySelectorAll("#r-check [data-fc]"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-fc") === v)); });
  }
  function feelCheck(v) {
    var c = current();
    setFeelCheck(v);
    if (!c || !c.step || c.done) return;
    if (!talk) newTalk();
    deliver(talk.feel(v, talkSample(c)));
  }
  function initFeelCheck() {
    $("r-check").onclick = function (ev) { var b = ev.target.closest("[data-fc]"); if (b) feelCheck(b.getAttribute("data-fc")); };
  }

  // ---------- solo ride: the page is its own coach ----------
  var solo = { log: [], rpe: {}, cool: {}, lastCue: 0, debriefed: false };
  function soloRider() {
    return { id: me.id, name: me.name, mode: me.mode, rpe: solo.rpe, ftp: me.ftp, maxhr: me.maxhr, mult: myMult, log: solo.log,
      hr: stale(live.bpmAt) ? null : live.bpm, cad: stale(live.cadAt) ? null : live.cad, stale: false };
  }
  function soloShowPlan() { var k = $("s-plan").value, st = steps(k); $("s-about").textContent = Math.round(totalOf(st) / 60) + " min · " + st.length + " blocks" + (planNotes(k) ? " · " + planNotes(k) : ""); }
  function soloStart() {
    var k = $("s-plan").value;
    session.plan = k; session.ref = PLANS[k].ref || 0; session.steps = steps(k, session.ref); session.mult = 100;
    session.elapsed = 0; session.startLocal = Date.now(); session.running = true;
    game.pts = 0; game.streak = 0; game.best = 0; game.lastIdx = -1; game.stepLog = []; game.ws = []; game.trace = [];
    solo.log = []; solo.rpe = {}; solo.cool = {}; solo.lastCue = Date.now(); solo.debriefed = false; lastErgTarget = null; myMult = 100;
    newTalk(); unlockVoice();
    $("set-sheet").hidden = true; $("debrief-sheet").hidden = true; wakeLock();
  }
  function soloPause() {
    if (!session.steps) return;
    var c = current();
    if (c && c.done) { soloDebrief(); return; }
    if (session.running) { session.elapsed = elapsedNow(); session.running = false; if (power && (power.control || power.fec)) { power.ergOff(); lastErgTarget = null; } }
    else { session.startLocal = Date.now(); session.running = true; lastErgTarget = null; }
  }
  function soloSkip() {
    var c = current(); if (!c || c.done) return;
    session.elapsed = c.elapsed + c.remaining; session.startLocal = Date.now();
  }
  function soloEnd() {
    var c = current();
    if (c && c.done) { session.plan = null; session.steps = null; session.running = false; $("debrief-sheet").hidden = true; if (power && (power.control || power.fec)) power.ergOff(); return; }
    if (!confirm("End the workout now?")) return;
    soloFinish();
  }
  function soloFinish() {
    session.elapsed = totalOf(session.steps); session.running = false;
    if (power && (power.control || power.fec)) { power.ergOff(); lastErgTarget = null; }
    talkEnd();
    soloDebrief();
  }
  function soloDebrief() {
    solo.debriefed = true;
    if (!window.CoCoach || !solo.log.length) { $("debrief-text").textContent = "Not enough data for a debrief: connect your sensors and ride at least a few minutes."; }
    else $("debrief-text").textContent = window.CoCoach.debrief(soloRider(), session.steps, "Livelap co-coach").text;
    $("debrief-sheet").hidden = false;
  }
  function soloTick() { // once per second: end of the workout (the co-coach voice runs in riderSecond)
    if (!session.steps) return;
    var c = current(), now = Date.now();
    if (session.running && c && c.done) { soloFinish(); return; }
  }
  function initSolo() {
    document.body.classList.add("solo");
    $("r-check").querySelector(".lab").textContent = "How does it feel?";
    $("conn").textContent = "Solo ride"; $("conn").className = "pill";
    $("s-plan").innerHTML = Object.keys(PLANS).map(function (k) { return '<option value="' + k + '">' + esc(PLANS[k].name) + "</option>"; }).join("");
    $("s-plan").onchange = soloShowPlan; soloShowPlan();
    $("s-start").onclick = soloStart; $("s-pause").onclick = soloPause; $("s-skip").onclick = soloSkip; $("s-end").onclick = soloEnd;
  }

  // ---------- join ----------
  function share() {
    var url = location.origin + location.pathname + "?room=" + room + (LOCAL ? "&local=1" : "");
    var sfx = me.role === "coach" ? "-c" : "";
    $("share-url" + sfx).textContent = url;
    $("share-btn" + sfx).onclick = function () {
      var b = $("share-btn" + sfx);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { b.textContent = "Copied"; }, function () { selectText($("share-url" + sfx)); });
      else selectText($("share-url" + sfx));
    };
  }
  function selectText(el) { var r = document.createRange(); r.selectNodeContents(el); var s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  function wakeLock() { try { if (navigator.wakeLock) navigator.wakeLock.request("screen").catch(function () {}); } catch (e) {} }

  function start(role) {
    me.name = $("j-name").value.trim().slice(0, 20) || (role === "coach" ? "Coach" : "Rider");
    me.ftp = Math.max(80, Math.min(500, parseInt($("j-ftp").value, 10) || 200));
    me.maxhr = EF.maxHrFrom($("j-maxhr").value);
    store("ll-mode", me.mode);
    me.role = role;
    room = ($("j-room").value || room || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || Math.random().toString(36).slice(2, 6).toUpperCase();
    store("ll-name", me.name); store("ll-ftp", String(me.ftp)); store("ll-maxhr", $("j-maxhr").value.trim());
    $("join").hidden = true; $("top").hidden = false;
    $(role === "coach" ? "coach" : "athlete").hidden = false;
    $("room-code").textContent = room;
    document.body.classList.add(role === "coach" ? "is-coach" : "is-rider");
    if (SOLO) history.replaceState(null, "", "?solo=1" + (SIM ? "&sim=1" : ""));
    else history.replaceState(null, "", "?room=" + room + (role === "coach" ? "&role=coach" : "") + (LOCAL ? "&local=1" : "") + (SIM ? "&sim=1" : ""));
    if (SOLO) initSolo(); else transport = connect();
    share(); initChat(); wakeLock();
    if (role === "coach") {
      initCoach();
      setInterval(coachBroadcast, 1000);
      setInterval(renderCoach, 500);
    } else {
      initSensors(); initFeelCheck(); initRides(); if (!SOLO) initRiderVideo(); initSheets(); selfTile();
      if (!(window.LivelapBLE && window.LivelapBLE.available()) && !SIM) $("set-sheet").hidden = true; else if (!SIM) $("set-sheet").hidden = me.mode === "feel";
      $("m-down").onclick = function () { myMult = Math.max(70, myMult - 5); lastErgTarget = null; };
      $("m-up").onclick = function () { myMult = Math.min(130, myMult + 5); lastErgTarget = null; };
      [].forEach.call(document.querySelectorAll("[data-react]"), function (b) {
        b.innerHTML = REACT[b.getAttribute("data-react")][1] + "<span>" + REACT[b.getAttribute("data-react")][0] + "</span>";
        b.onclick = function () { var k = b.getAttribute("data-react"); send("react", { kind: k, from: me.name }); floatReact(k, "You"); };
      });
      $("cel").onclick = function () { $("cel").hidden = true; };
      $("voice").checked = voiceOn; $("voice").onchange = function () { voiceOn = $("voice").checked; store("ll-voice", voiceOn ? "on" : "off"); if (!voiceOn && window.speechSynthesis) speechSynthesis.cancel(); else unlockVoice(); };
      unlockVoice();
      $("cel-rpe").innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (v) { return '<button data-rpe="' + v + '" aria-label="Effort ' + v + ' out of 10">' + v + "</button>"; }).join("");
      $("cel-rpe").onclick = function (ev) {
        var b = ev.target.closest("button[data-rpe]"); if (!b || game.rpeFor == null) return;
        send("rpe", { id: me.id, i: game.rpeFor, v: +b.getAttribute("data-rpe") });
        if (SOLO) solo.rpe[game.rpeFor] = +b.getAttribute("data-rpe");
        game.pts += EF.RPE_BONUS; game.rpeFor = null; toast("Thanks! +" + EF.RPE_BONUS + " Lap points");
      };
      ["d-feel", "d-power"].forEach(function (id) { $(id).onclick = function () { setMode(id === "d-feel" ? "feel" : "power"); store("ll-mode", me.mode); }; });
      setInterval(function () {
        if (SIM) simTick();
        riderSecond();
        if (SOLO) { soloTick(); return; }
        send("m", { id: me.id, name: me.name, ftp: me.ftp, maxhr: me.maxhr, mult: myMult, mode: me.mode, fc: me.fc || null, pts: Math.round(game.pts), streak: game.streak, cam: !!rtc.cam,
          w: stale(live.wAt) ? null : live.w, wa: stale(live.wAt) ? null : Math.round(wAvg()), hr: stale(live.bpmAt) ? null : live.bpm, cad: stale(live.cadAt) ? null : live.cad });
      }, 1000);
      setInterval(renderRider, 250);
    }
  }

  // ---------- boot ----------
  $("j-name").value = store("ll-name") || "";
  $("j-ftp").value = store("ll-ftp") || "";
  $("j-maxhr").value = store("ll-maxhr") || "";
  $("j-room").value = room;
  setMode(qs.get("mode") === "feel" ? "feel" : store("ll-mode") || "power");
  $("j-test").onclick = function (ev) { // keep what was typed, then come back to this room with the result
    ev.preventDefault();
    store("ll-name", $("j-name").value.trim().slice(0, 20));
    var code = ($("j-room").value || room || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    location.href = "../test/?return=" + encodeURIComponent("../room/" + (code ? "?room=" + code : "")) + (SIM ? "&sim=1" : "");
  };
  if (store("ll-ftp-new")) { store("ll-ftp-new", ""); try { localStorage.removeItem("ll-ftp-new"); } catch (e) {} toast("FTP from your test: " + $("j-ftp").value + " W"); }
  $("j-feel").onclick = function () { setMode("feel"); };
  $("j-power").onclick = function () { setMode("power"); };
  $("j-athlete").onclick = function () { start("athlete"); };
  $("j-coach").onclick = function () { start("coach"); };
  $("j-solo").onclick = function () { SOLO = true; start("athlete"); };
  if (qs.get("solo") === "1") $("j-solo").classList.add("p");
  if (qs.get("role") === "coach") $("j-coach").classList.add("p");
  (function serverCheck() {
    var el = $("srv");
    if (LOCAL) { el.textContent = "Live server: local test mode"; return; }
    if (!window.supabase || !SUPABASE_ANON_KEY) { el.textContent = "Live server: not configured"; el.className = "small warn-t"; return; }
    var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    var ch = client.channel("livelap-check-" + me.id), done = false;
    function show(ok, why) { if (done) return; done = true; el.textContent = ok ? "Live server: OK" : "Live server: connection refused" + (why ? " (" + why + ")" : ""); el.className = "small " + (ok ? "ok-t" : "warn-t"); client.removeChannel(ch); }
    ch.subscribe(function (status, err) {
      if (status === "SUBSCRIBED") show(true);
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") show(false, err && err.message ? err.message : status);
    });
    setTimeout(function () { show(false, "no answer"); }, 12000);
  })();
})();
