// Livelap co-coach: turns each rider's live data into suggested cues during the session,
// and into a written debrief after it. Pure functions, no DOM: unit-tested in node.
(function (g) {
  "use strict";
  var GRACE_S = 5;
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function tol(pct) { return pct >= 106 ? 0.10 : 0.05; }
  // a coach's watt range is the target zone (never narrower than ±2.5 %)
  function tolS(s) { return s && s.lo != null && s.hi != null && s.pct ? Math.max((s.hi - s.lo) / 2 / s.pct, 0.025) : tol(s.pct); }
  function isWork(step) { return !!step && (step.work != null ? !!step.work : step.pct >= 75); }
  function np(ws) {
    if (ws.length < 30) return null;
    var roll = [], sum = 0;
    for (var i = 0; i < ws.length; i++) { sum += ws[i]; if (i >= 30) sum -= ws[i - 30]; if (i >= 29) roll.push(Math.pow(sum / 30, 4)); }
    return Math.round(Math.pow(avg(roll), 0.25));
  }
  // 3 s average power at each log entry (same rule as the room's scoring)
  function smooth(log) {
    return log.map(function (x, k) {
      var win = log.slice(Math.max(0, k - 2), k + 1).filter(function (y) { return y.w != null; });
      return win.length ? avg(win.map(function (y) { return y.w; })) : null;
    });
  }
  function first(name) { return String(name || "Rider").split(" ")[0]; }

  // ---- per-interval analysis ----
  function intervals(log, steps) {
    var sm = smooth(log), out = [];
    steps.forEach(function (s, i) {
      var idx = [];
      log.forEach(function (x, k) { if (x.i === i && (x.into == null || x.into >= GRACE_S) && x.t) idx.push(k); });
      if (!idx.length) return;
      var t = tolS(s), on = 0, ratios = [];
      idx.forEach(function (k) { var r = sm[k] == null ? 0 : sm[k] / log[k].t; ratios.push(r); if (r >= 1 - t && r <= 1 + t) on++; });
      var third = Math.max(1, Math.floor(idx.length * 0.3));
      var hrs = idx.map(function (k) { return log[k].hr; }).filter(Boolean);
      var cads = idx.map(function (k) { return log[k].cad; }).filter(function (c) { return c != null && c > 0; });
      var ws = idx.map(function (k) { return log[k].w || 0; });
      out.push({
        i: i, name: s.name, pct: s.pct, cadT: s.cad || null, work: isWork(s), secs: idx.length,
        onPct: Math.round(on / idx.length * 100), ratio: avg(ratios),
        startRatio: avg(ratios.slice(0, third)), endRatio: avg(ratios.slice(-third)),
        avgW: Math.round(avg(ws)), target: Math.round(avg(idx.map(function (k) { return log[k].t; }))),
        avgHr: hrs.length ? Math.round(avg(hrs)) : null, maxHr: hrs.length ? Math.max.apply(null, hrs) : null,
        avgCad: cads.length ? Math.round(avg(cads)) : null
      });
    });
    return out;
  }

  // ---- live cues ----
  // riders: [{id, name, ftp, maxhr, mult, log, stale, hr, cad}], ctx: {steps, cur: {i, step, into, remaining}, running}
  var SEVERITY = { hr: 100, nodata: 90, ftp_high: 80, tough: 75, under: 70, build: 65, over: 60, cadence: 50, praise: 20 };
  function prevWork(steps, i) { for (var k = i - 1; k >= 0; k--) if (isWork(steps[k])) return k; return null; }
  // feel-mode riders (no power meter): heart rate against the level's band, and their own effort ratings
  function feelCues(r, n, add, ctx) {
    var E = g.Effort; if (!E) return;
    var cur = ctx.cur, step = cur.step, pw = prevWork(ctx.steps || [], cur.i);
    if (pw != null && r.rpe && r.rpe[pw] >= 9 && E.level(ctx.steps[pw].pct).n <= 4 && cur.i - pw <= 2) {
      add("tough", n + " rated " + ctx.steps[pw].name + " " + r.rpe[pw] + "/10. Offer an easier option.", "That one was tough. Next one, go a level easier if you need to: finishing matters more.", "msg");
      return;
    }
    if (!isWork(step)) return;
    var lv = E.level(step.pct), rg = E.hrRange(lv, r.maxhr), st = E.state(step, cur.into, r.hr, r.maxhr);
    if (st === "build") add("build", n + "'s heart rate is " + r.hr + " bpm in a Level " + lv.n + " interval (aim " + rg[0] + "-" + rg[1] + "). Encourage " + n + ".", "A little more if you can: aim for " + rg[0] + " to " + rg[1] + " bpm.", "msg");
    else if (st === "high") add("over", n + " is above the heart-rate range (" + r.hr + " bpm, aim " + rg[0] + "-" + rg[1] + "). Ask " + n + " to ease a little.", "Ease off a little and breathe: aim for " + rg[0] + " to " + rg[1] + " bpm.", "msg");
  }
  function cues(riders, ctx) {
    var out = [];
    if (!ctx || !ctx.cur || !ctx.cur.step || !ctx.running) return out;
    var cur = ctx.cur, step = cur.step, t = tolS(step);
    riders.forEach(function (r) {
      var n = first(r.name);
      function add(type, text, msg, action) { out.push({ id: r.id, name: r.name, type: type, sev: SEVERITY[type], text: text, msg: msg, action: action }); }
      if (r.stale) { add("nodata", n + "'s power stopped for a few seconds.", "We lost your power data. Check your sensor connection.", "msg"); return; }
      if (r.maxhr && r.hr && r.hr >= 0.95 * r.maxhr) {
        add("hr", "Check in with " + n + ": heart rate " + r.hr + " (" + Math.round(r.hr / r.maxhr * 100) + "% of max).", "Your heart rate is very high. Ease off if you need to, tell me how you feel.", "down");
        return;
      }
      if (r.mode === "feel") { feelCues(r, n, add, ctx); return; }
      if (!isWork(step) || cur.into < GRACE_S) return;
      var log = r.log || [], recent = log.filter(function (x) { return x.i === cur.i && (x.into == null || x.into >= GRACE_S) && x.t; }).slice(-20);
      if (recent.length < 8) return;
      var sm = smooth(recent), ratio = avg(sm.map(function (v, k) { return v == null ? 0 : v / recent[k].t; }));
      var tgt = Math.round(recent[recent.length - 1].t);
      var past = intervals(log, ctx.steps).filter(function (x) { return x.work && x.i < cur.i && x.secs >= 10; });
      if (ratio < 1 - t) {
        var pastUnder = past.length && avg(past.map(function (x) { return x.ratio; })) < 0.93;
        if (pastUnder) add("ftp_high", n + " is under target again (" + Math.round(ratio * 100) + "%). The FTP looks too high: lower " + n + " by 5%.", "I'm lowering your targets by 5% so you can hold them. Smooth and steady.", "down");
        else add("under", n + " is at " + Math.round(ratio * 100) + "% of target. Encourage " + n + ": +" + Math.max(1, Math.round(tgt * (1 - ratio))) + " W.", "Push a little: +" + Math.max(1, Math.round(tgt * (1 - ratio))) + " W to hit " + tgt + " W. You've got this.", "msg");
        return;
      }
      if (ratio > 1 + t && cur.into < 0.5 * step.dur) {
        add("over", n + " started too hard (" + Math.round(ratio * 100) + "%). Ask " + n + " to settle at " + tgt + " W.", "Settle at " + tgt + " W. Save something for the end of the interval.", "msg");
        return;
      }
      var cads = recent.map(function (x) { return x.cad; }).filter(function (c) { return c != null && c > 0; });
      var cad = cads.length >= 8 ? avg(cads) : null;
      var want = step.cad; // the coach's own cadence range for this block, when there is one
      if (cad != null && want && cad < want[0] - 5) { add("cadence", n + " is at " + Math.round(cad) + " rpm, target " + want[0] + "-" + want[1] + ". Suggest a lighter gear.", "Lighter gear: " + want[0] + " to " + want[1] + " rpm, same watts.", "msg"); return; }
      if (cad != null && want && cad > want[1] + 5) { add("cadence", n + " is spinning at " + Math.round(cad) + " rpm, target " + want[0] + "-" + want[1] + ". Suggest a bigger gear.", "Bigger gear: " + want[0] + " to " + want[1] + " rpm, same watts.", "msg"); return; }
      if (cad != null && !want && cad < 75) { add("cadence", n + " is grinding at " + Math.round(cad) + " rpm. Suggest a lighter gear.", "Lighter gear, spin 85 to 95 rpm. Same watts, less strain.", "msg"); return; }
      var lastTwo = past.slice(-2);
      if (lastTwo.length === 2 && lastTwo.every(function (x) { return x.onPct >= 85; }) && ratio >= 1 - t && ratio <= 1 + t) {
        add("praise", n + " has nailed the last two intervals. A good moment for a personal cheer.", "", "cheer");
      }
    });
    return out.sort(function (a, b) { return b.sev - a.sev; });
  }

  // ---- debrief after the session ----
  // r: {name, ftp, maxhr, log, mode?, rpe?: {stepIndex: 1-10}}; steps: [{name, pct, dur}]
  function debriefFeel(r, steps, coachName) {
    var E = g.Effort, log = r.log || [], name = first(r.name), rpe = r.rpe || {}, maxhr = r.maxhr || 0;
    var work = [];
    steps.forEach(function (s, i) {
      if (!isWork(s)) return;
      var xs = log.filter(function (x) { return x.i === i; }); if (!xs.length) return;
      var lv = E.level(s.pct), rg = E.hrRange(lv, maxhr);
      var hrs = xs.filter(function (x) { return x.hr && (x.into == null || x.into >= Math.min(E.HR_LAG_S, s.dur * 0.5)); }).map(function (x) { return x.hr; });
      var inBand = rg && hrs.length ? hrs.filter(function (h) { return h >= rg[0] && h <= rg[1] + 0.03 * maxhr; }).length / hrs.length : null;
      var below = rg && hrs.length ? hrs.filter(function (h) { return h < rg[0]; }).length / hrs.length : null;
      work.push({ i: i, name: s.name, level: lv.n, secs: xs.length, done: xs.length >= 0.8 * s.dur, avgHr: hrs.length ? Math.round(avg(hrs)) : null, inBand: inBand, below: below, rpe: rpe[i] || null });
    });
    var done = work.filter(function (x) { return x.done; }), lines = [], tip = null;
    var allHr = log.map(function (x) { return x.hr; }).filter(Boolean);
    var head = work.length
      ? done.length + " of " + work.length + " work intervals completed · " + Math.round(log.length / 60) + " min" + (allHr.length ? " · avg HR " + Math.round(avg(allHr)) : "")
      : "Not enough data for a debrief yet";
    var bands = work.filter(function (x) { return x.inBand != null; });
    if (bands.length) lines.push("Heart rate in the target range: " + Math.round(avg(bands.map(function (x) { return x.inBand; })) * 100) + "% of the time in the work intervals.");
    else if (!allHr.length) lines.push("No heart-rate data: connect a strap next time to see how hard you worked.");
    var rated = work.filter(function (x) { return x.rpe; });
    if (rated.length) lines.push("Your effort ratings: " + rated.map(function (x) { return x.name + " " + x.rpe + "/10"; }).join(", ") + ".");
    var drops = [];
    steps.forEach(function (s, i) {
      if (i === 0 || isWork(s) || !isWork(steps[i - 1])) return;
      var end = log.filter(function (x) { return x.i === i - 1 && x.hr; }).slice(-10), rec = log.filter(function (x) { return x.i === i && x.hr && x.into >= 55 && x.into <= 65; });
      if (end.length >= 5 && rec.length) drops.push(avg(end.map(function (x) { return x.hr; })) - avg(rec.map(function (x) { return x.hr; })));
    });
    if (drops.length) lines.push("Heart rate dropped by " + Math.round(avg(drops)) + " bpm in the first minute of recovery. Watch this number go up as you get fitter.");
    if (rated.some(function (x) { return x.rpe >= 9 && x.level <= 4; })) tip = "Some intervals felt very hard. Next time, start each one a little easier and build.";
    else if (bands.length && avg(bands.map(function (x) { return x.below; })) > 0.5) tip = "You have room to push a little more in the hard intervals: aim for the top of the heart-rate range.";
    else if (work.length && done.length === work.length) tip = "Great consistency. Same session next time, or add one interval.";
    else tip = "Aim to finish every interval, even if you go a level easier.";
    var text = "Hi " + name + ",\n\n" + head + ".\n\n" + lines.map(function (l) { return "- " + l; }).join("\n") + "\n\nNext session: " + tip + "\n\n" + (coachName || "Your coach");
    return { head: head, lines: lines, ftpNote: null, tip: tip, text: text, intervals: work };
  }
  function debrief(r, steps, coachName) {
    if (g.Effort && (r.mode === "feel" || !(r.log || []).some(function (x) { return x.w; }))) return debriefFeel(r, steps, coachName);
    var log = r.log || [], ivs = intervals(log, steps), work = ivs.filter(function (x) { return x.work && x.secs >= 10; });
    var ws = log.map(function (x) { return x.w || 0; }), n = np(ws), IF = n && r.ftp ? n / r.ftp : null;
    var tss = IF ? Math.round(ws.length / 3600 * IF * IF * 100) : null;
    var held = work.filter(function (x) { return x.onPct >= 70; });
    var lines = [], ftpNote = null, tip = null;
    var name = first(r.name);
    var head = work.length
      ? held.length + " of " + work.length + " work intervals on target" + (n ? " · NP " + n + " W" : "") + (IF ? " · IF " + IF.toFixed(2) : "") + (tss != null ? " · TSS " + tss : "")
      : "Not enough work-interval data for a debrief" + (n ? " · NP " + n + " W" : "");
    if (work.length) {
      var best = work.slice().sort(function (a, b) { return b.onPct - a.onPct; })[0];
      var worst = work.slice().sort(function (a, b) { return a.onPct - b.onPct; })[0];
      lines.push((best.onPct >= 70 ? "Best interval: " : "Closest to target: ") + best.name + " (" + best.onPct + "% of the time on target, " + best.avgW + " W for " + best.target + " W).");
      if (worst !== best && worst.onPct < 70) lines.push("Hardest: " + worst.name + " (" + worst.onPct + "% on target, " + Math.round(worst.ratio * 100) + "% of target on average).");
      var hot = work.filter(function (x) { return x.startRatio > 1.05 && x.endRatio < 0.95; });
      if (hot.length) { lines.push("Pacing: started too hard then faded in " + hot.length + " interval" + (hot.length > 1 ? "s" : "") + "."); tip = "Start each interval right at target for the first minute, then build if you feel good."; }
      var same = {}; work.forEach(function (x) { (same[x.pct] = same[x.pct] || []).push(x); });
      Object.keys(same).forEach(function (k) {
        var g = same[k]; if (g.length < 2) return;
        var a = g[0], b = g[g.length - 1];
        if (a.avgHr && b.avgHr && a.avgW && b.avgW) {
          var drift = (b.avgHr / b.avgW) / (a.avgHr / a.avgW) - 1;
          if (drift >= 0.06) { lines.push("Heart rate drifted: +" + (b.avgHr - a.avgHr) + " bpm from " + a.name + " to " + b.name + " for similar power."); if (!tip) tip = "Hydrate and cool down your pain cave (fan on high) for long sessions."; }
        }
      });
      var cads = work.map(function (x) { return x.avgCad; }).filter(Boolean), cad = cads.length ? Math.round(avg(cads)) : null;
      var withCad = work.filter(function (x) { return x.cadT && x.avgCad; });
      if (withCad.length) { // the session prescribes cadence: compare each interval with its own range
        var miss = withCad.filter(function (x) { return x.avgCad < x.cadT[0] - 3 || x.avgCad > x.cadT[1] + 3; });
        lines.push("Cadence on target in " + (withCad.length - miss.length) + " of " + withCad.length + " intervals" + (miss.length ? " (" + miss[0].name + ": " + miss[0].avgCad + " rpm for " + miss[0].cadT[0] + "-" + miss[0].cadT[1] + ")" : "") + ".");
        if (miss.length && !tip) tip = "Use your gears to hit each cadence range: same watts, different rpm.";
      }
      else if (cad != null && cad < 80) { lines.push("Cadence in work intervals: " + cad + " rpm, on the low side."); if (!tip) tip = "Try a lighter gear and 85 to 95 rpm in the next session."; }
      else if (cad != null) lines.push("Cadence in work intervals: " + cad + " rpm.");
      var thr = work.filter(function (x) { return x.pct >= 91 && x.pct <= 105; });
      var maxHr = Math.max.apply(null, log.map(function (x) { return x.hr || 0; }));
      var avgRatio = avg(work.map(function (x) { return x.ratio; }));
      if (work.length >= 2 && avgRatio < 0.92) ftpNote = "Targets were too high today (" + Math.round(avgRatio * 100) + "% on average). Lower your intensity by 5% next time, or retest your FTP.";
      else if (thr.length && avg(thr.map(function (x) { return x.ratio; })) >= 0.98 && avg(thr.map(function (x) { return x.onPct; })) >= 80 && (!r.maxhr || maxHr < 0.9 * r.maxhr)) ftpNote = "Threshold work looked controlled" + (r.maxhr ? " (heart rate under 90% of max)" : "") + ". Your FTP may be a little low: consider a retest.";
    }
    if (!tip) tip = held.length === work.length && work.length ? "Great consistency. Keep the same targets next session." : "Focus on smooth, steady power in the first minute of each interval.";
    var text = "Hi " + name + ",\n\n" + head + ".\n\n" + lines.map(function (l) { return "- " + l; }).join("\n") +
      (ftpNote ? "\n\nFTP: " + ftpNote : "") + "\n\nNext session: " + tip + "\n\n" + (coachName || "Your coach");
    return { head: head, lines: lines, ftpNote: ftpNote, tip: tip, text: text, intervals: ivs };
  }

  g.CoCoach = { cues: cues, debrief: debrief, intervals: intervals, np: np };
})(typeof window !== "undefined" ? window : globalThis);
