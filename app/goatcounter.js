// Privacy-friendly GoatCounter pageviews for the CallUp SPA.
// count.js is loaded with no_onload so this file owns the first hit and later
// client-side navigations, without counting the opening screen twice.
(function () {
  var SENSITIVE = {
    invite: 1, ticket: 1, token: 1, friend: 1, email: 1, oobCode: 1, ref: 1, code: 1
  };
  var last = null;
  var pending = null;
  var tries = 0;

  function currentView() {
    var admin = document.querySelector(".sm-nav.on[data-view]");
    if (admin && admin.getAttribute("data-view")) return admin.getAttribute("data-view");
    var tab = document.querySelector(".mob-tabs [data-tab].on");
    if (tab && tab.getAttribute("data-tab")) return tab.getAttribute("data-tab");
    return "";
  }

  function trackedPath() {
    var path = location.pathname || "/";
    var view = currentView();
    if (view) path = path.replace(/\/?$/, "/") + view;
    var params;
    try { params = new URLSearchParams(location.search); }
    catch (e) { params = new URLSearchParams(); }
    Object.keys(SENSITIVE).forEach(function (key) { params.delete(key); });
    var search = params.toString();
    return path + (search ? "?" + search : "") + (location.hash || "");
  }

  function send(path) {
    if (!path || path === last) return;
    var gc = window.goatcounter;
    if (!gc || typeof gc.count !== "function") {
      pending = path;
      if (tries < 50) {
        tries += 1;
        setTimeout(flush, 100);
      }
      return;
    }
    if (typeof gc.filter === "function" && gc.filter()) return;
    last = path;
    pending = null;
    tries = 0;
    window.goatcounter?.count?.({ path: path });
  }

  function flush() {
    send(pending || trackedPath());
  }

  function tick() {
    send(trackedPath());
  }

  function wrap(name) {
    var orig = history[name];
    if (typeof orig !== "function") return;
    history[name] = function () {
      var ret = orig.apply(this, arguments);
      tick();
      return ret;
    };
  }

  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", tick);
  window.addEventListener("hashchange", tick);
  var counterScript = document.querySelector("script[data-goatcounter]");
  if (counterScript) counterScript.addEventListener("load", tick);

  var root = document.getElementById("app") || document.body;
  if (root && typeof MutationObserver === "function") {
    new MutationObserver(tick).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tick);
  else tick();
})();
