/*! AgentLens beacon (MIT). No cookies, no storage, no cross-site IDs. github.com/robortdog/agentlens */
(function (w, d, n) {
  var s = d.currentScript || {}, ds = s.dataset || {};
  var ep = ds.endpoint || "/_al/b";
  var tp = ds.tokenParam || "al_sid";
  var en = (ds.engines || "synxis.com,sevenrooms.com,tablecheck.com,chope.co,opentable.com").split(",");
  // Respect Global Privacy Control / Do Not Track unless the site owner opts out of that default.
  if (ds.respectDnt !== "false" && (n.globalPrivacyControl || n.doNotTrack === "1")) return;
  var t0 = Date.now(), ix = 0, sent = 0;
  function host(u) {
    try { return new URL(u, location.href).hostname; } catch { return ""; }
  }
  function headless() {
    var b = (n.userAgentData && n.userAgentData.brands) || [];
    for (var i = 0; i < b.length; i++) if (/headless/i.test(b[i].brand)) return 1;
    return /HeadlessChrome/.test(n.userAgent) || w.outerWidth === 0 ? 1 : 0;
  }
  function send(extra) {
    var q = {
      p: location.pathname,
      r: d.referrer ? host(d.referrer) : "",
      t: Date.now() - t0,
      ix: ix,
      vw: w.innerWidth,
      vh: w.innerHeight,
      wd: n.webdriver ? 1 : 0,
      hl: headless()
    };
    for (var k in extra) q[k] = extra[k];
    var u = ep + "?" + Object.keys(q).map(function (k) { return k + "=" + encodeURIComponent(q[k]); }).join("&");
    if (!(n.sendBeacon && n.sendBeacon(u))) new Image().src = u;
  }
  ["pointerdown", "keydown", "scroll", "touchstart"].forEach(function (e) {
    w.addEventListener(e, function () { ix++; }, { passive: true, capture: true });
  });
  // One beacon per page view, when the visitor leaves or hides the page (so dwell + interaction are known).
  function leave() {
    if (!sent++) send({});
  }
  w.addEventListener("pagehide", leave);
  d.addEventListener("visibilitychange", function () { if (d.visibilityState === "hidden") leave(); });
  // Booking-engine handoff: tag the outbound link with a random one-off token so the booking can be
  // matched back to this visit. The token is not stored anywhere in the browser.
  d.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var h = host(a.href);
    for (var i = 0; i < en.length; i++) {
      if (en[i] && (h === en[i] || h.slice(-en[i].length - 1) === "." + en[i])) {
        var c = new Uint8Array(8), tok = "";
        if (w.crypto) w.crypto.getRandomValues(c);
        for (var j = 0; j < 8; j++) tok += (c[j] | 0).toString(16).padStart(2, "0");
        var u = new URL(a.href);
        u.searchParams.set(tp, tok);
        a.href = u.toString();
        send({ h: 1, e: h, s: tok });
        return;
      }
    }
  }, true);
})(window, document, navigator);
