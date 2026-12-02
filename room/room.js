// Livelap live room (web prototype). One page, two roles: athlete and coach.
// Live data goes through Supabase Realtime broadcast (nothing is stored), or a
// BroadcastChannel between tabs with ?local=1 for testing.
(function () {
  "use strict";
  var SUPABASE_URL = "https://fnwdctvtjotfdksrguqv.supabase.co";
  var SUPABASE_ANON_KEY = "sb_publishable_2sunB5to4FRe1bTwpjFnoQ_oedF5I69"; // publishable key: public by design

  var COACH_IDS = { profile: 1, "t-done": 1, "t-left": 1, "share-url": 1, "share-btn": 1 };
  var $ = function (id) { return document.getElementById(me && me.role === "coach" && COACH_IDS[id] ? id + "-c" : id); };
  var qs = new URLSearchParams(location.search);
  var LOCAL = qs.get("local") === "1";
  var SIM = qs.get("sim") === "1";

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
  function steps(planKey) { return (PLANS[planKey] || PLANS.quick).steps.map(function (s) { return { name: s[0], pct: s[1], dur: s[2] }; }); }
  function totalOf(st) { return st.reduce(function (t, s) { return t + s.dur; }, 0); }
  function at(st, elapsed) {
    var t = 0;
    for (var i = 0; i < st.length; i++) {
      if (elapsed < t + st[i].dur) return { i: i, step: st[i], remaining: t + st[i].dur - elapsed, next: st[i + 1] || null };
      t += st[i].dur;
    }
    return { i: st.length, step: null, remaining: 0, next: null, done: true };
  }
  function clock(s) { s = Math.max(0, Math.ceil(s)); var m = Math.floor(s / 60); return m + ":" + ("0" + (s % 60)).slice(-2); }
  function zoneColor(pct) { return pct < 56 ? "var(--z1)" : pct < 76 ? "var(--z2)" : pct < 91 ? "var(--z3)" : pct < 106 ? "var(--z4)" : pct < 121 ? "var(--z5)" : "var(--z6)"; }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  // ---------- state ----------
  var me = { id: Math.random().toString(36).slice(2, 10), name: "", ftp: 200, maxhr: 0, role: "athlete" };
  var room = (qs.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  var riders = {}; // id -> {name, ftp, maxhr, w, hr, cad, at, hist:[]}
  var session = { plan: null, steps: null, elapsed: 0, running: false, mult: 100, recvAt: 0, coachAt: 0 };
  var myMult = 100, ergOn = true, lastErgTarget = null;
  var live = { w: null, wAt: 0, cad: null, cadAt: 0, bpm: null, bpmAt: 0, balance: null };
  var transport = null;

  function sessionElapsed() {
    if (me.role === "coach") return session.running ? session.elapsed + (Date.now() - session.startLocal) / 1000 : session.elapsed;
    return session.running ? session.elapsed + (Date.now() - session.recvAt) / 1000 : session.elapsed;
  }

  // ---------- transport ----------
  function connect() {
    var handlers = {
      m: function (p) {
        if (!p || !p.id || p.id === me.id) return;
        var r = riders[p.id] || (riders[p.id] = { hist: [] });
        r.name = String(p.name || "Rider").slice(0, 20); r.ftp = +p.ftp || 200; r.maxhr = +p.maxhr || 0;
        r.w = p.w; r.hr = p.hr; r.cad = p.cad; r.at = Date.now();
        if (typeof p.w === "number") { r.hist.push(p.w); if (r.hist.length > 60) r.hist.shift(); }
      },
      state: function (p) {
        if (me.role === "coach" || !p) return;
        session.plan = p.plan; session.steps = steps(p.plan); session.elapsed = +p.elapsed || 0;
        session.running = !!p.running; session.mult = +p.mult || 100; session.recvAt = Date.now(); session.coachAt = Date.now();
        session.coachName = String(p.coach || "Coach").slice(0, 20);
        showVideo(p.live, p.cid);
      },
      msg: function (p) { if (p && p.text) showMessage(String(p.text).slice(0, 120), p.to && p.to !== me.id ? null : p.from); },
      video: function (p) { if (p) showVideo(p.live, p.cid); },
      rtc: function (p) { onRtc(p); },
      chat: function (p) { if (p && p.text) addChat(p); },
      cheer: function (p) { if (p && p.to === me.id) showMessage(String(p.from || "Someone").slice(0, 20) + " cheers you on!"); }
    };
    function deliver(type, payload) { if (handlers[type]) handlers[type](payload); }

    if (LOCAL) {
      var bc = new BroadcastChannel("livelap-" + room);
      bc.onmessage = function (e) { deliver(e.data.type, e.data.payload); };
      setConn(true);
      return { send: function (type, payload) { bc.postMessage({ type: type, payload: payload }); } };
    }
    if (!SUPABASE_ANON_KEY || !window.supabase) { setConn(false, "Live server not configured yet"); return { send: function () {} }; }
    var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { realtime: { params: { eventsPerSecond: 20 } } });
    var ch = client.channel("livelap-" + room, { config: { broadcast: { self: false } } });
    Object.keys(handlers).forEach(function (ev) { ch.on("broadcast", { event: ev }, function (m) { deliver(ev, m.payload); }); });
    ch.subscribe(function (status) {
      if (status === "SUBSCRIBED") setConn(true);
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setConn(false, "Reconnecting to the room…");
    });
    return { send: function (type, payload) { ch.send({ type: "broadcast", event: type, payload: payload }); } };
  }
  function setConn(ok, why) { var el = $("conn"); el.textContent = ok ? "Live" : (why || "Offline"); el.className = "pill " + (ok ? "live" : "warn"); }

  // ---------- sensors ----------
  var power = null, hr = null;
  function stale(at, ms) { return !at || Date.now() - at > (ms || 4000); }
  function sensorUi(kind, state, info) {
    var el = $(kind === "hr" ? "s-hr" : "s-pw");
    var label = { connecting: "Connecting…", connected: "Connected", reconnecting: "Reconnecting…", disconnected: "Not connected" }[state] || state;
    el.querySelector(".st").textContent = label + (info && info.name ? " · " + info.name : "");
    el.className = "sensor " + state;
    if (kind === "power") $("erg-row").hidden = !(state === "connected" && info && info.erg);
  }
  function initSensors() {
    var B = window.LivelapBLE;
    power = new B.Link("power", {
      state: function (s, i) { sensorUi("power", s, i); },
      data: function (d) {
        var t = Date.now();
        if (d.w != null) { live.w = d.w; live.wAt = t; }
        if (d.cad != null) { live.cad = d.cad; live.cadAt = t; }
        if (d.balance) live.balance = d.balance;
      },
      log: note
    });
    hr = new B.Link("hr", {
      state: function (s, i) { sensorUi("hr", s, i); },
      data: function (d) { if (d.bpm != null) { live.bpm = d.bpm; live.bpmAt = Date.now(); } },
      log: note
    });
    $("c-pw").onclick = function () { power.pick(); };
    $("c-hr").onclick = function () { hr.pick(); };
    $("erg").onchange = function () { ergOn = $("erg").checked; lastErgTarget = null; if (!ergOn) power.ergOff(); };
    if (!window.LivelapBLE.available() && !SIM) note("No Bluetooth here: on iPhone open this page in Bluefy, on Android use Chrome.");
  }
  function note(t) { var el = $("note"); el.textContent = t; el.hidden = false; clearTimeout(note.t); note.t = setTimeout(function () { el.hidden = true; }, 8000); }

  // simulated rider for tests and demos (?sim=1)
  function simTick() {
    var cur = current();
    var target = cur && cur.target ? cur.target : me.ftp * 0.5;
    var k = Date.now() / 1000;
    live.w = Math.round(target * (0.96 + 0.06 * Math.sin(k / 3 + me.id.length))); live.wAt = Date.now();
    live.cad = Math.round(88 + 4 * Math.sin(k / 5)); live.cadAt = Date.now();
    live.bpm = Math.round(110 + (target / me.ftp) * 55); live.bpmAt = Date.now();
  }

  // ---------- session helpers ----------
  function current() {
    if (!session.steps) return null;
    var e = sessionElapsed(), c = at(session.steps, e);
    var mult = session.mult / 100 * (me.role === "athlete" ? myMult / 100 : 1);
    c.elapsed = e; c.total = totalOf(session.steps);
    c.target = c.step ? Math.round(c.step.pct / 100 * me.ftp * mult) : null;
    c.targetOf = function (ftp) { return c.step ? c.step.pct / 100 * ftp * session.mult / 100 : null; };
    return c;
  }
  function avg3(r) { var h = r.hist.slice(-3); return h.length ? h.reduce(function (a, b) { return a + b; }, 0) / h.length : null; }
  function statusOf(pctOfTarget, stepPct, isStale) {
    if (isStale) return "none";
    if (pctOfTarget == null || stepPct < 75) return "easy";
    if (pctOfTarget < 0.9) return "under";
    if (pctOfTarget > 1.08) return "over";
    return "on";
  }

  // ---------- chat ----------
  var chatLog = [];
  function addChat(p) {
    chatLog.push({ from: String(p.from || "Someone").slice(0, 20), text: String(p.text).slice(0, 200), coach: p.role === "coach", me: p.id === me.id });
    if (chatLog.length > 40) chatLog.shift();
    var list = $(me.role === "coach" ? "chat-list-c" : "chat-list");
    list.innerHTML = chatLog.map(function (m) {
      return '<li class="' + (m.me ? "me" : "") + (m.coach ? " coach" : "") + '"><b>' + esc(m.me ? "You" : m.from) + (m.coach && !m.me ? " · coach" : "") + "</b> " + esc(m.text) + "</li>";
    }).join("");
    list.scrollTop = list.scrollHeight;
    if (!m_isMine(p) && me.role !== "coach") { var badge = $("chat-new"); if (badge) badge.hidden = false; }
  }
  function m_isMine(p) { return p.id === me.id; }
  function sendChat(text) {
    text = String(text || "").trim().slice(0, 200);
    if (!text || !transport) return;
    var p = { id: me.id, from: me.name, role: me.role, text: text };
    transport.send("chat", p); addChat(p);
  }
  function initChat() {
    var sfx = me.role === "coach" ? "-c" : "";
    var input = document.getElementById("chat-text" + sfx);
    document.getElementById("chat-send" + sfx).onclick = function () { sendChat(input.value); input.value = ""; };
    input.onkeydown = function (e) { if (e.key === "Enter") { sendChat(input.value); input.value = ""; } };
    [].forEach.call(document.querySelectorAll("[data-quick]"), function (b) { b.onclick = function () { sendChat(b.getAttribute("data-quick")); }; });
  }

  // ---------- live video in the room (WebRTC, star: each rider <-> coach) ----------
  // The rider opens the connection (offer) with its camera/mic if turned on; the coach answers with its own.
  // Supabase only carries the handshake; video and audio go browser to browser. Fine for ~8 riders.
  var ICE = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };
  var rtc = { local: null, peers: {}, live: false, coachId: null, pc: null, joined: false, cam: null, mic: null, lastOffer: 0 };
  var RTC_OK = !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  function rtcSend(to, type, data) { if (transport) transport.send("rtc", { from: me.id, to: to, type: type, data: data }); }
  function gathered(pc) {
    return new Promise(function (res) {
      if (pc.iceGatheringState === "complete") return res();
      var t = setTimeout(res, 2500);
      pc.addEventListener("icegatheringstatechange", function () { if (pc.iceGatheringState === "complete") { clearTimeout(t); res(); } });
    });
  }
  function desc(pc) { return { type: pc.localDescription.type, sdp: pc.localDescription.sdp }; }
  function errName(e) { return e && (e.name || e.message) || String(e); }
  function onRtc(p) { if (p && p.to === me.id) { if (me.role === "coach") coachRtc(p); else riderRtc(p); } }
  function capVideo(pc, bps) {
    pc.getSenders().forEach(function (snd) {
      if (snd.track && snd.track.kind === "video" && snd.getParameters) {
        var prm = snd.getParameters(); if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
        prm.encodings[0].maxBitrate = bps; snd.setParameters(prm).catch(function () {});
      }
    });
  }

  // ----- coach -----
  function coachCam() {
    if (rtc.local) {
      Object.keys(rtc.peers).forEach(dropPeer);
      rtc.local.getTracks().forEach(function (t) { t.stop(); }); rtc.local = null; rtc.live = false;
      $("cam-self").hidden = true; $("cam-start").textContent = "Start camera"; coachVideoState(); coachBroadcast(); return;
    }
    if (!RTC_OK) { $("cam-state").textContent = "Video isn't supported in this browser. Use Chrome on a computer."; return; }
    $("cam-state").textContent = "Allow the camera and microphone…";
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } }, audio: { echoCancellation: true, noiseSuppression: true } })
      .then(function (s) {
        rtc.local = s; rtc.live = true;
        var v = $("cam-self"); v.srcObject = s; v.hidden = false;
        $("cam-start").textContent = "Stop camera"; coachVideoState(); coachBroadcast();
      }, function (e) { $("cam-state").textContent = "Camera blocked (" + errName(e) + "). Allow camera and microphone for this site."; });
  }
  function coachVideoState() {
    var n = Object.keys(rtc.peers).filter(function (id) { return rtc.peers[id].pc.connectionState === "connected"; }).length;
    $("cam-state").textContent = rtc.live ? "You're live · " + n + (n === 1 ? " rider connected" : " riders connected") : "Camera off";
    $("tiles-empty").hidden = !!$("tiles").children.length;
  }
  function dropPeer(id) {
    var e = rtc.peers[id]; if (!e) return;
    try { e.pc.close(); } catch (x) {}
    delete rtc.peers[id];
    var t = document.getElementById("tile-" + id); if (t) t.remove();
    coachVideoState();
  }
  function tileFor(id, name) {
    var t = document.getElementById("tile-" + id);
    if (!t) {
      t = document.createElement("div"); t.className = "tile"; t.id = "tile-" + id;
      var v = document.createElement("video"); v.playsInline = true; v.autoplay = true; v.muted = true; v.setAttribute("playsinline", "");
      var a = document.createElement("audio"); a.autoplay = true;
      var lab = document.createElement("span"); lab.className = "tname";
      var off = document.createElement("span"); off.className = "toff"; off.textContent = "Camera off";
      t.appendChild(v); t.appendChild(a); t.appendChild(off); t.appendChild(lab);
      $("tiles").appendChild(t);
    }
    t.querySelector(".tname").textContent = name;
    return t;
  }
  function coachRtc(p) {
    if (p.type !== "offer" || !rtc.local || !p.data || !p.data.desc) return;
    var name = String(p.data.name || "Rider").slice(0, 20);
    if (rtc.peers[p.from]) dropPeer(p.from);
    else if (Object.keys(rtc.peers).length >= 8) return;
    var pc = new RTCPeerConnection(ICE), entry = { pc: pc };
    rtc.peers[p.from] = entry;
    var tile = tileFor(p.from, name + (p.data.mic ? "" : " · mic off"));
    var vStream = new MediaStream(), aStream = new MediaStream();
    pc.ontrack = function (ev) {
      if (ev.track.kind === "video") { vStream.addTrack(ev.track); var v = tile.querySelector("video"); v.srcObject = vStream; v.play().catch(function () {}); tile.classList.toggle("cam", !!p.data.cam); }
      else { aStream.addTrack(ev.track); var a = tile.querySelector("audio"); a.srcObject = aStream; a.play().catch(function () {}); }
    };
    pc.onconnectionstatechange = function () {
      if (pc.connectionState === "connected") capVideo(pc, 600000);
      if ((pc.connectionState === "failed" || pc.connectionState === "closed") && rtc.peers[p.from] === entry) dropPeer(p.from);
      coachVideoState();
    };
    pc.setRemoteDescription(p.data.desc).then(function () {
      var jobs = pc.getTransceivers().map(function (tr) {
        var kind = tr.receiver && tr.receiver.track && tr.receiver.track.kind;
        var track = rtc.local.getTracks().filter(function (t) { return t.kind === kind; })[0];
        if (!track) return null;
        tr.direction = "sendrecv";
        return tr.sender.replaceTrack(track);
      });
      return Promise.all(jobs);
    }).then(function () { return pc.createAnswer(); }).then(function (a) { return pc.setLocalDescription(a); })
      .then(function () { return gathered(pc); }).then(function () { rtcSend(p.from, "answer", desc(pc)); })
      .catch(function (e) { $("cam-state").textContent = "Video error with " + name + ": " + errName(e); });
  }

  // ----- rider -----
  function riderConnect() {
    if (rtc.pc) { try { rtc.pc.close(); } catch (x) {} }
    if (!rtc.joined || !rtc.live || !rtc.coachId) { rtc.pc = null; riderVideoState(); return; }
    var pc = new RTCPeerConnection(ICE); rtc.pc = pc; rtc.lastOffer = Date.now();
    if (rtc.cam) pc.addTrack(rtc.cam.getVideoTracks()[0], rtc.cam); else pc.addTransceiver("video", { direction: "recvonly" });
    if (rtc.mic) pc.addTrack(rtc.mic.getAudioTracks()[0], rtc.mic); else pc.addTransceiver("audio", { direction: "recvonly" });
    var remote = new MediaStream();
    pc.ontrack = function (ev) {
      remote.addTrack(ev.track);
      var v = $("cam-coach"); if (v.srcObject !== remote) v.srcObject = remote;
      v.hidden = false; v.play().catch(function () {});
      $("video-sound").hidden = !v.muted;
    };
    pc.onconnectionstatechange = function () { if (pc.connectionState === "connected") capVideo(pc, 300000); riderVideoState(); };
    pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).then(function () { return gathered(pc); })
      .then(function () { if (rtc.pc === pc) rtcSend(rtc.coachId, "offer", { desc: desc(pc), name: me.name, cam: !!rtc.cam, mic: !!rtc.mic }); })
      .catch(function (e) { $("video-status").textContent = "Video error: " + errName(e); });
    riderVideoState();
  }
  function riderRtc(p) {
    if (p.type === "answer" && rtc.pc && rtc.pc.signalingState === "have-local-offer") rtc.pc.setRemoteDescription(p.data).catch(function (e) { $("video-status").textContent = "Video error: " + errName(e); });
  }
  function riderTick() {
    riderVideoState();
    if (!rtc.joined || !rtc.live || !rtc.coachId) return;
    var st = rtc.pc ? rtc.pc.connectionState : "none";
    if (st === "connected") return;
    if (!rtc.pc || st === "failed" || st === "closed" || Date.now() - rtc.lastOffer > 12000) riderConnect();
  }
  function riderVideoState() {
    var el = $("video-status");
    if (!RTC_OK) { el.textContent = "Video isn't supported in this browser."; return; }
    if (!rtc.live) { el.textContent = "The coach's camera is off."; return; }
    if (!rtc.joined) { el.textContent = "The coach is live."; return; }
    var st = rtc.pc ? rtc.pc.connectionState : "new";
    var extra = (rtc.cam ? " · camera on" : "") + (rtc.mic ? " · the coach can hear you" : "");
    el.textContent = st === "connected" ? "Live" + extra : st === "failed" ? "Connection failed, retrying…" : "Connecting to the coach…";
  }
  function riderMedia(kind) {
    var key = kind === "video" ? "cam" : "mic";
    if (rtc[key]) {
      rtc[key].getTracks().forEach(function (t) { t.stop(); }); rtc[key] = null;
      if (kind === "video") $("cam-me").hidden = true;
      mediaButtons(); riderConnect(); return;
    }
    var c = kind === "video" ? { video: { width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { ideal: 15 } } } : { audio: { echoCancellation: true, noiseSuppression: true } };
    $("video-status").textContent = kind === "video" ? "Allow the camera…" : "Allow the microphone…";
    navigator.mediaDevices.getUserMedia(c).then(function (s) {
      rtc[key] = s;
      if (kind === "video") { var v = $("cam-me"); v.srcObject = s; v.hidden = false; v.play().catch(function () {}); }
      mediaButtons(); riderConnect();
    }, function (e) {
      $("video-status").textContent = (kind === "video" ? "Camera" : "Microphone") + " blocked (" + errName(e) + "). Allow it for this site in the browser settings.";
    });
  }
  function mediaButtons() {
    var show = rtc.live && rtc.joined;
    $("video-cam").hidden = !show; $("video-mic").hidden = !show;
    $("video-cam").textContent = rtc.cam ? "Camera off" : "Camera on";
    $("video-mic").textContent = rtc.mic ? "Mute mic" : "Talk to the coach";
    $("video-join").textContent = rtc.joined ? "Stop video" : "Watch the coach";
  }
  function showVideo(live, coachId) {
    if (me.role === "coach") return;
    var was = rtc.live;
    rtc.live = !!live; if (coachId) rtc.coachId = String(coachId).slice(0, 20);
    $("video-join").hidden = !rtc.live;
    if (!rtc.live && rtc.pc) { try { rtc.pc.close(); } catch (x) {} rtc.pc = null; $("cam-coach").hidden = true; }
    mediaButtons();
    if (rtc.live && !was) showMessage("The coach turned the camera on");
  }
  function initVideo() {
    if (me.role === "coach") { $("cam-start").onclick = coachCam; setInterval(coachVideoState, 2000); return; }
    $("video-join").onclick = function () {
      if (!RTC_OK) return riderVideoState();
      rtc.joined = !rtc.joined;
      if (!rtc.joined) { if (rtc.pc) { try { rtc.pc.close(); } catch (x) {} } rtc.pc = null; $("cam-coach").hidden = true; }
      mediaButtons(); riderConnect();
    };
    $("video-cam").onclick = function () { riderMedia("video"); };
    $("video-mic").onclick = function () { riderMedia("audio"); };
    $("video-sound").onclick = function () { var v = $("cam-coach"); v.muted = false; v.play().catch(function () {}); $("video-sound").hidden = true; };
    setInterval(riderTick, 2000);
    riderVideoState();
  }

  // ---------- messages ----------
  function showMessage(text, from) {
    var el = $("msg"); el.textContent = (from ? from + ": " : "") + text; el.hidden = false;
    clearTimeout(showMessage.t); showMessage.t = setTimeout(function () { el.hidden = true; }, 9000);
  }

  // ---------- render: shared profile bar ----------
  function renderProfile(c) {
    var st = session.steps, el = $("profile");
    if (!st) { el.innerHTML = ""; return; }
    var tot = totalOf(st);
    if (el.dataset.plan !== session.plan) {
      el.dataset.plan = session.plan;
      el.innerHTML = st.map(function (s) {
        return '<i style="flex:' + s.dur + ";height:" + Math.min(100, Math.max(18, (s.pct - 30) / 0.9)) + "%;background:" + zoneColor(s.pct) + '"></i>';
      }).join("") + '<b id="cursor"></b>';
    }
    $("cursor").style.left = Math.min(100, c.elapsed / tot * 100) + "%";
    $("t-done").textContent = clock(Math.min(c.elapsed, tot));
    $("t-left").textContent = clock(Math.max(0, tot - c.elapsed));
  }

  // ---------- render: athlete ----------
  function renderAthlete() {
    var now = Date.now();
    var w = stale(live.wAt) ? null : live.w, cad = stale(live.cadAt) ? null : live.cad, bpm = stale(live.bpmAt) ? null : live.bpm;
    var c = current();
    var coachGone = !session.coachAt || now - session.coachAt > 6000;
    $("wait").hidden = !!(c && !coachGone);
    $("main").hidden = !(c && !coachGone);
    $("w").textContent = w == null ? "--" : w;
    $("cad").textContent = cad == null ? "--" : cad;
    $("bpm").textContent = bpm == null ? "--" : bpm;
    $("bal").textContent = live.balance ? "L " + live.balance.left + " / R " + live.balance.right : "";
    if (c) {
      if (c.done) {
        $("iname").textContent = "Session complete"; $("count").textContent = "0:00"; $("target").textContent = "--";
        $("next").textContent = "Great work!"; $("state").textContent = "Done"; $("state").className = "state on";
      } else {
        $("iname").textContent = c.step.name + " · " + c.step.pct + "% FTP";
        $("count").textContent = clock(c.remaining);
        $("target").textContent = c.target;
        $("next").textContent = c.next ? "Next: " + c.next.name + " · " + clock(c.next.dur) + " · " + Math.round(c.next.pct / 100 * me.ftp * session.mult / 100 * myMult / 100) + " W" : "Last interval";
        var ratio = w == null ? null : w / c.target;
        var st = statusOf(ratio, c.step.pct, w == null);
        var label = { on: "On target", under: "Push +" + Math.max(1, Math.round(c.target - w)) + " W", over: "Ease off −" + Math.max(1, Math.round(w - c.target)) + " W", easy: "Easy, recover", none: "No power data" }[st];
        $("state").textContent = label; $("state").className = "state " + st;
        $("bar").style.width = (w == null ? 0 : Math.min(100, w / (c.target * 1.5) * 100)) + "%";
        $("bar").className = "fill " + st;
        // ERG: the trainer follows the target
        if (ergOn && power && power.control && c.target && c.target !== lastErgTarget && session.running) {
          lastErgTarget = c.target; power.setErg(c.target);
        }
      }
      if (session.running === false && !c.done) $("state").textContent = "Paused by the coach";
      $("coach-name").textContent = "with " + (session.coachName || "Coach");
      renderProfile(c);
      // board
      var rows = Object.keys(riders).filter(function (id) { return now - riders[id].at < 15000; }).map(function (id) {
        var r = riders[id], a = avg3(r), t = c.targetOf(r.ftp);
        return { name: r.name, pct: a != null && t ? a / t : null, you: false };
      });
      var myT = c.target ? c.target : null;
      rows.push({ name: (me.name || "You") + " (you)", pct: w != null && myT ? w / myT : null, you: true });
      rows.sort(function (a, b) { return (b.pct || 0) - (a.pct || 0); });
      $("board").innerHTML = rows.map(function (r, i) {
        var p = r.pct == null ? "--" : Math.round(r.pct * 100) + "%";
        var cls = r.pct == null ? "" : r.pct < 0.9 ? "under" : r.pct > 1.08 ? "over" : "on";
        return '<li class="' + (r.you ? "you" : "") + '"><span class="rk">' + (i + 1) + "</span><span class=\"nm\">" + esc(r.name) + '</span><span class="pc ' + cls + '">' + p + "</span></li>";
      }).join("");
      $("count-riders").textContent = rows.length + (rows.length > 1 ? " riders" : " rider");
    }
    $("mymult").textContent = myMult + "%";
  }

  // ---------- render: coach ----------
  function renderCoach() {
    var now = Date.now(), c = current();
    var started = !!session.steps;
    $("c-start").textContent = !started || (!session.running && sessionElapsed() === 0) ? "Start session" : session.running ? "Pause" : (c && c.done ? "Restart" : "Resume");
    $("c-mult").textContent = session.mult + "%";
    if (c && !c.done) {
      $("c-iname").textContent = c.step.name + " · " + c.step.pct + "% FTP";
      $("c-count").textContent = clock(c.remaining);
      $("c-next").textContent = c.next ? "Next: " + c.next.name + " · " + clock(c.next.dur) : "Last interval";
    } else if (c && c.done) {
      $("c-iname").textContent = "Session complete"; $("c-count").textContent = "0:00"; $("c-next").textContent = "";
    } else {
      $("c-iname").textContent = "Not started"; $("c-count").textContent = "--:--"; $("c-next").textContent = "Pick a workout, share the link, then start.";
    }
    if (c) renderProfile(c);
    var ids = Object.keys(riders).filter(function (id) { return now - riders[id].at < 20000; });
    var order = { none: 0, under: 1, over: 2, on: 3, easy: 4 };
    var counts = { on: 0, under: 0, over: 0, none: 0, easy: 0 };
    var cards = ids.map(function (id) {
      var r = riders[id], isStale = now - r.at > 5000, a = avg3(r), t = c && c.step ? c.targetOf(r.ftp) : null;
      var ratio = a != null && t ? a / t : null;
      var st = c && c.step ? statusOf(ratio, c.step.pct, isStale || r.w == null) : (isStale ? "none" : "easy");
      var hrHigh = r.maxhr && r.hr && r.hr >= 0.95 * r.maxhr;
      counts[st]++;
      return { id: id, r: r, st: st, ratio: ratio, t: t, hrHigh: hrHigh };
    });
    cards.sort(function (a, b) { return (a.hrHigh ? -1 : 0) - (b.hrHigh ? -1 : 0) || order[a.st] - order[b.st] || a.r.name.localeCompare(b.r.name); });
    $("c-riders").textContent = ids.length + (ids.length === 1 ? " rider" : " riders");
    $("c-sum").textContent = c && c.step && c.step.pct < 75 ? "easy interval" : counts.on + " on target · " + counts.under + " under · " + counts.over + " over · " + counts.none + " no data";
    $("grid").innerHTML = cards.length ? cards.map(function (x) {
      var r = x.r;
      var chip = x.hrHigh ? "HR " + r.hr + " (≥95% max)" : { on: "On target", under: "Under", over: "Over", none: "No data", easy: "Easy" }[x.st];
      var spark = r.hist.slice(-20).map(function (v) {
        var h = x.t ? Math.max(8, Math.min(100, (v / (x.t * 1.4)) * 100)) : Math.min(100, v / (r.ftp * 1.4) * 100);
        return '<i style="height:' + h + '%"></i>';
      }).join("");
      return '<div class="rc ' + (x.hrHigh ? "hr" : x.st) + '"><div class="rh"><b>' + esc(r.name) + '</b><span class="chip">' + esc(chip) + "</span></div>" +
        '<div class="rp">' + (x.ratio == null ? "--" : Math.round(x.ratio * 100) + "%") + "<small>" + (r.w == null ? "--" : r.w) + (x.t ? " / " + Math.round(x.t) : "") + " W</small></div>" +
        '<div class="spark">' + spark + "</div>" +
        '<div class="rm"><span>♥ ' + (r.hr || "--") + "</span><span>" + (r.cad == null ? "--" : r.cad) + " rpm</span><span>FTP " + r.ftp + "</span></div>" +
        '<button data-cheer="' + esc(x.id) + '">Cheer ' + esc(r.name) + "</button></div>";
    }).join("") : '<p class="empty">No riders yet. Send them the room link below. They appear here as soon as they join.</p>';
  }

  // ---------- coach actions ----------
  function coachBroadcast() {
    if (transport) transport.send("video", { live: rtc.live, cid: me.id }); // also before the workout starts
    if (!transport || !session.steps) return;
    var e = sessionElapsed();
    if (session.running && e >= totalOf(session.steps)) { session.elapsed = totalOf(session.steps); session.running = false; }
    transport.send("state", { plan: session.plan, elapsed: sessionElapsed(), running: session.running, mult: session.mult, coach: me.name, live: rtc.live, cid: me.id });
  }
  function initCoach() {
    var sel = $("c-plan");
    sel.innerHTML = Object.keys(PLANS).map(function (k) { return '<option value="' + k + '">' + PLANS[k].name + "</option>"; }).join("");
    $("c-start").onclick = function () {
      var c = current();
      if (!session.steps || (c && c.done)) {
        session.plan = sel.value; session.steps = steps(sel.value); session.elapsed = 0; session.running = true; session.startLocal = Date.now();
        delete $("profile").dataset.plan;
      } else if (session.running) { session.elapsed = sessionElapsed(); session.running = false; }
      else { session.running = true; session.startLocal = Date.now(); }
      coachBroadcast();
    };
    sel.onchange = function () { if (!session.running) { session.plan = sel.value; session.steps = steps(sel.value); session.elapsed = 0; delete $("profile").dataset.plan; coachBroadcast(); } };
    $("c-add").onclick = function () { shift(-30); };
    $("c-skip").onclick = function () { var c = current(); if (c && !c.done) shift(c.remaining); };
    $("c-down").onclick = function () { session.mult = Math.max(70, session.mult - 5); coachBroadcast(); };
    $("c-up").onclick = function () { session.mult = Math.min(130, session.mult + 5); coachBroadcast(); };
    $("c-send").onclick = function () {
      var t = $("c-text").value.trim(); if (!t) return;
      transport.send("msg", { text: t, from: me.name || "Coach" }); showMessage("Sent: " + t); $("c-text").value = "";
    };
    $("grid").onclick = function (ev) {
      var id = ev.target && ev.target.getAttribute("data-cheer");
      if (id) { transport.send("cheer", { to: id, from: me.name || "Coach" }); showMessage("Cheer sent to " + (riders[id] ? riders[id].name : "rider")); }
    };
    function shift(sec) { // positive = move forward in the plan
      if (!session.steps) return;
      session.elapsed = Math.max(0, sessionElapsed() + sec); session.startLocal = Date.now();
      coachBroadcast();
    }
  }

  // ---------- join ----------
  function share() {
    var url = location.origin + location.pathname + "?room=" + room + (LOCAL ? "&local=1" : "");
    $("share-url").textContent = url;
    $("share-btn").onclick = function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { $("share-btn").textContent = "Copied"; }, function () { selectText($("share-url")); });
      else selectText($("share-url"));
    };
  }
  function selectText(el) { var r = document.createRange(); r.selectNodeContents(el); var s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  function wakeLock() { try { if (navigator.wakeLock) navigator.wakeLock.request("screen").catch(function () {}); } catch (e) {} }

  function start(role) {
    me.name = $("j-name").value.trim().slice(0, 20) || (role === "coach" ? "Coach" : "Rider");
    me.ftp = Math.max(80, Math.min(500, parseInt($("j-ftp").value, 10) || 200));
    me.maxhr = Math.max(0, Math.min(230, parseInt($("j-maxhr").value, 10) || 0));
    me.role = role;
    room = ($("j-room").value || room || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || Math.random().toString(36).slice(2, 6).toUpperCase();
    store("ll-name", me.name); store("ll-ftp", String(me.ftp)); store("ll-maxhr", String(me.maxhr || ""));
    $("join").hidden = true;
    $(role === "coach" ? "coach" : "athlete").hidden = false;
    $("room-code").textContent = room;
    $("top").hidden = false;
    history.replaceState(null, "", "?room=" + room + (role === "coach" ? "&role=coach" : "") + (LOCAL ? "&local=1" : "") + (SIM ? "&sim=1" : ""));
    transport = connect();
    share();
    initChat();
    initVideo();
    wakeLock();
    if (role === "coach") {
      initCoach();
      setInterval(coachBroadcast, 1000);
      setInterval(renderCoach, 500);
    } else {
      initSensors();
      $("m-down").onclick = function () { myMult = Math.max(70, myMult - 5); lastErgTarget = null; };
      $("m-up").onclick = function () { myMult = Math.min(130, myMult + 5); lastErgTarget = null; };
      setInterval(function () {
        if (SIM) simTick();
        var w = stale(live.wAt) ? null : live.w;
        transport.send("m", { id: me.id, name: me.name, ftp: me.ftp, maxhr: me.maxhr, w: w, hr: stale(live.bpmAt) ? null : live.bpm, cad: stale(live.cadAt) ? null : live.cad });
      }, 1000);
      setInterval(renderAthlete, 250);
    }
  }

  // ---------- boot ----------
  $("j-name").value = store("ll-name") || "";
  $("j-ftp").value = store("ll-ftp") || "";
  $("j-maxhr").value = store("ll-maxhr") || "";
  $("j-room").value = room;
  $("j-athlete").onclick = function () { start("athlete"); };
  $("j-coach").onclick = function () { start("coach"); };
  if (qs.get("role") === "coach") $("j-coach").classList.add("p");
  if (!LOCAL && !SUPABASE_ANON_KEY) $("cfg").hidden = false;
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
