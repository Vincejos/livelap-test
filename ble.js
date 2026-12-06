// Livelap Web Bluetooth layer, shared by the sensor test and the live room.
// Same parsing rules as src/ble in the app. Tested in Bluefy (iPhone) and Chrome.
(function (global) {
  "use strict";

  function uint16(b, o) { return b[o] | (b[o + 1] << 8); }
  function int16(b, o) { var v = uint16(b, o); return v > 32767 ? v - 65536 : v; }

  var parse = {
    heartRate: function (b) {
      if (b.length < 2) return null;
      var is16 = (b[0] & 1) !== 0;
      if (is16 && b.length < 3) return null;
      var bpm = is16 ? uint16(b, 1) : b[1];
      return bpm > 20 && bpm < 250 ? bpm : null;
    },
    cyclingPower: function (b) {
      if (b.length < 4) return null;
      var w = int16(b, 2);
      return w >= 0 && w < 2500 ? w : null;
    },
    crank: function (b) {
      if (b.length < 4) return null;
      var f = uint16(b, 0);
      if (!(f & 0x20)) return null;
      var o = 4;
      if (f & 0x01) o += 1;
      if (f & 0x04) o += 2;
      if (f & 0x10) o += 6;
      if (o + 4 > b.length) return null;
      return { revs: uint16(b, o), time: uint16(b, o + 2) };
    },
    balance: function (b) {
      if (b.length < 5) return null;
      var f = uint16(b, 0);
      if (!(f & 0x01)) return null;
      var pct = b[4] / 2;
      if (pct <= 0 || pct >= 100) return null;
      var left = (f & 0x02) ? pct : 100 - pct;
      return { left: Math.round(left), right: Math.round(100 - left) };
    },
    bike: function (b) {
      var out = { powerW: null, cadenceRpm: null };
      if (b.length < 2) return out;
      var f = uint16(b, 0), o = 2;
      function need(n) { return o + n <= b.length; }
      if (!(f & 0x01)) { if (!need(2)) return out; o += 2; }
      if (f & 0x02) { if (!need(2)) return out; o += 2; }
      if (f & 0x04) { if (!need(2)) return out; out.cadenceRpm = uint16(b, o) / 2; o += 2; }
      if (f & 0x08) { if (!need(2)) return out; o += 2; }
      if (f & 0x10) { if (!need(3)) return out; o += 3; }
      if (f & 0x20) { if (!need(2)) return out; o += 2; }
      if (f & 0x40) { if (!need(2)) return out; var w = int16(b, o); out.powerW = w >= 0 && w < 2500 ? w : null; }
      return out;
    }
  };

  function setTargetPower(w) { w = Math.max(0, Math.min(2000, Math.round(w))); return new Uint8Array([0x05, w & 255, (w >> 8) & 255]); }

  function CrankCadence() { this.prev = null; this.lastEventAt = 0; this.rpm = null; }
  CrankCadence.prototype.update = function (s, now) {
    var p = this.prev; this.prev = s;
    if (!p) { this.lastEventAt = now; return this.rpm; }
    var dr = (s.revs - p.revs) & 0xffff, dt = (s.time - p.time) & 0xffff;
    if (dr === 0 || dt === 0) { if (now - this.lastEventAt > 3000) this.rpm = 0; return this.rpm; }
    this.lastEventAt = now;
    var rpm = dr / (dt / 1024) * 60;
    if (rpm < 250) this.rpm = Math.round(rpm);
    return this.rpm;
  };
  function reconnectDelay(n) { return Math.min(15000, 1000 * Math.pow(2, Math.max(0, n))); }

  function U(n) { return "0000" + n.toString(16) + "-0000-1000-8000-00805f9b34fb"; }
  var HR = 0x180d, CP = 0x1818, FTMS = 0x1826;
  // Tacx trainers also take ANT+ FE-C messages over Bluetooth (works on Tacx models without FTMS control).
  var FEC = "6e40fec1-b5a3-f393-e0a9-e50e24dcca9e", FEC_TX = "6e40fec3-b5a3-f393-e0a9-e50e24dcca9e";
  // FE-C acknowledged message: sync, length 9, id 0x4F, channel 5, 8-byte page, XOR checksum
  function fecMessage(page) {
    var m = [0xa4, 0x09, 0x4f, 0x05].concat(page), x = 0;
    for (var i = 0; i < m.length; i++) x ^= m[i];
    return new Uint8Array(m.concat([x]));
  }
  // page 49: target power in 0.25 W units; page 48: basic resistance in 0.5 % units (0 = free riding)
  function fecTargetPower(w) { var q = Math.max(0, Math.min(4000, Math.round(w))) * 4; return fecMessage([0x31, 0xff, 0xff, 0xff, 0xff, 0xff, q & 255, (q >> 8) & 255]); }
  function fecFree() { return fecMessage([0x30, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00]); }
  function svcOf(server, n) { return server.getPrimaryService(n).catch(function () { return server.getPrimaryService(U(n)); }); }
  function charOf(svc, n) { return svc.getCharacteristic(n).catch(function () { return svc.getCharacteristic(U(n)); }); }
  function bytes(ev) { var v = ev.target.value; return new Uint8Array(v.buffer, v.byteOffset || 0, v.byteLength); }
  function msg(e) { return e && e.message ? e.message : String(e); }

  function available() { return !!(global.navigator.bluetooth && global.navigator.bluetooth.requestDevice); }

  // kind: "power" or "hr". cb: { state(s, info), data({w, cad, bpm, balance}), log(text) }
  function Link(kind, cb) {
    this.kind = kind; this.cb = cb; this.device = null; this.closed = true; this.attempt = 0; this.timer = null;
    this.cadence = new CrankCadence(); this.control = null; this.fec = null; this.ergWhy = ""; this.ergWatts = null; this.lastFtmsAt = 0;
  }
  Link.prototype.pick = function () {
    var self = this;
    if (!available()) { this.cb.log("No Bluetooth in this browser. On iPhone use the Bluefy app; on Android use Chrome."); return Promise.resolve(false); }
    // Bluefy: the filtered power list stays empty and numeric optionalServices are refused (error 2),
    // so power uses the all-devices list with full ids. Heart rate works with a short-id filter.
    var opts = this.kind === "hr"
      ? { filters: [{ services: [HR] }] }
      : { acceptAllDevices: true, optionalServices: [U(CP), U(FTMS), FEC] };
    return global.navigator.bluetooth.requestDevice(opts).then(function (d) {
      self.device = d; self.closed = false; self.attempt = 0;
      d.addEventListener("gattserverdisconnected", function () { self.dropped(); });
      if (/assioma/i.test(d.name || "") && /r$/i.test(d.name || "")) self.cb.log("With dual Assioma pedals, pick the left one (L): it sends both legs.");
      return self.open().then(function () { return true; });
    }, function (e) { self.cb.log("Sensor not selected (" + msg(e) + ")"); return false; });
  };
  Link.prototype.open = function () {
    var self = this;
    this.cb.state("connecting", { name: this.device.name });
    return this.device.gatt.connect().then(function (server) {
      return self.kind === "hr" ? self.subHr(server) : self.subPower(server);
    }).then(function () {
      self.attempt = 0;
      var erg = self.control ? "FTMS" : self.fec ? "Tacx FE-C" : "";
      self.cb.state("connected", { name: self.device.name, erg: !!erg, ergKind: erg, ergWhy: self.ergWhy });
      if (self.kind === "power" && !erg) self.cb.log("Connected, but this trainer can't be controlled here (ERG off): " + self.ergWhy);
      if (self.kind === "power" && self.ergWatts !== null) self.setErg(self.ergWatts);
    }).catch(function (e) { self.cb.log("Connection error: " + msg(e)); self.dropped(); });
  };
  Link.prototype.subHr = function (server) {
    var self = this;
    return svcOf(server, HR).then(function (s) { return charOf(s, 0x2a37); }).then(function (c) {
      c.addEventListener("characteristicvaluechanged", function (ev) { self.cb.data({ bpm: parse.heartRate(bytes(ev)) }); });
      return c.startNotifications();
    });
  };
  Link.prototype.subPower = function (server) {
    var self = this;
    function get(n) { return svcOf(server, n).then(function (s) { return s; }, function () { return null; }); }
    function sub(svc, id, onData) {
      return charOf(svc, id).then(function (c) {
        c.addEventListener("characteristicvaluechanged", function (ev) { onData(bytes(ev)); });
        return c.startNotifications();
      }).catch(function (e) { self.cb.log("Could not subscribe (" + msg(e) + ")"); });
    }
    function getFec() { return server.getPrimaryService(FEC).then(function (s) { return s; }, function () { return null; }); }
    self.control = null; self.fec = null; self.ergWhy = "";
    return Promise.all([get(FTMS), get(CP), getFec()]).then(function (found) {
      var jobs = [], why = [];
      if (!found[0] && !found[1]) throw new Error("this device has no power data");
      if (found[0]) {
        jobs.push(sub(found[0], 0x2ad2, function (b) {
          var x = parse.bike(b); self.lastFtmsAt = Date.now();
          self.cb.data({ w: x.powerW, cad: x.cadenceRpm });
        }));
        jobs.push(charOf(found[0], 0x2ad9).then(function (cp) {
          self.control = cp;
          cp.addEventListener("characteristicvaluechanged", function (ev) {
            var b = bytes(ev);
            if (b[0] === 0x80 && b[2] !== 1) self.cb.log("Trainer refused command 0x" + b[1].toString(16) + " (code " + b[2] + ")");
          });
          return cp.startNotifications();
        }).catch(function (e) { self.control = null; why.push("FTMS control refused (" + msg(e) + "). Close Zwift or any other app using the trainer"); }));
      } else why.push("no FTMS service");
      if (found[2]) {
        jobs.push(charOf(found[2], FEC_TX).then(function (c) { self.fec = c; }, function (e) { why.push("FE-C channel refused (" + msg(e) + ")"); }));
      }
      if (found[1]) {
        jobs.push(sub(found[1], 0x2a63, function (b) {
          if (Date.now() - self.lastFtmsAt < 2000) return; // the trainer channel already gives power and cadence
          var crank = parse.crank(b), out = { w: parse.cyclingPower(b), balance: parse.balance(b) };
          if (crank) out.cad = self.cadence.update(crank, Date.now());
          self.cb.data(out);
        }));
      }
      return Promise.all(jobs).then(function () { if (self.control) self.fec = null; self.ergWhy = why.join("; ") || "not supported"; });
    });
  };
  Link.prototype.writeFec = function (b) {
    var c = this.fec;
    if (!c) return Promise.reject(new Error("no trainer control"));
    return c.writeValueWithoutResponse ? c.writeValueWithoutResponse(b).catch(function () { return c.writeValue(b); }) : c.writeValue(b);
  };
  Link.prototype.write = function (b) {
    var c = this.control;
    if (!c) return Promise.reject(new Error("no trainer control"));
    return c.writeValueWithResponse ? c.writeValueWithResponse(b) : c.writeValue(b);
  };
  Link.prototype.setErg = function (w) {
    var self = this;
    this.ergWatts = Math.max(50, Math.min(1000, Math.round(w)));
    if (!this.control && this.fec) return this.writeFec(fecTargetPower(this.ergWatts)).then(function () { return true; }, function (e) { self.cb.log("ERG failed: " + msg(e)); return false; });
    if (!this.control) return Promise.resolve(false);
    return this.write(new Uint8Array([0x00]))
      .then(function () { return self.write(new Uint8Array([0x07])); })
      .then(function () { return self.write(setTargetPower(self.ergWatts)); })
      .then(function () { return true; }, function (e) { self.cb.log("ERG failed: " + msg(e)); return false; });
  };
  Link.prototype.ergOff = function () {
    this.ergWatts = null;
    var self = this;
    if (!this.control && this.fec) return this.writeFec(fecFree()).catch(function (e) { self.cb.log("ERG stop failed: " + msg(e)); });
    if (!this.control) return Promise.resolve();
    return this.write(new Uint8Array([0x01])).catch(function (e) { self.cb.log("ERG stop failed: " + msg(e)); });
  };
  Link.prototype.dropped = function () {
    var self = this;
    this.control = null; this.fec = null;
    if (this.closed || this.timer) return;
    var delay = reconnectDelay(this.attempt++);
    this.cb.state("reconnecting", {});
    this.timer = setTimeout(function () { self.timer = null; if (!self.closed) self.open(); }, delay);
  };
  Link.prototype.disconnect = function () {
    this.closed = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.device && this.device.gatt.connected) this.device.gatt.disconnect();
    this.control = null; this.fec = null;
    this.cb.state("disconnected", {});
  };

  global.LivelapBLE = { parse: parse, setTargetPower: setTargetPower, fecTargetPower: fecTargetPower, fecFree: fecFree, CrankCadence: CrankCadence, reconnectDelay: reconnectDelay, available: available, Link: Link };
})(window);
