// Theme toggle, and an anonymous page-view count (no cookies, no identifiers).
(function () {
  var root = document.documentElement;
  var btn = document.querySelector(".theme");
  function current() {
    var set = root.dataset.theme;
    if (set) return set;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  if (btn) btn.addEventListener("click", function () {
    var next = current() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (e) {}
  });

  // Page counts skip automated browsers and browsers marked with localStorage "smaverk:nocount" (our own).
  var api = document.body.dataset.api, own = false;
  try { own = !!localStorage.getItem("smaverk:nocount"); } catch (e) {}
  if (api && navigator.sendBeacon && !navigator.webdriver && !own && !/^(localhost|127\.|192\.168\.)/.test(location.hostname)) {
    try {
      var ref = document.referrer && new URL(document.referrer).hostname !== location.hostname ? new URL(document.referrer).hostname : "";
      var src = new URLSearchParams(location.search).get("ref") || "";
      navigator.sendBeacon(api + "/hit", JSON.stringify({ p: location.pathname, r: ref, s: src }));
    } catch (e) {}
  }

  // Open the turn named in the address (#t-1234) and make sure it is visible.
  function reveal() {
    var id = location.hash.slice(1);
    if (!id) return;
    var el = document.getElementById(id);
    if (!el) return;
    var d = el.querySelector("details");
    if (d) d.open = true;
  }
  window.addEventListener("hashchange", reveal);
  reveal();
})();
