/* ============================================================
   RADAR XLH — Dilemmi illustrati
   2-Step Comic Reveal Engine · Power-Premium Animations · Active Timer
   ============================================================ */
(function () {
  "use strict";

  function encSeg(path) {
    return path.split("/").map(encodeURIComponent).join("/");
  }
  function dataUrl(rel) {
    return "./" + encSeg(rel);
  }

  var LS_PROGRESS = "radarxlh.progress.v1";
  var LS_ATTEMPT = "radarxlh.attempt.v1";
  var DEFAULT_PLATFORM_URL = "https://hassenzio.github.io/radar-xlh-faculty-review/?module=3&unit=03%3A03%3A00#stageViewer";
  var GAUGE_CIRC = 100.53;

  var app = document.getElementById("app");
  var views = {
    loading: document.getElementById("view-loading"),
    home: document.getElementById("view-home"),
    play: document.getElementById("view-play"),
    report: document.getElementById("view-report")
  };

  var state = {
    manche: [],
    livelli: [],
    progress: loadJSON(LS_PROGRESS, {}),
    resume: loadJSON(LS_ATTEMPT, null),
    attempt: null,
    imageCache: {},
    statusTimer: null,
    lastTickAt: null
  };

  /* ---------- Utility ---------- */
  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function fmtTime(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }
  function fmtTimeShort(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m > 0 ? m + "m " : "") + r + "s";
  }
  function showToast(msg) {
    var t = document.getElementById("toast");
    t.textContent = msg;
    t.hidden = false;
    void t.offsetWidth;
    t.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () {
      t.classList.remove("show");
      setTimeout(function () { t.hidden = true; }, 260);
    }, 2200);
  }
  function fatal(msg) {
    var box = document.getElementById("fatal");
    box.innerHTML = "";
    var inner = el("div", "fatal-box");
    inner.appendChild(el("h2", null, "Impossibile caricare i dati"));
    inner.appendChild(el("p", null, msg));
    box.appendChild(inner);
    box.hidden = false;
  }

  function applyPlatformLinks() {
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { return {}; }
    var ret = params.get("return");
    var url = (ret && /^https?:\/\//i.test(ret)) ? ret : DEFAULT_PLATFORM_URL;
    ["btn-platform-home", "btn-platform-play", "btn-platform-report"].forEach(function (id) {
      var a = document.getElementById(id);
      if (a) a.href = url;
    });
    return { manche: params.get("manche") };
  }

  /* ---------- Image Preloading ---------- */
  function preloadImage(src) {
    if (state.imageCache[src]) return Promise.resolve(state.imageCache[src]);
    return new Promise(function (resolve) {
      var img = new Image();
      img.decoding = "async";
      img.onload = function () {
        var finish = function () { state.imageCache[src] = img; resolve(img); };
        if (typeof img.decode === "function") img.decode().then(finish).catch(finish);
        else finish();
      };
      img.onerror = function () { state.imageCache[src] = null; resolve(null); };
      img.src = src;
    });
  }

  function applyImage(imgEl, src) {
    imgEl.decoding = "async";
    imgEl.classList.add("loading");
    imgEl.classList.remove("loaded");
    imgEl.src = src;
    var done = function () { imgEl.classList.remove("loading"); imgEl.classList.add("loaded"); };
    if (typeof imgEl.decode === "function") imgEl.decode().then(done).catch(done);
    else if (imgEl.complete) done();
    else imgEl.onload = done;
  }

  function preloadDilemmaImages(d) {
    if (!d) return Promise.resolve();
    var urls = [d.input.immagine];
    d.output.forEach(function (o) { urls.push(o.immagine); });
    return Promise.all(urls.map(function (u) { return preloadImage(dataUrl(u)); }));
  }

  function preloadMancheImages(manche) {
    if (!manche) return Promise.resolve();
    var urls = [];
    manche.dilemmi.forEach(function (d) {
      urls.push(d.input.immagine);
      d.output.forEach(function (o) { urls.push(o.immagine); });
    });
    return Promise.all(Array.from(new Set(urls)).map(function (u) { return preloadImage(dataUrl(u)); }));
  }

  /* ---------- Boot & Merge ---------- */
  function boot() {
    var bundle = (typeof window !== "undefined" && window.RADAR_DATA) || null;
    if (!bundle || !bundle.dilemmi || !bundle.correzione) {
      fatal("Dati di gioco non caricati. Verifica data.js.");
      return;
    }
    state.livelli = bundle.correzione.livelli || [];
    state.manche = mergeData(bundle.dilemmi, bundle.correzione);

    var urlOpts = applyPlatformLinks();
    if (state.manche[0]) preloadMancheImages(state.manche[0]);

    if (urlOpts.manche && getManche(urlOpts.manche)) {
      var resumable = state.resume && state.resume.mancheId === urlOpts.manche && !state.resume.finished;
      startAttempt(urlOpts.manche, resumable);
      return;
    }

    showView("home");
    renderHome();
  }

  function mergeData(dilemmi, correzione) {
    var corr = {};
    (correzione.manche || []).forEach(function (m) {
      var byD = {};
      (m.dilemmi || []).forEach(function (d) { byD[d.id] = d; });
      corr[m.id] = { manche: m, byDilemma: byD };
    });

    return (dilemmi.manche || []).map(function (m) {
      var c = corr[m.id] || { manche: {}, byDilemma: {} };
      return {
        id: m.id,
        titolo: m.titolo,
        obiettivo: m.obiettivo,
        paziente: m.paziente,
        focus: c.manche.focus_referto || "",
        recupero: c.manche.recupero || "",
        dilemmi: (m.dilemmi || []).map(function (d) {
          var cd = c.byDilemma[d.id] || {};
          return {
            id: d.id,
            titolo: d.titolo,
            domanda: d.domanda,
            input: d.input,
            output: d.output,
            motivazione: d.motivazione,
            dopo_conferma: d.dopo_conferma,
            output_atteso: cd.output_atteso || null,
            ragionamento: cd.ragionamento || "",
            fonti: cd.fonti || [],
            azione_red_flag: cd.azione_red_flag || null
          };
        })
      };
    });
  }

  function showView(name) {
    Object.keys(views).forEach(function (k) { views[k].hidden = k !== name; });
    app.setAttribute("data-view", name);
    document.body.setAttribute("data-view", name);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------- HOME ---------- */
  function renderHome() {
    var grid = document.getElementById("manche-grid");
    grid.innerHTML = "";

    var totalBest = 0;
    var completed = 0;

    state.manche.forEach(function (m) {
      var pr = state.progress[m.id] || { attempts: 0, best: 0, completed: false };
      totalBest += pr.best || 0;
      if (pr.completed) completed++;

      var resumable = state.resume && state.resume.mancheId === m.id && !state.resume.finished;
      var card = el("button", "manche-card");
      card.type = "button";
      card.title = m.obiettivo || m.titolo;

      var cover = el("div", "mc-cover");
      var coverImg = el("img");
      coverImg.alt = m.titolo;
      coverImg.className = "loading";
      var firstImg = m.dilemmi && m.dilemmi[0] && m.dilemmi[0].input && m.dilemmi[0].input.immagine;
      if (firstImg) {
        var cSrc = dataUrl(firstImg);
        preloadImage(cSrc).then(function (cached) {
          if (!cached) { imgFallback.call(coverImg); return; }
          applyImage(coverImg, cSrc);
        });
      }
      cover.appendChild(coverImg);

      var top = el("div", "mc-top");
      top.appendChild(el("span", "mc-id", m.id));
      var statusTxt = resumable ? "In pausa" : (pr.completed ? "Completata" : (pr.attempts > 0 ? "In corso" : "Nuova"));
      var statusCls = "mc-status" + (resumable ? " is-resume" : (pr.completed ? " is-done" : ""));
      top.appendChild(el("span", statusCls, statusTxt));
      cover.appendChild(top);

      var pat = m.paziente || {};
      var patNode = el("div", "mc-patient");
      patNode.appendChild(el("span", "dot"));
      patNode.appendChild(document.createTextNode(
        [pat.nome, pat.eta != null ? pat.eta + " anni" : "", pat.fase || ""].filter(Boolean).join(" · ")
      ));
      cover.appendChild(patNode);
      card.appendChild(cover);

      var body = el("div", "mc-body");
      body.appendChild(el("h2", "mc-title", m.titolo));

      var foot = el("div", "mc-foot");
      var scWrap = el("div", "mc-score-wrap");
      var dots = el("div", "mc-dots");
      for (var i = 0; i < 5; i++) dots.appendChild(el("i", i < (pr.best || 0) ? "on" : ""));
      scWrap.appendChild(dots);
      var best = el("span", "mc-best");
      best.innerHTML = "<b>" + (pr.best || 0) + "</b>/5";
      scWrap.appendChild(best);
      foot.appendChild(scWrap);

      foot.appendChild(el("span", "mc-go", resumable ? "RIPRENDI →" : (pr.completed ? "RIGIOCA →" : "GIOCA →")));
      body.appendChild(foot);
      card.appendChild(body);

      card.addEventListener("click", function () { startAttempt(m.id, resumable); });
      grid.appendChild(card);
    });

    var hp = document.getElementById("home-progress");
    hp.innerHTML = "";
    hp.appendChild(kpiTile(completed + "/" + state.manche.length, "Casi Completati", false));
    hp.appendChild(kpiTile(totalBest + "/" + (state.manche.length * 5), "Punteggio Totale", true));
    hp.appendChild(kpiTile(String(state.manche.length * 5), "Dilemmi Clinici", false));
  }

  function kpiTile(val, lab, accent) {
    var t = el("div", "kpi-tile");
    t.appendChild(el("span", "kpi-val" + (accent ? " accent" : ""), val));
    t.appendChild(el("span", "kpi-lab", lab));
    return t;
  }

  /* ---------- Attempt & Active Timer ---------- */
  function buildOrder(manche) {
    var map = {};
    manche.dilemmi.forEach(function (d) { map[d.id] = d; });
    var order = [];
    var seen = {};
    var cur = manche.dilemmi[0];
    while (cur && !seen[cur.id]) {
      seen[cur.id] = true;
      order.push(cur.id);
      var nx = cur.dopo_conferma && cur.dopo_conferma.id;
      cur = nx ? map[nx] : null;
    }
    manche.dilemmi.forEach(function (d) {
      if (order.indexOf(d.id) === -1) order.push(d.id);
    });
    return order;
  }

  function syncActiveTime() {
    var att = state.attempt;
    if (!att || att.finished || document.hidden || views.play.hidden) return;
    var now = Date.now();
    if (state.lastTickAt) {
      var delta = Math.min(now - state.lastTickAt, 5000);
      att.activeMs = (att.activeMs || 0) + delta;
      if (!att.confirmed) att.dilemmaActiveMs = (att.dilemmaActiveMs || 0) + delta;
    }
    state.lastTickAt = now;
  }

  function startAttempt(mancheId, resume) {
    var manche = getManche(mancheId);
    if (!manche) return;
    preloadMancheImages(manche);

    if (resume && state.resume && state.resume.mancheId === mancheId) {
      state.attempt = state.resume;
      if (typeof state.attempt.activeMs !== "number") state.attempt.activeMs = 0;
      if (typeof state.attempt.dilemmaActiveMs !== "number") state.attempt.dilemmaActiveMs = 0;
    } else {
      var outputOrder = {};
      manche.dilemmi.forEach(function (d) {
        outputOrder[d.id] = shuffle(d.output.map(function (o) { return o.id; }));
      });
      state.attempt = {
        mancheId: mancheId,
        order: buildOrder(manche),
        index: 0,
        score: 0,
        results: [],
        outputOrder: outputOrder,
        activeMs: 0,
        dilemmaActiveMs: 0,
        selected: null,
        confirmed: false,
        finished: false,
        choicesRevealed: false
      };
    }

    state.resume = state.attempt;
    persistAttempt();
    showView("play");
    renderDilemma();
  }

  function getManche(id) {
    for (var i = 0; i < state.manche.length; i++) if (state.manche[i].id === id) return state.manche[i];
    return null;
  }
  function getDilemma(manche, id) {
    for (var i = 0; i < manche.dilemmi.length; i++) if (manche.dilemmi[i].id === id) return manche.dilemmi[i];
    return null;
  }
  function persistAttempt() { saveJSON(LS_ATTEMPT, state.attempt); }

  /* ---------- HUD / Status Bar ---------- */
  function updateStatusBar() {
    syncActiveTime();
    var att = state.attempt;
    if (!att) return;

    var timeEl = document.getElementById("status-time");
    if (timeEl) timeEl.textContent = fmtTime(att.activeMs || 0);

    var scoreEl = document.getElementById("status-score");
    if (scoreEl) {
      scoreEl.innerHTML = "";
      scoreEl.appendChild(document.createTextNode(String(att.score)));
      scoreEl.appendChild(el("span", null, "/" + att.order.length));
    }

    var gaugeFill = document.getElementById("hud-gauge-fill");
    if (gaugeFill) {
      var ratio = att.order.length ? (att.score / att.order.length) : 0;
      gaugeFill.style.strokeDashoffset = String(GAUGE_CIRC * (1 - ratio));
      gaugeFill.style.stroke = ratio >= 0.8 ? "var(--good)" : ratio >= 0.4 ? "var(--blue-radar)" : "var(--orange)";
    }

    var speedEl = document.getElementById("status-speed");
    if (speedEl) {
      if (att.results.length === 0) {
        speedEl.textContent = "—";
        speedEl.className = "hud-stat-val";
      } else {
        var avg = att.results.reduce(function (s, r) { return s + r.timeMs; }, 0) / att.results.length;
        speedEl.textContent = fmtTimeShort(avg);
        speedEl.className = "hud-stat-val " + (avg > 45000 ? "warn" : "good");
      }
    }
  }

  function startStatusTimer() {
    stopStatusTimer();
    state.lastTickAt = Date.now();
    state.statusTimer = setInterval(updateStatusBar, 1000);
    updateStatusBar();
  }
  function stopStatusTimer() {
    syncActiveTime();
    state.lastTickAt = null;
    if (state.statusTimer) { clearInterval(state.statusTimer); state.statusTimer = null; }
  }

  /* ---------- PLAY: 2-Step Comic Flow ---------- */
  function renderDilemma() {
    var att = state.attempt;
    var manche = getManche(att.mancheId);
    var d = getDilemma(manche, att.order[att.index]);

    att.selected = null;
    att.confirmed = false;
    att.choicesRevealed = false;
    att.dilemmaActiveMs = 0;

    if (att.index + 1 < att.order.length) {
      preloadDilemmaImages(getDilemma(manche, att.order[att.index + 1]));
    }

    document.getElementById("play-kicker").textContent = "Manche " + manche.id;
    document.getElementById("play-title").textContent = manche.titolo;
    document.getElementById("dilemma-step-badge").textContent = "Dilemma " + (att.index + 1) + " di " + att.order.length;
    document.getElementById("dilemma-heading").textContent = d.titolo || "";

    var pat = manche.paziente || {};
    document.getElementById("patient-chip").textContent =
      [pat.nome, pat.eta != null ? pat.eta + " anni" : "", pat.fase || ""].filter(Boolean).join(" · ");

    renderStepper();
    renderInputScene(d);
    showStep("input");

    document.getElementById("motivazione").hidden = true;
    document.getElementById("motiv-text").value = "";
    document.getElementById("motiv-count").textContent = "0 / 300";
    document.getElementById("btn-confirm").disabled = true;
    document.getElementById("confirm-bar").hidden = false;

    startStatusTimer();
  }

  function showStep(name) {
    var sIn = document.getElementById("step-input");
    var sOut = document.getElementById("step-output");
    if (name === "output") {
      sIn.hidden = true;
      sOut.hidden = false;
    } else {
      sIn.hidden = false;
      sOut.hidden = true;
    }
  }

  function renderStepper() {
    var st = document.getElementById("stepper");
    st.innerHTML = "";
    var att = state.attempt;
    for (var i = 0; i < att.order.length; i++) {
      var step = el("div", "step", String(i + 1));
      if (i < att.results.length) step.classList.add(att.results[i].correct ? "done" : "missed");
      else if (i === att.index) step.classList.add("active");
      st.appendChild(step);
    }
  }

  /* STEP 1: Illustrazione INPUT + fumetto su richiesta */
  function renderInputScene(d) {
    var imgIn = document.getElementById("img-input");
    imgIn.className = "loading";
    imgIn.alt = d.input.descrizione || "Scenario " + d.id;

    var src = dataUrl(d.input.immagine);
    preloadImage(src).then(function (cached) {
      if (!cached) { imgFallback.call(imgIn); return; }
      applyImage(imgIn, src);
    });

    document.getElementById("input-text").textContent = d.input.testo;
    document.getElementById("input-bubble").hidden = true;
    document.getElementById("btn-leggi").querySelector("span").textContent = "Svela dialogo";
    document.getElementById("btn-reveal").disabled = true;

    var dati = document.getElementById("input-dati");
    dati.innerHTML = "";
    if (d.input.dati && d.input.dati.length) {
      dati.hidden = false;
      d.input.dati.forEach(function (x) {
        var label = typeof x === "string" ? x : (x && x.etichetta ? x.etichetta + ": " + x.valore : JSON.stringify(x));
        dati.appendChild(el("span", "data-chip", label));
      });
    } else {
      dati.hidden = true;
    }
  }

  function toggleInputBubble() {
    var bubble = document.getElementById("input-bubble");
    var btnLeggi = document.getElementById("btn-leggi");
    var btnReveal = document.getElementById("btn-reveal");
    bubble.hidden = !bubble.hidden;
    btnLeggi.querySelector("span").textContent = bubble.hidden ? "Svela dialogo" : "Nascondi dialogo";
    if (!bubble.hidden) btnReveal.disabled = false;
  }

  /* STEP 2: Illustrazioni OUTPUT + fumetti su richiesta */
  function enterOutputStep() {
    var att = state.attempt;
    if (!att || att.confirmed) return;
    var manche = getManche(att.mancheId);
    var d = getDilemma(manche, att.order[att.index]);
    showStep("output");
    buildChoices(d, att.outputOrder[d.id]);
    att.choicesRevealed = true;
    document.getElementById("decision-hint").textContent = "Clicca su un'illustrazione per svelarne il fumetto, poi scegli";
    persistAttempt();
  }

  function buildChoices(d, orderIds) {
    document.getElementById("choices-kicker").textContent = "Dilemma · " + (d.titolo || "");
    document.getElementById("choices-domanda").textContent = d.domanda || "Quale condotta scegli?";

    var wrap = document.getElementById("choices");
    wrap.innerHTML = "";
    var byId = {};
    d.output.forEach(function (o) { byId[o.id] = o; });

    orderIds.forEach(function (oid, idx) {
      var o = byId[oid];
      if (!o) return;

      var card = el("div", "choice-card");
      card.setAttribute("data-id", oid);
      card.style.setProperty("--i", String(idx));

      var scene = el("div", "choice-scene");
      scene.setAttribute("role", "button");
      scene.setAttribute("tabindex", "0");
      scene.setAttribute("aria-label", "Opzione " + (idx + 1) + ": clicca per svelare il fumetto");

      var im = el("img");
      im.alt = o.descrizione || o.testo;
      im.className = "loading";
      im.decoding = "async";
      var src = dataUrl(o.immagine);
      preloadImage(src).then(function (cached) {
        if (!cached) { imgFallback.call(im); return; }
        applyImage(im, src);
      });
      scene.appendChild(im);
      scene.appendChild(el("span", "choice-key", String(idx + 1)));
      scene.appendChild(el("span", "choice-tap-hint", "Clicca per il fumetto"));

      var chk = el("span", "choice-check");
      chk.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      scene.appendChild(chk);

      var bubble = el("div", "comic-bubble comic-bubble--choice");
      bubble.hidden = true;
      bubble.appendChild(el("p", "comic-text", o.testo));
      scene.appendChild(bubble);

      card.appendChild(scene);

      var chooseBtn = el("button", "choice-choose", "Scegli opzione " + (idx + 1));
      chooseBtn.type = "button";
      card.appendChild(chooseBtn);

      function toggleChoiceBubble() {
        if (state.attempt.confirmed) return;
        bubble.hidden = !bubble.hidden;
        card.classList.toggle("bubble-open", !bubble.hidden);
      }

      scene.addEventListener("click", toggleChoiceBubble);
      scene.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleChoiceBubble();
        }
      });

      chooseBtn.addEventListener("click", function () {
        if (state.attempt.confirmed) return;
        if (bubble.hidden) {
          bubble.hidden = false;
          card.classList.add("bubble-open");
        }
        selectOutput(oid, idx + 1);
      });

      wrap.appendChild(card);
    });
  }

  function selectOutput(id, num) {
    var att = state.attempt;
    if (att.confirmed || !att.choicesRevealed) return;
    att.selected = id;
    document.querySelectorAll("#choices .choice-card").forEach(function (c) {
      var on = c.getAttribute("data-id") === id;
      c.classList.toggle("selected", on);
    });
    document.getElementById("decision-hint").textContent = "Opzione " + num + " selezionata — pronta per la conferma";
    document.getElementById("btn-confirm").disabled = false;
  }

  /* ---------- Conferma + Debrief ---------- */
  function confirmChoice() {
    syncActiveTime();
    var att = state.attempt;
    if (att.confirmed || !att.selected) return;
    var manche = getManche(att.mancheId);
    var d = getDilemma(manche, att.order[att.index]);

    att.confirmed = true;
    var correct = att.selected === d.output_atteso;
    if (correct) {
      att.score += 1;
      var gauge = document.querySelector(".hud-gauge");
      if (gauge) {
        gauge.classList.remove("is-pop");
        void gauge.offsetWidth;
        gauge.classList.add("is-pop");
        setTimeout(function () { gauge.classList.remove("is-pop"); }, 320);
      }
    }

    att.results.push({
      id: d.id,
      titolo: d.titolo,
      expected: d.output_atteso,
      chosen: att.selected,
      correct: correct,
      timeMs: att.dilemmaActiveMs || 1000,
      hadMotivazione: !!(d.motivazione && d.motivazione.facoltativa !== false),
      motivazione: ""
    });

    document.querySelectorAll("#choices .choice-card").forEach(function (c) {
      c.classList.add("locked");
      var cid = c.getAttribute("data-id");
      if (cid === d.output_atteso) {
        c.classList.add("correct");
        c.querySelector(".choice-scene").appendChild(el("span", "choice-badge ok", "Attesa"));
      } else if (cid === att.selected) {
        c.classList.add("wrong");
        c.querySelector(".choice-scene").appendChild(el("span", "choice-badge no", "Scelta"));
      } else {
        c.classList.add("disabled");
      }
    });

    renderStepper();
    document.getElementById("confirm-bar").hidden = true;

    var debrief = document.getElementById("motivazione");
    debrief.hidden = false;

    var fBadge = document.getElementById("feedback-badge");
    fBadge.className = "feedback-badge " + (correct ? "ok" : "no");
    fBadge.textContent = correct ? "✓ Condotta appropriata" : "✕ Scelta da rivedere";
    document.getElementById("feedback-title").textContent = d.titolo || "";

    document.getElementById("feedback-ragionamento").textContent = d.ragionamento || "";
    var fontiWrap = document.getElementById("feedback-fonti");
    fontiWrap.innerHTML = "";
    (d.fonti || []).forEach(function (f) { fontiWrap.appendChild(el("span", "source-tag", f)); });
    fontiWrap.hidden = !(d.fonti && d.fonti.length);

    var hasMotiv = d.motivazione && d.motivazione.facoltativa !== false;
    var motivBlock = document.getElementById("motiv-block");
    var ta = document.getElementById("motiv-text");
    if (hasMotiv) {
      motivBlock.hidden = false;
      ta.maxLength = d.motivazione.limite_caratteri || 300;
      document.getElementById("motiv-count").textContent = "0 / " + ta.maxLength;
      document.getElementById("motiv-domanda").textContent = d.motivazione.domanda || "Motiva la tua scelta";
    } else {
      motivBlock.hidden = true;
    }

    var btnNext = document.getElementById("btn-next");
    btnNext.textContent = att.index >= att.order.length - 1 ? "Vedi il referto →" : "Prossimo dilemma →";

    persistAttempt();
    updateStatusBar();
  }

  function nextDilemma() {
    var att = state.attempt;
    if (!att || !att.confirmed) return;

    var last = att.results[att.results.length - 1];
    if (last) {
      var motivBlock = document.getElementById("motiv-block");
      var ta = document.getElementById("motiv-text");
      last.motivazione = (motivBlock && !motivBlock.hidden && ta) ? ta.value.trim() : "";
    }

    att.index += 1;
    if (att.index >= att.order.length) {
      stopStatusTimer();
      finishAttempt();
      return;
    }
    persistAttempt();
    renderDilemma();
  }

  /* ---------- Report ---------- */
  function finishAttempt() {
    var att = state.attempt;
    att.finished = true;
    var manche = getManche(att.mancheId);

    var pr = state.progress[manche.id] || { attempts: 0, best: 0, completed: false };
    pr.attempts = (pr.attempts || 0) + 1;
    pr.best = Math.max(pr.best || 0, att.score);
    pr.completed = true;
    pr.lastScore = att.score;
    state.progress[manche.id] = pr;
    saveJSON(LS_PROGRESS, state.progress);

    state.resume = null;
    try { localStorage.removeItem(LS_ATTEMPT); } catch (e) {}

    renderReport(manche, att.activeMs || 0);
    showView("report");
  }

  function renderReport(manche, totalMs) {
    var att = state.attempt;
    var score = att.score;
    var n = att.order.length;

    var lvl = null;
    for (var i = 0; i < state.livelli.length; i++) {
      if (state.livelli[i].punteggio === score) { lvl = state.livelli[i]; break; }
    }
    document.getElementById("report-manche-kicker").textContent = "Referto · Manche " + manche.id + " (" + manche.titolo + ")";
    document.getElementById("report-level").textContent = lvl ? lvl.titolo : "Referto";
    document.getElementById("report-level-text").textContent = lvl ? lvl.testo : "";

    var sc = document.getElementById("report-score");
    sc.innerHTML = "";
    sc.appendChild(document.createTextNode(String(score)));
    sc.appendChild(el("small", null, "/ " + n));

    document.getElementById("report-focus").textContent = manche.focus || "—";
    document.getElementById("report-recupero").textContent = manche.recupero || "—";

    var acc = n ? score / n : 0;
    var motivTotal = att.results.filter(function (r) { return r.hadMotivazione; }).length;
    var motivDone = att.results.filter(function (r) { return r.motivazione && r.motivazione.length > 0; }).length;
    var motivCov = motivTotal ? motivDone / motivTotal : 1;
    var quality = Math.round((acc * 0.7 + motivCov * 0.3) * 100);
    var qLabel = quality >= 85 ? "Ottima" : quality >= 70 ? "Buona" : quality >= 50 ? "Discreta" : "Da rivedere";

    var metrics = document.getElementById("report-metrics");
    metrics.innerHTML = "";
    metrics.appendChild(metricCard(Math.round(acc * 100) + "%", "Accuratezza", acc >= 0.8 ? "good" : acc >= 0.5 ? "warn" : "bad"));
    metrics.appendChild(metricCard(quality + "%", "Qualità · " + qLabel, quality >= 70 ? "good" : quality >= 50 ? "warn" : "bad"));
    metrics.appendChild(metricCard(fmtTime(totalMs), "Tempo attivo", ""));
    metrics.appendChild(metricCard(fmtTime(n ? totalMs / n : 0), "Media / dilemma", ""));

    var flags = document.getElementById("report-flags");
    flags.innerHTML = "";
    var missed = att.results.filter(function (r) { return !r.correct; });
    var flagItems = missed.filter(function (r) { var d = getDilemma(manche, r.id); return d && d.azione_red_flag; });
    if (flagItems.length === 0) {
      flags.appendChild(el("li", "empty", missed.length === 0 ? "Nessuna red flag mancata." : "Nessuna red flag specifica associata agli errori."));
    } else {
      flagItems.forEach(function (r) {
        var d = getDilemma(manche, r.id);
        var li = el("li");
        li.appendChild(el("b", null, d.titolo + ": "));
        li.appendChild(document.createTextNode(d.azione_red_flag));
        flags.appendChild(li);
      });
    }

    var motiv = document.getElementById("report-motiv");
    motiv.innerHTML = "";
    var motivated = att.results.filter(function (r) { return r.motivazione && r.motivazione.length > 0; });
    if (motivated.length === 0) {
      motiv.appendChild(el("li", "empty", motivTotal > 0 ? "Nessuna motivazione inserita." : "Questa manche non richiedeva motivazioni."));
    } else {
      motivated.forEach(function (r) {
        var li = el("li");
        li.appendChild(el("b", null, r.titolo + ": "));
        li.appendChild(document.createTextNode("“" + r.motivazione + "”"));
        motiv.appendChild(li);
      });
    }

    var review = document.getElementById("report-review");
    review.innerHTML = "";
    att.results.forEach(function (r, idx) {
      var d = getDilemma(manche, r.id);
      var row = el("div", "review-row");
      row.appendChild(el("div", "review-idx " + (r.correct ? "ok" : "no"), r.correct ? "✓" : "✕"));

      var main = el("div", "review-main");
      main.appendChild(el("div", "rv-title", (idx + 1) + ". " + r.titolo));
      var chosenTxt = d ? outputText(d, r.chosen) : r.chosen;
      var expTxt = d ? outputText(d, r.expected) : r.expected;
      main.appendChild(el("div", "rv-sub", "Scelta: " + chosenTxt + (r.correct ? "" : " · Attesa: " + expTxt)));
      if (d && d.ragionamento) main.appendChild(el("div", "rv-rationale", d.ragionamento));
      row.appendChild(main);

      row.appendChild(el("div", "review-time", fmtTime(r.timeMs)));
      if (r.motivazione) row.appendChild(el("div", "review-motiv", "Motivazione: “" + r.motivazione + "”"));
      review.appendChild(row);
    });
  }

  function outputText(d, outId) {
    for (var i = 0; i < d.output.length; i++) if (d.output[i].id === outId) return d.output[i].testo;
    return outId;
  }
  function metricCard(val, lab, kind) {
    var m = el("div", "metric");
    m.appendChild(el("div", "m-val " + (kind || ""), val));
    m.appendChild(el("div", "m-lab", lab));
    return m;
  }

  function imgFallback() {
    var svg = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="100%" height="100%" fill="#0B1E33"/><text x="50%" y="50%" fill="#94A3B8" font-family="sans-serif" font-size="22" text-anchor="middle" dominant-baseline="middle">Immagine non disponibile</text></svg>'
    );
    this.onerror = null;
    this.src = svg;
    this.classList.remove("loading");
    this.classList.add("loaded");
  }

  /* ---------- Events & Shortcuts ---------- */
  function wire() {
    document.getElementById("btn-confirm").addEventListener("click", confirmChoice);
    document.getElementById("btn-next").addEventListener("click", nextDilemma);
    document.getElementById("btn-leggi").addEventListener("click", toggleInputBubble);
    document.getElementById("btn-reveal").addEventListener("click", enterOutputStep);

    var inputScene = document.getElementById("input-scene");
    inputScene.addEventListener("click", toggleInputBubble);
    inputScene.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleInputBubble();
      }
    });

    document.getElementById("btn-back-input").addEventListener("click", function () {
      if (state.attempt && state.attempt.confirmed) return;
      showStep("input");
    });

    var ta = document.getElementById("motiv-text");
    ta.addEventListener("input", function () {
      document.getElementById("motiv-count").textContent = ta.value.length + " / " + (ta.maxLength || 300);
    });

    document.getElementById("btn-exit").addEventListener("click", function () {
      stopStatusTimer();
      persistAttempt();
      state.resume = state.attempt;
      showToast("Progressi salvati. Puoi riprendere la manche.");
      showView("home");
      renderHome();
    });

    document.getElementById("btn-retry").addEventListener("click", function () {
      startAttempt(state.attempt.mancheId, false);
    });
    document.getElementById("btn-home").addEventListener("click", function () {
      stopStatusTimer();
      state.attempt = null;
      showView("home");
      renderHome();
    });

    document.getElementById("btn-reset").addEventListener("click", function () {
      if (!window.confirm("Azzerare tutti i progressi salvati su questo dispositivo?")) return;
      state.progress = {};
      state.resume = null;
      state.attempt = null;
      try { localStorage.removeItem(LS_PROGRESS); localStorage.removeItem(LS_ATTEMPT); } catch (e) {}
      renderHome();
      showToast("Progressi azzerati.");
    });

    document.addEventListener("visibilitychange", function () {
      if (views.play.hidden || !state.attempt) return;
      if (document.hidden) { syncActiveTime(); state.lastTickAt = null; persistAttempt(); }
      else { state.lastTickAt = Date.now(); }
    });

    document.addEventListener("keydown", function (e) {
      if (views.play.hidden || !state.attempt) return;
      if (document.activeElement && document.activeElement.tagName === "TEXTAREA") {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && state.attempt.confirmed) { e.preventDefault(); nextDilemma(); }
        return;
      }

      var sIn = document.getElementById("step-input");
      var sOut = document.getElementById("step-output");

      if (sIn && !sIn.hidden) {
        if (e.key === " ") {
          e.preventDefault();
          toggleInputBubble();
        } else if (e.key === "Enter" && !document.getElementById("btn-reveal").disabled) {
          e.preventDefault();
          enterOutputStep();
        }
        return;
      }

      if (sOut && !sOut.hidden) {
        if (!state.attempt.confirmed && (e.key === "1" || e.key === "2")) {
          var idx = Number(e.key) - 1;
          var cards = document.querySelectorAll("#choices .choice-card");
          if (cards[idx]) {
            var oid = cards[idx].getAttribute("data-id");
            var bub = cards[idx].querySelector(".comic-bubble--choice");
            if (bub && bub.hidden) {
              bub.hidden = false;
              cards[idx].classList.add("bubble-open");
            }
            selectOutput(oid, idx + 1);
          }
        } else if (e.key === "Enter") {
          if (!state.attempt.confirmed && state.attempt.selected) { e.preventDefault(); confirmChoice(); }
          else if (state.attempt.confirmed) { e.preventDefault(); nextDilemma(); }
        }
      }
    });
  }

  wire();
  boot();
})();
