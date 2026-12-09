// Livelap co-coach voice: what the rider hears during a ride, picked from what is happening right now.
// Pure logic, no DOM: CoTalk.create() gives a tracker; call tick(sample) once per second and feel(answer, sample)
// when the rider taps "How does it feel?". Each returns null or { text, kind, urgent, action }.
// action: "down" / "up" (change the rider's intensity by 5 %), "offerDown" (ask first), "downSession".
// Rules agreed with the founder: kind and upbeat, numbers + encouragement for watt riders, gentle with beginners,
// name now and then, humour sometimes, never about weight, calories, guilt, comparison or "no pain no gain".
(function (g) {
  "use strict";

  var P = {
    stop: ["All good? Take a breath and rejoin when you're ready.", "Everything OK? Have a sip, then ease back in when you're ready."],
    hrHighFeel: ["Heart rate is very high. Ease right off for a minute, then build back up.", "Your heart is working very hard. Back off for a minute, breathe slowly."],
    hrHighPower: ["Heart rate {hr}, that's very high. Take 5% off for a minute?", "Heart rate {hr} is near your max. Want to take 5% off?"],
    hrHighAuto: ["Heart rate is very high, so I've taken 5% off. Breathe, you're doing fine."],
    final30Push: ["Last 30 seconds{name}. Dig in!", "30 seconds left. Stay with it!", "Final 30. Everything you've got, smooth and strong."],
    final30Smooth: ["Last 30 seconds. Smooth to the line.", "30 to go. Same rhythm, bring it home.", "Final 30{name}. Beautiful control, finish it off."],
    fbGreat: ["Great block: {pct}% in the zone. Spin easy.", "That's how it's done. {pct}% in the zone.", "Clean work{name}: {pct}% in the zone. Recover now."],
    fbOk: ["Block done: {pct}% in the zone. Shake out the legs.", "Done. {pct}% in the zone, the next one will feel more familiar.", "Good effort. Easy spin now, reset for the next one."],
    fbFeel: ["Block done. Nice work, spin easy now.", "That one's in the bag. Breathe and recover.", "Done{name}. Easy legs, let your breathing settle."],
    firstWork: ["First one done. That's often the hardest part.", "First block done{name}! Every block like this makes your heart stronger.", "Nice! Breathe, recover, the next one will feel familiar."],
    underSoft: ["Just under. You've got a bit more in there.", "A touch more{name}, you're almost there.", "Nearly there. Find a little extra."],
    underTip: ["{gap} W short. Shift up one gear and keep the cadence.", "{gap} W under. One gear harder, same legs.", "Add {gap} W: shift up one and hold it."],
    underOffer: ["Still a bit short. Take 5% off and finish strong?", "This one's tough today. Want to take 5% off?"],
    over: ["A little hot: settle at {tgt} W, the block is long.", "Strong start! Settle at {tgt} W to last the whole block."],
    cadLow: ["Cadence {cad}, aim {cadT}. Shift down one, spin a bit quicker.", "Legs are turning slowly ({cad}). Aim {cadT}: one easier gear."],
    cadHigh: ["Cadence {cad}, aim {cadT}. Shift up one, slow the legs down.", "Spinning fast ({cad}). Aim {cadT}: one harder gear."],
    praise: ["Metronome. {min} minutes dead on.", "Rock-steady{name}. Keep doing exactly that.", "Locked in. This is how good sessions are built.", "Perfect pacing. Nothing to change."],
    timeHalf: ["Halfway there. Now own the second half.", "Halfway{name}. Same rhythm, same breath.", "Half done. You know you can do the rest."],
    timeLeft: ["{left} to go. About one song.", "{left} left. Chip away, one minute at a time.", "{left} to go. Stay right here."],
    reassure: ["Right where you need to be. Stay calm.", "This is exactly the effort we want. Breathe deep and steady.", "Nice and steady. You've got this."],
    fact: ["{left} left, averaging {avg} W. Right on target.", "On target at {avg} W. {left} to go."],
    meaning: ["This is the pace that builds your engine.", "Steady blocks like this make the next race feel easier.", "Every minute here makes you a stronger rider."],
    aeroIn: ["Aero check: elbows under your shoulders, back flat, head low.", "Settle in: hips back on the saddle, shoulders relaxed, eyes a few feet ahead.", "Find your shape: flat back, soft elbows, chin tucked."],
    aeroHold: ["Shoulders away from your ears. Let the arms just rest.", "Neck relaxed: look up with your eyes, not your whole head.", "Hips still on the saddle. No rocking.", "Breathe low, from the belly. Aero squeezes the chest.", "Knees tracking straight, in line with the top tube.", "Hands light. If you're gripping, you're tense.", "Back long and flat, like a table.", "Stay low, relax your shoulders.", "Elbows soft, back flat. Hold the shape."],
    aeroLate: ["Tired is when the position slips. Stay low a little longer.", "Hold the shape to the end. That's what counts on race day.", "Neck getting stiff? Drop the chin a touch and relax your jaw.", "Creeping forward on the saddle? Slide back and settle again.", "Arms heavy, shoulders soft. Let the frame hold you."],
    aeroEasy: ["Easy, but stay low. Practising the position is half the work.", "Recovery in aero: relax everything, keep the shape.", "Easy legs, same position. Get used to living down there."],
    aeroOut: ["Sitting up: stretch your back and roll your shoulders.", "Out of aero: open your chest and roll your neck gently.", "Sit tall, take a big breath, let the back unwind."],
    force: ["Core tight, hips still.", "Don't pull on the bars. Relax your arms.", "Push through the whole stroke, smooth and round.", "Stay seated. Let the legs do the work."],
    sitUp: ["Sitting up: open your chest, breathe big.", "Tall and relaxed. Let the legs work."],
    feelMid: ["Aim for: {talk}. That's the right effort.", "Check your breathing: {talk}.", "Steady effort: {talk}, no more."],
    feelHrLow: ["Heart rate {hr}, aim {band}. Lift it a little.", "A little more: aim for {band}."],
    feelHrOn: ["Heart rate right in the range. Perfect.", "Spot on: {hr} bpm. Hold it."],
    warm: ["Easy start. Let the legs wake up.", "Warm-up: easy pressure, smooth circles.", "Nice and easy. The work starts in {toWork}."],
    recovery: ["Shoulders down, breathe out slowly.", "Light grip on the bars, easy legs.", "Sip some water while it's easy.", "Spin it out. Let the heart rate come down."],
    humour: ["Your legs will thank you tomorrow. Probably.", "Recovery: the only time the gears are on your side.", "Easy spin. Yes, this counts as training."],
    cool: ["Cool-down. Spin it out, you've earned it.", "Easy to the end. Great session{name}.", "Cool-down time. Let everything relax."],
    nextUp: ["Next: {dur} at {tgt}{cad}. Shift up now.", "Coming up: {dur} at {tgt}{cad}. Get ready to lift it."],
    nextDown: ["Next: {dur} easy at {tgt}. Shift down and breathe.", "Coming up: {dur} recovery at {tgt}. Ease off as it starts."],
    nextSame: ["Next: {dur} at {tgt}{cad}.", "Coming up: {dur} at {tgt}{cad}."],
    nextFeel: ["Next: {dur} at level {lv}, {talk}.", "Coming up: {dur}, level {lv}: {talk}."],
    nextPosAero: [" Get into aero.", " Switch to aero."],
    hardNormal: ["It's meant to feel hard. You're doing it right. {left} left.", "Tough is right for this one, and you're on it. {left} to go.", "That's the effort we want. Hang in, {left} left."],
    hardDown: ["Let's take 5% off. Finishing strong beats blowing up.", "Taking 5% off. Smart call, keep it smooth."],
    hardDownFeel: ["Back off a little. Finishing strong beats blowing up.", "Ease off a notch. Smooth beats heroic today."],
    hardEasy: ["No problem: slow your legs right down. Easy blocks are for recovery.", "Ease right off, this part is meant to be easy. Your coach can see it."],
    hardSession: ["Three tough ones in a row, so I've taken 5% off for the rest of the session. Smart call.", "Today's a lighter day: 5% off for the rest of the session. Listening to your body is training too."],
    hardSessionFeel: ["Let's keep the rest a notch easier: aim for the bottom of each level.", "Lighter day today: keep every block at the easy end. Listening to your body is training too."],
    easyUp: ["Feeling fresh? Go for it: +5%.", "Strong today! Adding 5%."],
    easyPlan: ["Easy is the point here. Save it for the next block.", "Good! Keep it easy, the work comes soon."],
    easyLate: ["Great sign this late. Keep it smooth to the end.", "Love it. Hold this rhythm to the finish."],
    easyFeel: ["Then lift it a touch: aim for {talk}.", "Add a little: {talk} is the target."],
    ok: ["Perfect. Lock it in.", "Great, that's the spot.", "Exactly right. Stay there."],
    end: ["Session done{name}! {best}{week}", "That's a wrap{name}. {best}{week}"]
  };

  function mmss(s) { s = Math.max(0, Math.round(s)); var m = Math.floor(s / 60), r = s % 60; return r ? m + ":" + ("0" + r).slice(-2) : m + " min"; }
  function left(s) { s = Math.max(0, Math.round(s)); return s >= 90 ? Math.round(s / 60) + " min" : s + " s"; }
  function fill(t, v) { return t.replace(/\{(\w+)\}/g, function (_, k) { return v[k] != null ? String(v[k]) : ""; }); }
  function isWork(step) { return !!step && (step.work != null ? !!step.work : step.pct >= 75); }
  function cap(dur) { return dur < 120 ? 1 : dur <= 300 ? 2 : dur <= 600 ? 3 : 3 + Math.ceil((dur - 600) / 300); }

  function create(opts) {
    opts = opts || {};
    var rnd = opts.random || Math.random;
    var S = { blk: null, last: null, workDone: 0, lastAt: -999, used: [], cool: {}, hardRun: 0, sessionDown: false, blocks: [], flags: {}, set: { on: 0, judged: 0 }, lastEasyChat: -999, pos: { kind: null, since: 0, said: {} } };

    function pick(key, v, withName) {
      var list = P[key], fresh = list.filter(function (t) { return S.used.indexOf(t) < 0; }), t;
      if (fresh.length) t = fresh[Math.floor(rnd() * fresh.length)];
      else t = list.slice().sort(function (a, b) { return S.used.lastIndexOf(a) - S.used.lastIndexOf(b); })[0]; // least recently said
      S.used.push(t); if (S.used.length > 40) S.used.shift();
      v = v || {};
      v.name = withName && opts.name && rnd() < 0.35 ? ", " + opts.name : "";
      return fill(t, v).replace(/\s+([.!?,])/g, "$1");
    }
    function say(x, kind, urgent, action) { S.lastAt = S.t; if (S.blk && !urgent) S.blk.said++; if (S.blk) S.blk.kinds[kind] = (S.blk.kinds[kind] || 0) + 1; return { text: x, kind: kind, urgent: !!urgent, action: action || null }; }
    function cooled(kind, sec) { if ((S.cool[kind] || -1e9) > S.t) return false; S.cool[kind] = S.t + sec; return true; }
    function gap(sec) { return S.t - S.lastAt >= sec; }

    function startBlock(x) {
      if (S.blk && S.blk.work) {
        var b = S.blk, pct = b.judged ? Math.round(b.on / b.judged * 100) : null;
        S.set.on += b.on; S.set.judged += b.judged;
        S.blocks.push({ name: b.name, pct: pct }); S.workDone++;
        // feedback covers the whole set of back-to-back work blocks since the last recovery
        S.last = { name: b.name, work: true, pct: S.set.judged ? Math.round(S.set.on / S.set.judged * 100) : null, i: b.i };
      } else if (S.blk) S.last = { name: S.blk.name, work: false, i: S.blk.i };
      if (!isWork(x.step)) S.set = { on: 0, judged: 0 };
      S.blk = { i: x.i, name: x.step.name, dur: x.step.dur, work: isWork(x.step), said: 0, kinds: {}, on: 0, judged: 0, underRun: 0, overRun: 0, onRun: 0, cadRun: 0, zero: 0, underStage: 0, lastMid: -999 };
    }

    function tick(x) {
      S.t = x.t;
      if (!x.running || !x.step) return null;
      if (!S.blk || S.blk.i !== x.i) startBlock(x);
      var b = S.blk, st = x.step, work = b.work, power = x.mode !== "feel";
      // per-second bookkeeping
      var judging = work && power && x.into >= 10 && x.ratio != null;
      var inZone = judging && x.ratio >= 1 - x.tol && x.ratio <= 1 + x.tol;
      if (judging) { b.judged++; if (inZone) b.on++; }
      b.underRun = judging && x.ratio < 1 - x.tol ? b.underRun + 1 : 0;
      b.overRun = judging && x.ratio > 1 + x.tol ? b.overRun + 1 : 0;
      b.onRun = inZone ? b.onRun + 1 : 0;
      if (b.underRun === 0) b.underStage = 0;
      b.zero = work && x.w === 0 ? b.zero + 1 : 0;
      var cadOut = st.cad && x.cad != null && x.cad > 0 && x.into >= 10 && (x.cad < st.cad[0] - 2 || x.cad > st.cad[1] + 2);
      b.cadRun = cadOut ? b.cadRun + 1 : 0;
      var hrHigh = x.hr && x.maxhr && x.hr >= 0.95 * x.maxhr;
      S.hrHighRun = hrHigh ? (S.hrHighRun || 0) + 1 : 0;
      var lv = x.level || null;
      // riding position, followed across blocks: a 10-min aero set made of 1-min blocks is still one aero spell
      var pos = /aero/i.test(st.cue || "") ? "aero" : /sit up/i.test(st.cue || "") ? "up" : null;
      if (pos !== S.pos.kind) S.pos = { kind: pos, since: S.t, prev: S.pos.kind, prevLen: S.t - S.pos.since, said: {} };
      var posT = S.t - S.pos.since, nearNext = x.next && x.remaining <= 18;

      // 1. safety
      if (b.zero >= 10 && !b.kinds.stop) return say(pick("stop"), "stop", true);
      if (S.hrHighRun >= 10 && cooled("hr", 180)) {
        if (!power) return say(pick("hrHighFeel"), "hr", true);
        if (x.beginner) return say(pick("hrHighAuto"), "hr", true, "down");
        return say(pick("hrHighPower", { hr: x.hr }), "hr", true, "offerDown");
      }
      // 2. what's next, 15 s ahead
      if (x.next && x.remaining <= 15 && x.remaining > 8 && !b.kinds.next && (work || isWork(x.next) || (x.next.cue && x.next.cue !== st.cue))) {
        var n = x.next, nw = isWork(n), v = { dur: mmss(n.dur), tgt: x.nextTgt ? x.nextTgt + " W" : "", cad: n.cad ? ", " + n.cad[0] + "–" + n.cad[1] + " rpm" : "" };
        var txt;
        if (!power) txt = pick("nextFeel", { dur: mmss(n.dur), lv: x.nextLevel ? x.nextLevel.n : "", talk: x.nextLevel ? x.nextLevel.talk.toLowerCase() : "" });
        else txt = pick(n.pct > st.pct * 1.05 ? "nextUp" : n.pct < st.pct * 0.95 ? (nw ? "nextSame" : "nextDown") : "nextSame", v);
        if (n.cue && n.cue !== st.cue) txt += /aero/i.test(n.cue) ? pick("nextPosAero") : /aero/i.test(st.cue || "") ? " Back to sitting up." : " Sit up.";
        return say(txt, "next", false);
      }
      // 3. last 30 s of a work block
      if (work && st.dur >= 60 && x.remaining <= 30 && x.remaining > 20 && !b.kinds.final30 && gap(8)) {
        var good = !power || (b.judged > 10 && b.on / b.judged >= 0.6 && b.underRun < 5);
        return say(pick(good ? "final30Smooth" : "final30Push", null, true), "final30", false);
      }
      // 4. feedback at the start of a recovery
      if (!work && S.last && S.last.work && x.into >= 3 && x.into <= 12 && !b.kinds.fb && gap(5)) {
        if (S.workDone === 1 && x.beginner) return say(pick("firstWork", null, true), "fb", false);
        if (!power || S.last.pct == null) return say(pick("fbFeel", null, true), "fb", false);
        return say(pick(S.last.pct >= 80 ? "fbGreat" : "fbOk", { pct: S.last.pct }, true), "fb", false);
      }
      if (x.live) return null; // in a live room the coach does the talking; we keep safety, cues of what's next and feedback
      // 5. corrections (watt riders)
      if (power && work) {
        if (b.underRun >= 30 && b.underStage === 0 && gap(15)) { b.underStage = 1; return say(pick("underSoft", null, true), "under", false); }
        if (b.underRun >= 60 && b.underStage === 1 && gap(15)) { b.underStage = 2; return say(pick("underTip", { gap: Math.max(1, Math.round(x.target - x.avg)) }), "under", false); }
        if (b.underRun >= 120 && b.underStage === 2 && gap(15)) { b.underStage = 3; return say(pick("underOffer"), "under", false, "offerDown"); }
        if (b.overRun >= 60 && st.dur >= 180 && !b.kinds.over && gap(15)) return say(pick("over", { tgt: x.target }), "over", false);
      }
      if (b.cadRun >= 60 && !b.kinds.cad && cooled("cad", 240) && gap(15)) {
        return say(pick(x.cad < st.cad[0] ? "cadLow" : "cadHigh", { cad: x.cad, cadT: st.cad[0] + "–" + st.cad[1] }), "cad", false);
      }
      // 6. position coaching: set-up as the rider gets low, then a tip every few minutes, a stretch when sitting up
      if (!nearNext && S.pos.kind === "aero") {
        if (!S.pos.said.in && posT >= 15 && posT <= 60 && gap(10)) { S.pos.said.in = 1; S.cool.pos = S.t + 150; return say(pick("aeroIn"), "pos", false); }
        if (S.pos.said.in && gap(30) && cooled("pos", 150)) {
          var tired = posT >= 360 || (power && work && x.ratio != null && x.ratio < 1 - x.tol) || (x.hr && x.maxhr && x.hr >= 0.88 * x.maxhr);
          return say(pick(!work ? "aeroEasy" : tired ? "aeroLate" : "aeroHold"), "pos", false);
        }
      }
      if (!nearNext && S.pos.kind !== "aero" && S.pos.prev === "aero" && S.pos.prevLen >= 180 && posT >= 4 && posT <= 25 && !S.pos.said.out && gap(8)) {
        S.pos.said.out = 1; return say(pick("aeroOut"), "pos", false);
      }
      // 7. chatter, within the per-block budget and never too often
      if (b.said >= cap(st.dur) || !gap(30)) return null;
      if (work) {
        if (power && b.onRun >= 90 && cooled("praise", 150)) return say(pick("praise", { min: Math.max(1, Math.floor(b.onRun / 60)) }, true), "praise", false);
        var slot = Math.floor(st.dur / (cap(st.dur) + 1));
        if (x.into < slot * (b.said + 1) || x.into < 20 || x.remaining < 45) return null;
        var opts_ = [];
        if (/gear|force/i.test(st.cue || "") || (st.cad && st.cad[1] <= 75)) opts_.push("force");
        if (/sit up/i.test(st.cue || "") && !/gear/i.test(st.cue || "")) opts_.push("sitUp");
        if (!power) {
          if (x.hr && x.band && x.into >= 45) opts_.push(x.hr < x.band[0] ? "feelHrLow" : x.hr <= x.band[1] ? "feelHrOn" : "feelMid");
          opts_.push("feelMid");
        } else {
          if (Math.abs(x.into - st.dur / 2) < st.dur / 6) opts_.push("timeHalf");
          if (x.remaining >= 60) opts_.push("timeLeft");
          if (inZone) opts_.push("reassure", "fact");
          if (st.dur >= 300) opts_.push("meaning");
        }
        var fresh_ = opts_.filter(function (k) { return !((S.cool["c_" + k] || -1e9) > S.t); });
        if (!fresh_.length) return null;
        var k = fresh_[Math.floor(rnd() * fresh_.length)];
        S.cool["c_" + k] = S.t + 150;
        return say(pick(k, { left: left(x.remaining), avg: Math.round(x.avg || 0), talk: lv ? lv.talk.toLowerCase() : "", hr: x.hr, band: x.band ? x.band[0] + "–" + x.band[1] + " bpm" : "" }, k === "praise" || k === "timeHalf"), k, false);
      }
      // easy blocks
      // easy blocks: one word now and then, never a stream
      if (x.into < 20 || b.said > 0 || S.t - S.lastEasyChat < 150) return null;
      var m = null;
      if (S.workDone === 0) { if (!S.flags.warm) { S.flags.warm = 1; m = say(pick("warm", { toWork: x.toWork != null ? mmss(x.toWork) : "a few minutes" }), "warm", false); } }
      else if (x.lastWorkDone) { if (!S.flags.cool) { S.flags.cool = 1; m = say(pick("cool", null, true), "cool", false); } }
      else if (st.dur >= 120 && x.into >= 40) m = rnd() < 0.25 && cooled("humour", 900) ? say(pick("humour"), "humour", false) : say(pick("recovery"), "recovery", false);
      if (m) S.lastEasyChat = S.t;
      return m;
    }

    // The rider tapped "How does it feel?"
    function feel(ans, x) {
      S.t = x.t;
      var work = isWork(x.step), power = x.mode !== "feel", lv = x.level;
      if (ans !== "hard") S.hardRun = 0;
      if (ans === "hard") {
        S.hardRun++;
        if (S.hardRun >= 3 && !S.sessionDown) { S.sessionDown = true; return say(pick(power ? "hardSession" : "hardSessionFeel"), "fc", true, power ? "downSession" : null); }
        if (!work) return say(pick("hardEasy"), "fc", true);
        var b = S.blk || { underRun: 0 };
        if (x.step.pct < 76) return say(pick(power ? "hardDown" : "hardDownFeel"), "fc", true, power ? "down" : null); // an easy-ish block shouldn't feel hard
        var dataOk = (!x.hr || !x.maxhr || x.hr < 0.92 * x.maxhr) && (!power || x.ratio == null || (x.ratio >= 1 - x.tol && b.underRun < 60));
        if (dataOk) return say(pick("hardNormal", { left: left(x.remaining) }), "fc", true);
        return say(pick(power ? "hardDown" : "hardDownFeel"), "fc", true, power ? "down" : null);
      }
      if (ans === "easy") {
        if (!work) return say(pick("easyPlan"), "fc", true);
        if (!power) return say(pick("easyFeel", { talk: lv ? lv.talk.toLowerCase() : "a bit more effort" }), "fc", true);
        if (x.total && x.t / x.total > 0.8) return say(pick("easyLate"), "fc", true);
        var fresh = (x.ratio == null || x.ratio >= 1 - x.tol) && (!x.hr || !x.maxhr || x.hr < 0.85 * x.maxhr);
        return fresh ? say(pick("easyUp"), "fc", true, "up") : say(pick("ok"), "fc", true);
      }
      return say(pick("ok"), "fc", true);
    }

    // End of the ride: pride of the day + this week's active minutes.
    function end(weekMin) {
      if (S.blk && S.blk.work) startBlock({ i: -1, step: { name: "", dur: 0, work: false } });
      var best = S.blocks.filter(function (x) { return x.pct != null; }).sort(function (a, b) { return b.pct - a.pct; })[0];
      var bt = best ? "Best block: " + best.name + ", " + best.pct + "% in the zone. " : "";
      var wk = weekMin ? weekMin + " active minutes this week" + (weekMin < 150 ? ", " + (150 - weekMin) + " to reach 150." : ". Goal reached!") : "";
      return pick("end", { best: bt, week: wk }, true).trim();
    }

    return { tick: tick, feel: feel, end: end, state: S };
  }

  var BANNED = /calorie|weight|lose|slack|no excuses|weak|no pain/i;
  g.CoTalk = { create: create, PHRASES: P, BANNED: BANNED, cap: cap };
})(typeof window !== "undefined" ? window : globalThis);
