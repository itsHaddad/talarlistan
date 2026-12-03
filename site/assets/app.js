// Theme toggle, an anonymous page-view count (no cookies, no identifiers), the home figures, the pilot form,
// search, and old links to a speech on a meeting page. No inline scripts besides the theme (see html.ts).
(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- theme ----
  var btn = document.querySelector(".theme");
  function current() {
    var set = root.dataset.theme;
    if (set) return set;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  if (btn) btn.addEventListener("click", function () {
    var next = current() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.content = next === "dark" ? "#101216" : "#f7f6f2"; });
    try { localStorage.setItem("theme", next); } catch (e) {}
  });

  // ---- page count: skips automated browsers and browsers marked with localStorage "smaverk:nocount" (our own) ----
  var api = document.body.dataset.api, own = false;
  try { own = !!localStorage.getItem("smaverk:nocount"); } catch (e) {}
  if (api && navigator.sendBeacon && !navigator.webdriver && !own && !/^(localhost|127\.|192\.168\.)/.test(location.hostname)) {
    try {
      var ref = document.referrer && new URL(document.referrer).hostname !== location.hostname ? new URL(document.referrer).hostname : "";
      var src = new URLSearchParams(location.search).get("ref") || "";
      navigator.sendBeacon(api + "/hit", JSON.stringify({ p: location.pathname, r: ref, s: src }));
    } catch (e) {}
  }

  // ---- a speech named in the address (#t-1234) ----
  // On a meeting page the speeches live on the agenda items' own pages: send old links there.
  var map = document.getElementById("items");
  function reveal() {
    var id = location.hash.slice(1);
    if (!id) return;
    var el = document.getElementById(id);
    if (!el && map && /^t-\d+$/.test(id)) {
      var t = Number(id.slice(2)), items = [];
      try { items = JSON.parse(map.textContent); } catch (e) {}
      for (var i = 0; i < items.length; i++) if (t >= items[i][0] && t < items[i][1]) { location.replace(items[i][2] + "#" + id); return; }
      return;
    }
    if (!el) return;
    var d = el.querySelector("details");
    if (d) d.open = true;
  }
  window.addEventListener("hashchange", reveal);
  reveal();

  // "Visa mindre" sits at the foot of a long speech; closing it there left the reader far below, among the next
  // speeches. The speech's start comes back into view instead (design review pass 3, should-fix 2).
  document.addEventListener("toggle", function (e) {
    var d = e.target;
    if (d.tagName !== "DETAILS" || d.open) return;
    var t = d.closest(".turn");
    if (t && t.getBoundingClientRect().top < 0) t.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  }, true);

  // ---- the home figures count up once; the final value is in the HTML and holds the width ----
  var fmt = window.Intl ? new Intl.NumberFormat("sv-SE") : null;
  if (!reduce && window.requestAnimationFrame) document.querySelectorAll(".count[data-to]").forEach(function (c) {
    var to = Number(c.dataset.to), val = c.querySelector(".val");
    if (!val || !(to > 0)) return;
    var t0 = null, dur = 900;
    function step(now) {
      if (t0 === null) t0 = now + 150;
      var p = Math.min(1, Math.max(0, (now - t0) / dur)), e = 1 - Math.pow(1 - p, 3);
      var n = Math.round(to * e);
      val.textContent = fmt ? fmt.format(n) : String(n);
      if (p < 1) requestAnimationFrame(step);
    }
    val.textContent = "0";
    requestAnimationFrame(step);
  });

  // ---- pilot form: Swedish errors under each field, a status line instead of an alert ----
  var form = document.getElementById("pilot");
  if (form) {
    // "Be om Ånge" on the search page links here with ?bevaka=Ånge: the kommun is filled in, the rest is the visitor's.
    var want = new URLSearchParams(location.search).get("bevaka"), watch = document.getElementById("f-watch");
    if (want && watch && !watch.value) watch.value = want.slice(0, 60) + " kommun";
    var MSG = {
      name: "Skriv ditt namn.",
      org: "Skriv vilken organisation du kommer från.",
      email: "Skriv en e-postadress, till exempel namn@foretag.se.",
      watch: "Berätta kort vad ni vill bevaka, till exempel ett ämne, ett projekt eller några kommuner.",
    };
    function check(f) {
      var v = (f.value || "").trim(), bad = !v || (f.name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v));
      var e = document.getElementById("e-" + f.name);
      f.setAttribute("aria-invalid", bad ? "true" : "false");
      if (e) e.textContent = bad ? MSG[f.name] || "Fyll i fältet." : "";
      return !bad;
    }
    var fields = form.querySelectorAll("input[name], textarea[name]");
    fields.forEach(function (f) { f.addEventListener("blur", function () { if (f.value) check(f); }); f.addEventListener("input", function () { if (f.getAttribute("aria-invalid") === "true") check(f); }); });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var first = null;
      fields.forEach(function (f) { if (!check(f) && !first) first = f; });
      if (first) { first.focus(); return; }
      if (!form.dataset.api) { form.submit(); return; } // no endpoint configured: the mailto: action, after the same checks
      var b = form.querySelector("button[type=submit]"), st = document.getElementById("pilot-status");
      b.disabled = true; b.textContent = "Skickar …"; if (st) st.textContent = "";
      var data = {}; fields.forEach(function (f) { data[f.name] = f.value.trim(); });
      fetch(form.dataset.api + "/pilot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) })
        .then(function (r) { if (!r.ok) throw 0; form.innerHTML = '<p class="ok" role="status" tabindex="-1">Tack! Vi hör av oss inom två arbetsdagar.</p>'; var ok = form.querySelector(".ok"); if (ok) ok.focus(); })
        .catch(function () { b.disabled = false; b.textContent = "Anmäl intresse"; if (st) st.textContent = "Det gick inte att skicka just nu. Försök igen om en stund, eller mejla " + (form.dataset.contact || "oss") + "."; });
    });
  }

  // ---- search ----
  var box = document.getElementById("search");
  if (box) {
    if (!window.PagefindUI) { box.innerHTML = '<p class="empty">Sökningen kunde inte laddas. Försök igen om en stund.</p>'; return; }
    var ui = new window.PagefindUI({
      element: "#search", showSubResults: true, showImages: false, showEmptyFilters: false, resetStyles: false, excerptLength: 28,
      translations: { placeholder: "Sök på ord, frågor eller namn", search_label: "Sök i debatterna", filters_label: "Filtrera", many_results: "[COUNT] träffar för ”[SEARCH_TERM]”", one_result: "1 träff för ”[SEARCH_TERM]”", zero_results: "Inga träffar för ”[SEARCH_TERM]”", load_more: "Visa fler träffar", clear_search: "Rensa", searching: "Söker efter ”[SEARCH_TERM]” …" },
    });
    // The first search waits for the engine (about 160 KB, nearly 2 s on a phone). While the status says "Söker", or hits
    // are still being filled in, a line runs along the foot of the field (UiStandard: every wait over a second gets a
    // moving indicator). It sits in the field's frame, outside the flow, so nothing moves when it shows.
    var bar = document.createElement("div"); bar.className = "busy-bar"; bar.setAttribute("aria-hidden", "true"); bar.innerHTML = "<span></span>";
    var form = box.querySelector(".pagefind-ui__form"); if (form) form.prepend(bar); else box.prepend(bar);
    new MutationObserver(function () {
      var msg = box.querySelector(".pagefind-ui__message");
      box.classList.toggle("busy", (!!msg && /^Söker/.test(msg.textContent)) || !!box.querySelector(".pagefind-ui__loading"));
    }).observe(box, { childList: true, subtree: true, characterData: true });
    // A kommun named in the query gets a line above the hits: a link to its page, or the plain fact that it is not covered
    // yet and a way to ask for it. Names that are also common words ("Mark", "Berg", "Vara") count only as the whole query.
    var kommuner = []; try { kommuner = JSON.parse(box.dataset.kommuner || "[]"); } catch (e) {}
    var covered = kommuner.filter(function (k) { return k[1]; }).length;
    var COMMON = { ale: 1, berg: 1, bjuv: 1, habo: 1, heby: 1, hjo: 1, kil: 1, lund: 1, mark: 1, mora: 1, nora: 1, orsa: 1, osby: 1, sala: 1, vara: 1 };
    var lc = function (s) { return s.toLocaleLowerCase("sv").replace(/[^a-z0-9åäöéü -]+/g, " ").replace(/\s+/g, " ").trim(); };
    var html = function (s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); };
    var note = document.createElement("p"); note.className = "kommun-note"; note.setAttribute("role", "status"); note.hidden = true;
    var kommunIn = function (q) {
      var n = " " + lc(q) + " ", best = null;
      kommuner.forEach(function (k) {
        var name = lc(k[0]), whole = [name, name + "s", name + " kommun", name + "s kommun"].indexOf(lc(q)) >= 0;
        var inside = !COMMON[name] && (n.indexOf(" " + name + " ") >= 0 || n.indexOf(" " + name + "s ") >= 0);
        if ((whole || inside) && (!best || name.length > lc(best[0]).length)) best = k;
      });
      return best;
    };
    var showNote = function (q) {
      var k = q ? kommunIn(q) : null;
      if (!k) { note.hidden = true; note.textContent = ""; return; }
      var name = html(k[0]);
      note.innerHTML = k[1]
        ? "<span><b>" + name + "</b> är med.</span> <a href=\"" + k[1] + "\">Alla möten och debatter i " + name + "</a>"
        : "<span><b>" + name + "</b> är inte med än: Talarlistan har " + covered + " av " + kommuner.length + " kommuner, så träffarna nedan kommer från andra kommuner.</span> <a href=\"/bevakning/?bevaka=" + encodeURIComponent(k[0]) + "#pilot\">Be om " + name + "</a> <a href=\"/kommuner/\">Se vilka som är med</a>";
      note.hidden = false;
    };
    var place = function () { var f = box.querySelector(".pagefind-ui__form"), d = box.querySelector(".pagefind-ui__drawer"); if (f && note.parentNode !== f) f.appendChild(note); if (f && d && note.nextSibling !== d) f.insertBefore(note, d); };
    place();
    // Once the query is gone, the start panel may show again (the head script hid it for an address with a query).
    var unq = function () { document.documentElement.classList.remove("has-q"); };
    box.addEventListener("input", function (e) { if (e.target.matches && e.target.matches(".pagefind-ui__search-input")) { showNote(e.target.value); if (!e.target.value) unq(); } });
    box.addEventListener("click", function (e) { if (e.target.closest && e.target.closest(".pagefind-ui__search-clear")) { showNote(""); unq(); } });
    new MutationObserver(place).observe(box, { childList: true, subtree: true });
    var q = new URLSearchParams(location.search).get("q");
    if (q) { ui.triggerSearch(q); showNote(q); }
  }
})();
