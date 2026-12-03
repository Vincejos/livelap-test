// Livelap co-coach: turns each rider's live data into suggested cues during the session,
// and into a written debrief after it. Pure functions, no DOM: unit-tested in node.
(function (g) {
  "use strict";
  var GRACE_S = 5;
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function tol(pct) { return pct >= 106 ? 0.10 : 0.05; }
  function isWork(step) { return !!step && step.pct >= 75; }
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
      var t = tol(s.pct), on = 0, ratios = [];
      idx.forEach(function (k) { var r = sm[k] == null ? 0 : sm[k] / log[k].t; ratios.push(r); if (r >= 1 - t && r <= 1 + t) on++; });
      var third = Math.max(1, Math.floor(idx.length * 0.3));
      var hrs = idx.map(function (k) { return log[k].hr; }).filter(Boolean);
      var cads = idx.map(function (k) { return log[k].cad; }).filter(function (c) { return c != null && c > 0; });
      var ws = idx.map(function (k) { return log[k].w || 0; });
      out.push({
        i: i, name: s.name, pct: s.pct, work: isWork(s), secs: idx.length,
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
  var SEVERITY = { hr: 100, nodata: 90, ftp_high: 80, under: 70, over: 60, cadence: 50, praise: 20 };
  function cues(riders, ctx) {
    var out = [];
    if (!ctx || !ctx.cur || !ctx.cur.step || !ctx.running) return out;
    var cur = ctx.cur, step = cur.step, t = tol(step.pct);
    riders.forEach(function (r) {
      var n = first(r.name);
      function add(type, text, msg, action) { out.push({ id: r.id, name: r.name, type: type, sev: SEVERITY[type], text: text, msg: msg, action: action }); }
      if (r.stale) { add("nodata", n + "'s power stopped for a few seconds.", "We lost your power data. Check your sensor connection.", "msg"); return; }
      if (r.maxhr && r.hr && r.hr >= 0.95 * r.maxhr) {
        add("hr", "Check in with " + n + ": heart rate " + r.hr + " (" + Math.round(r.hr / r.maxhr * 100) + "% of max).", "Your heart rate is very high. Ease off if you need to, tell me how you feel.", "down");
        return;
      }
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
      if (cad != null && cad < 75) { add("cadence", n + " is grinding at " + Math.round(cad) + " rpm. Suggest a lighter gear.", "Lighter gear, spin 85 to 95 rpm. Same watts, less strain.", "msg"); return; }
      var lastTwo = past.slice(-2);
      if (lastTwo.length === 2 && lastTwo.every(function (x) { return x.onPct >= 85; }) && ratio >= 1 - t && ratio <= 1 + t) {
        add("praise", n + " has nailed the last two intervals. A good moment for a personal cheer.", "", "cheer");
      }
    });
    return out.sort(function (a, b) { return b.sev - a.sev; });
  }

  // ---- debrief after the session ----
  // r: {name, ftp, maxhr, log}; steps: [{name, pct, dur}]
  function debrief(r, steps, coachName) {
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
      if (cad != null && cad < 80) { lines.push("Cadence in work intervals: " + cad + " rpm, on the low side."); if (!tip) tip = "Try a lighter gear and 85 to 95 rpm in the next session."; }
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
