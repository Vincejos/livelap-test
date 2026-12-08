// Livelap ride history and export. Pure functions, no DOM or storage: unit-tested in node.
// A ride: { id, start (ms), name, mode, ftp, ts: [s since start], w: [W|null], hr: [bpm|null], cad: [rpm|null], pts, best }
(function (g) {
  "use strict";
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function np(ws) {
    if (ws.length < 30) return null;
    var roll = [], sum = 0;
    for (var i = 0; i < ws.length; i++) { sum += ws[i]; if (i >= 30) sum -= ws[i - 30]; if (i >= 29) roll.push(Math.pow(sum / 30, 4)); }
    return Math.round(Math.pow(avg(roll), 0.25));
  }
  function summary(r) {
    var ws = r.w.map(function (x) { return x || 0; }), hrs = r.hr.filter(Boolean), secs = r.ts.length;
    var n = r.w.some(function (x) { return x; }) ? np(ws) : null, IF = n && r.ftp ? n / r.ftp : null;
    return {
      secs: secs, avgW: r.w.some(function (x) { return x; }) ? Math.round(avg(ws)) : null, np: n,
      if_: IF ? Math.round(IF * 100) / 100 : null, tss: IF ? Math.round(secs / 3600 * IF * IF * 100) : null,
      avgHr: hrs.length ? Math.round(avg(hrs)) : null, maxHr: hrs.length ? Math.max.apply(null, hrs) : null
    };
  }
  function iso(ms) { return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"); }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]; }); }
  // TCX with power (Garmin ActivityExtension): accepted by Strava, Garmin Connect and TrainingPeaks.
  function toTcx(r) {
    var s = summary(r), pts = [];
    for (var i = 0; i < r.ts.length; i++) {
      var p = "<Trackpoint><Time>" + iso(r.start + r.ts[i] * 1000) + "</Time>";
      if (r.hr[i]) p += "<HeartRateBpm><Value>" + Math.round(r.hr[i]) + "</Value></HeartRateBpm>";
      if (r.cad[i] != null) p += "<Cadence>" + Math.max(0, Math.min(254, Math.round(r.cad[i]))) + "</Cadence>";
      if (r.w[i] != null) p += "<Extensions><ns3:TPX><ns3:Watts>" + Math.max(0, Math.round(r.w[i])) + "</ns3:Watts></ns3:TPX></Extensions>";
      pts.push(p + "</Trackpoint>");
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">\n' +
      '<Activities><Activity Sport="Biking"><Id>' + iso(r.start) + "</Id>\n" +
      '<Lap StartTime="' + iso(r.start) + '"><TotalTimeSeconds>' + s.secs + "</TotalTimeSeconds><DistanceMeters>0</DistanceMeters><Calories>0</Calories>" +
      (s.avgHr ? "<AverageHeartRateBpm><Value>" + s.avgHr + "</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>" + s.maxHr + "</Value></MaximumHeartRateBpm>" : "") +
      "<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>\n<Track>\n" + pts.join("\n") + "\n</Track></Lap>\n" +
      "<Notes>" + esc("Livelap · " + r.name + (s.np ? " · NP " + s.np + " W" : "")) + "</Notes>" +
      "</Activity></Activities></TrainingCenterDatabase>\n";
  }
  function fileName(r) {
    var d = new Date(r.start), p = function (n) { return ("0" + n).slice(-2); };
    return "livelap-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + ".tcx";
  }
  // Keep the newest rides; older ones keep their summary but lose their seconds (storage is small).
  function prune(list, keepFull, keepAll) {
    list = list.slice(-(keepAll || 60));
    return list.map(function (r, i) {
      if (i >= list.length - (keepFull || 15) || !r.ts) return r;
      var o = {}; Object.keys(r).forEach(function (k) { if (["ts", "w", "hr", "cad"].indexOf(k) < 0) o[k] = r[k]; });
      o.sum = r.sum || summary(r); return o;
    });
  }
  // Active minutes in the 7 days up to now.
  function weekMinutes(list, now) {
    var since = now - 7 * 864e5;
    return Math.round(list.filter(function (r) { return r.start >= since; }).reduce(function (t, r) { return t + (r.sum ? r.sum.secs : r.ts.length); }, 0) / 60);
  }
  g.Rides = { summary: summary, toTcx: toTcx, fileName: fileName, prune: prune, weekMinutes: weekMinutes };
})(typeof window !== "undefined" ? window : globalThis);
