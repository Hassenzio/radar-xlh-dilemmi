/* ============================================================
   RADAR XLH — Dilemmi illustrati
   Logica di gioco, scoring, metriche e persistenza.
   ============================================================ */
(function () {
  "use strict";

  /* ---------- Percorsi immagini (relativi alla cartella output) ---------- */
  function encSeg(path) {
    return path.split("/").map(encodeURIComponent).join("/");
  }
  function dataUrl(rel) {
    return "./" + encSeg(rel);
  }

  /* ---------- Chiavi localStorage ---------- */
  var LS_PROGRESS = "radarxlh.progress.v1";
  var LS_ATTEMPT = "radarxlh.attempt.v1";

  /* ---------- Riferimenti DOM ---------- */
  var app = document.getElementById("app");
  var views = {
    loading: document.getElementById("view-loading"),
    home: document.getElementById("view-home"),
    play: document.getElementById("view-play"),
    report: document.getElementById("view-report")
  };

  /* ---------- Stato ---------- */
  var state = {
    manche: [],
    livelli: [],
    progress: loadJSON(LS_PROGRESS, {}),
    resume: loadJSON(LS_ATTEMPT, null),
    attempt: null,
    imageCache: {},
    preloadPromises: []
  };

  /* ============================================================
     Utility
     ============================================================ */
  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { /* quota / modalità privata: ignora */ }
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
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }
  function fmtTime(ms) {
    var s = Math.round(ms / 1000);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }
  function fmtTimeShort(ms) {
    var s = Math.round(ms / 1000);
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
      setTimeout(function () { t.hidden = true; }, 400);
    }, 2200);
  }
  function fatal(msg) {
    var box = document.getElementById("fatal");
    box.innerHTML = "";
    var inner = el("div", "fatal-box");
    inner.appendChild(el("h2", null, "Impossibile caricare i dati"));
    var p = el("p", null, msg);
    inner.appendChild(p);
    box.appendChild(inner);
    box.hidden = false;
  }

  /* ============================================================
     Image Preloading
     ============================================================ */
  function preloadImage(src) {
    if (state.imageCache[src]) return Promise.resolve(state.imageCache[src]);
    return new Promise(function (resolve) {
      var img = new Image();
      img.decoding = "async";
      img.onload = function () {
        // Decodifica fuori dal thread di paint: il bitmap è pronto
        // prima che l'elemento a schermo venga rivelato (niente jank).
        var finish = function () {
          state.imageCache[src] = img;
          resolve(img);
        };
        if (typeof img.decode === "function") {
          img.decode().then(finish).catch(finish);
        } else {
          finish();
        }
      };
      img.onerror = function () {
        // Don't reject, just resolve with null (fallback will handle)
        state.imageCache[src] = null;
        resolve(null);
      };
      img.src = src;
    });
  }

  /* Applica l'immagine all'elemento solo dopo che il bitmap è decodificato,
     così la transizione di fade parte senza scatti. */
  function applyImage(imgEl, src) {
    imgEl.decoding = "async";
    imgEl.classList.add("loading");
    imgEl.classList.remove("loaded");
    imgEl.src = src;
    var done = function () {
      imgEl.classList.remove("loading");
      imgEl.classList.add("loaded");
    };
    if (typeof imgEl.decode === "function") {
      imgEl.decode().then(done).catch(done);
    } else if (imgEl.complete) {
      done();
    } else {
      imgEl.onload = done;
    }
  }

  function preloadDilemmaImages(d) {
    var urls = [d.input.immagine];
    d.output.forEach(function (o) { urls.push(o.immagine); });
    return Promise.all(urls.map(function (u) { return preloadImage(dataUrl(u)); }));
  }

  function preloadMancheImages(manche) {
    var allUrls = [];
    manche.dilemmi.forEach(function (d) {
      allUrls.push(d.input.immagine);
      d.output.forEach(function (o) { allUrls.push(o.immagine); });
    });
    // Deduplicate
    var unique = Array.from(new Set(allUrls));
    state.preloadPromises = unique.map(function (u) { return preloadImage(dataUrl(u)); });
    return Promise.all(state.preloadPromises);
  }

  /* ============================================================
     Caricamento + merge dati
     ============================================================ */
  function boot() {
    var bundle = (typeof window !== "undefined" && window.RADAR_DATA) || null;
    if (!bundle || !bundle.dilemmi || !bundle.correzione) {
      fatal("Dati di gioco non caricati. Verifica data.js.");
      return;
    }
    var dilemmi = bundle.dilemmi;
    var correzione = bundle.correzione;
    state.livelli = correzione.livelli || [];
    state.manche = mergeData(dilemmi, correzione);

    // Preload all images for the first manche (or all)
    preloadMancheImages(state.manche[0]).then(function () {
    });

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
            azione_red_flag: cd.azione_red_flag || null,
            elementi_motivazione: cd.elementi_motivazione || []
          };
        })
      };
    });
  }

  /* ============================================================
     Navigazione viste
     ============================================================ */
  function showView(name) {
    Object.keys(views).forEach(function (k) {
      views[k].hidden = k !== name;
    });
    app.setAttribute("data-view", name);
    document.body.setAttribute("data-view", name);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ============================================================
     HOME — selezione manche
     ============================================================ */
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
      card.setAttribute("aria-label", "Apri manche " + m.id + ": " + m.titolo);

      card.addEventListener("pointermove", function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty("--mx", (e.clientX - r.left) + "px");
        card.style.setProperty("--my", (e.clientY - r.top) + "px");
      });

      var top = el("div", "mc-top");
      top.appendChild(el("span", "mc-id", "Manche " + m.id));
      var statusTxt = resumable ? "Riprendi" : (pr.completed ? "Completata" : (pr.attempts > 0 ? "In corso" : "Nuova"));
      var status = el("span", "mc-status" + (pr.completed && !resumable ? " is-done" : ""), statusTxt);
      top.appendChild(status);
      card.appendChild(top);

      card.appendChild(el("h2", "mc-title", m.titolo));

      var pat = m.paziente || {};
      var patNode = el("div", "mc-patient");
      patNode.appendChild(el("span", "dot"));
      patNode.appendChild(document.createTextNode(
        [pat.nome, pat.eta != null ? pat.eta + " anni" : "", pat.fase || ""].filter(Boolean).join(" · ")
      ));
      card.appendChild(patNode);

      card.appendChild(el("p", "mc-obj", m.obiettivo || ""));

      var foot = el("div", "mc-foot");
      var best = el("span", "mc-best");
      best.innerHTML = "Record <b>" + (pr.best || 0) + "/5</b>";
      foot.appendChild(best);

      var right = el("div");
      right.style.display = "flex";
      right.style.alignItems = "center";
      right.style.gap = "12px";
      var dots = el("div", "mc-dots");
      for (var i = 0; i < 5; i++) {
        var dot = el("i", i < (pr.best || 0) ? "on" : "");
        dots.appendChild(dot);
      }
      right.appendChild(dots);
      right.appendChild(el("span", "mc-go", resumable ? "Riprendi →" : "Gioca →"));
      foot.appendChild(right);

      card.appendChild(foot);

      card.addEventListener("click", function () { startAttempt(m.id, resumable); });

      grid.appendChild(card);
    });

    var hp = document.getElementById("home-progress");
    hp.innerHTML = "";
    hp.appendChild(el("span", "hp-chip", "Casi completati <b>" + completed + "/" + state.manche.length + "</b>"));
    hp.appendChild(el("span", "hp-chip", "Punteggio totale <b>" + totalBest + "/" + (state.manche.length * 5) + "</b>"));
  }

  /* ============================================================
     Tentativo
     ============================================================ */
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

  function startAttempt(mancheId, resume) {
    var manche = getManche(mancheId);
    if (!manche) return;

    // Preload images for this manche
    preloadMancheImages(manche);

    if (resume && state.resume && state.resume.mancheId === mancheId) {
      state.attempt = state.resume;
      if (state.attempt.results.length < state.attempt.order.length) {
        state.attempt.dilemmaStartedAt = Date.now();
      }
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
        startedAt: Date.now(),
        dilemmaStartedAt: Date.now(),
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
    for (var i = 0; i < state.manche.length; i++) {
      if (state.manche[i].id === id) return state.manche[i];
    }
    return null;
  }
  function getDilemma(manche, id) {
    for (var i = 0; i < manche.dilemmi.length; i++) {
      if (manche.dilemmi[i].id === id) return manche.dilemmi[i];
    }
    return null;
  }

  function persistAttempt() {
    saveJSON(LS_ATTEMPT, state.attempt);
  }

  /* ============================================================
     Status Bar Updates
     ============================================================ */
  function updateStatusBar() {
    var att = state.attempt;
    if (!att) return;

    var manche = getManche(att.mancheId);
    var elapsed = Date.now() - att.startedAt;
    var avgTime = att.results.length > 0
      ? att.results.reduce(function (sum, r) { return sum + r.timeMs; }, 0) / att.results.length
      : 0;

    // Time
    var timeEl = document.getElementById("status-time");
    if (timeEl) timeEl.textContent = fmtTimeShort(elapsed);

    // Score
    var scoreEl = document.getElementById("status-score");
    if (scoreEl) {
      scoreEl.innerHTML = "";
      scoreEl.appendChild(document.createTextNode(String(att.score)));
      scoreEl.appendChild(el("span", null, "/" + att.order.length));
    }

    // Speed (avg response time)
    var speedEl = document.getElementById("status-speed");
    if (speedEl) {
      speedEl.textContent = fmtTimeShort(avgTime);
      speedEl.className = "play-status-value " + (avgTime > 45000 ? "warn" : avgTime > 30000 ? "" : "good");
    }

    // Progress
    var progEl = document.getElementById("status-progress");
    if (progEl) {
      progEl.textContent = (att.index + 1) + " / " + att.order.length;
    }
  }

  function startStatusTimer() {
    if (state.statusTimer) clearInterval(state.statusTimer);
    state.statusTimer = setInterval(updateStatusBar, 1000);
    updateStatusBar(); // immediate
  }

  function stopStatusTimer() {
    if (state.statusTimer) {
      clearInterval(state.statusTimer);
      state.statusTimer = null;
    }
  }

  /* ============================================================
     PLAY — render dilemma
     ============================================================ */
  function renderDilemma() {
    var att = state.attempt;
    var manche = getManche(att.mancheId);
    var dId = att.order[att.index];
    var d = getDilemma(manche, dId);

    att.selected = null;
    att.confirmed = false;
    att.choicesRevealed = false;
    att.dilemmaStartedAt = Date.now();

    // top
    document.getElementById("play-kicker").textContent = "Manche " + manche.id + " · Dilemma " + (att.index + 1) + " di " + att.order.length;
    document.getElementById("play-title").textContent = manche.titolo;
    var sc = document.getElementById("play-score");
    sc.innerHTML = "";
    sc.appendChild(document.createTextNode(String(att.score)));
    sc.appendChild(el("span", null, "/" + att.order.length));

    // stepper
    renderStepper(manche);

    // patient chip
    var pat = manche.paziente || {};
    var chip = document.getElementById("patient-chip");
    chip.innerHTML = "";
    chip.appendChild(el("span", "dot", ""));
    var patTxt = el("span");
    patTxt.innerHTML = "<b>" + (pat.nome || "") + "</b>" +
      (pat.eta != null ? " · " + pat.eta + " anni" : "") +
      (pat.sesso ? " · " + pat.sesso : "") +
      (pat.fase ? " · " + pat.fase : "");
    chip.appendChild(patTxt);

    // STEP 1 · input
    renderInputScene(d);
    showStep("input");

    // reset pannello motivazione (overlay)
    var motiv = document.getElementById("motivazione");
    motiv.hidden = true;
    motiv.classList.remove("no-motiv");
    document.getElementById("motiv-text").value = "";
    document.getElementById("motiv-count").textContent = "0 / 300";

    var btnConfirm = document.getElementById("btn-confirm");
    btnConfirm.disabled = true;
    btnConfirm.textContent = "Conferma scelta";
    var confirmBar = document.querySelector(".confirm-bar");
    if (confirmBar) confirmBar.hidden = false;

    // start status timer
    startStatusTimer();

    // animazione view
    views.play.style.animation = "none";
    void views.play.offsetWidth;
    views.play.style.animation = "";
  }

  /* ---------- Mostra lo step attivo (nessuno scroll) ---------- */
  function showStep(name) {
    var sIn = document.getElementById("step-input");
    var sOut = document.getElementById("step-output");
    if (!sIn || !sOut) return;
    if (name === "output") {
      sIn.hidden = true;
      sOut.hidden = false;
    } else {
      sIn.hidden = false;
      sOut.hidden = true;
    }
  }

  /* ---------- STEP 1 · Input ---------- */
  function renderInputScene(d) {
    var imgIn = document.getElementById("img-input");
    var text = document.getElementById("input-text");
    var bubble = document.getElementById("input-bubble");
    var dati = document.getElementById("input-dati");
    var btnLeggi = document.getElementById("btn-leggi");
    var btnReveal = document.getElementById("btn-reveal");

    text.textContent = d.input.testo;
    bubble.hidden = true;
    btnLeggi.textContent = "Leggi";
    btnLeggi.disabled = false;
    btnReveal.disabled = true;

    // Show skeleton while loading
    imgIn.className = "loading";
    imgIn.alt = d.input.descrizione || "Scenario " + d.id;

    // Preload (con decode async) poi swap senza scatti
    var src = dataUrl(d.input.immagine);
    preloadImage(src).then(function (cachedImg) {
      if (!cachedImg) {
        imgFallback.call(imgIn);
        return;
      }
      applyImage(imgIn, src);
    });

    // dati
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

  /* ---------- Toggle fumetto ---------- */
  function toggleBubble(choice, bubble) {
    var willShow = bubble.hidden;
    var all = document.querySelectorAll("#choices .choice");
    all.forEach(function (c) { c.classList.remove("front"); });
    bubble.hidden = !willShow;
    choice.classList.toggle("bubble-open", willShow);
    if (willShow) choice.classList.add("front");
  }

  /* ---------- STEP 2 · Output (card sovrapposte, flip/fade) ---------- */
  function buildChoices(d, orderIds) {
    var wrap = document.getElementById("choices");
    wrap.innerHTML = "";
    var byId = {};
    d.output.forEach(function (o) { byId[o.id] = o; });

    orderIds.forEach(function (oid, idx) {
      var o = byId[oid];
      if (!o) return;

      var choice = el("div", "choice");
      choice.setAttribute("data-id", oid);
      choice.setAttribute("role", "button");
      choice.setAttribute("tabindex", "0");
      choice.setAttribute("aria-pressed", "false");
      choice.style.setProperty("--i", String(idx));

      // scena + immagine
      var scene = el("div", "choice-scene");
      var im = el("img");
      im.alt = o.descrizione || o.testo;
      im.className = "loading";
      im.decoding = "async";
      var src = dataUrl(o.immagine);
      preloadImage(src).then(function (cachedImg) {
        if (!cachedImg) { imgFallback.call(im); return; }
        applyImage(im, src);
      });
      scene.appendChild(im);

      var check = el("div", "choice-check");
      check.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      scene.appendChild(check);
      choice.appendChild(scene);

      // fumetto con il testo (nascosto finché non si clicca la card)
      var bubble = el("div", "comic-bubble comic-bubble--choice");
      bubble.hidden = true;
      bubble.appendChild(el("p", "comic-text", o.testo));
      choice.appendChild(bubble);

      // bottone di scelta
      var choose = el("button", "choice-choose", "Scegli");
      choose.type = "button";
      choice.appendChild(choose);

      // click sulla card = toggle fumetto (porta in primo piano)
      choice.addEventListener("click", function (e) {
        if (state.attempt.confirmed) return;
        if (e.target.closest(".choice-choose")) return;
        toggleBubble(choice, bubble);
      });
      choice.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (state.attempt.confirmed) return;
          toggleBubble(choice, bubble);
        }
      });

      // click su "Scegli" = seleziona
      choose.addEventListener("click", function (e) {
        e.stopPropagation();
        if (state.attempt.confirmed) return;
        selectOutput(oid);
      });

      wrap.appendChild(choice);
    });
  }

  function enterOutputStep() {
    var att = state.attempt;
    if (!att || att.confirmed) return;
    var manche = getManche(att.mancheId);
    var d = getDilemma(manche, att.order[att.index]);
    showStep("output");
    buildChoices(d, att.outputOrder[d.id]);
    att.choicesRevealed = true;
    persistAttempt();
  }

  function renderStepper(manche) {
    var st = document.getElementById("stepper");
    st.innerHTML = "";
    var att = state.attempt;
    for (var i = 0; i < att.order.length; i++) {
      var step = el("div", "step");
      if (i < att.results.length) {
        step.classList.add(att.results[i].correct ? "done" : "missed");
      } else if (i === att.index) {
        step.classList.add("active");
      }
      st.appendChild(step);
    }
  }

  function selectOutput(id) {
    var att = state.attempt;
    if (att.confirmed || !att.choicesRevealed) return;
    att.selected = id;
    var choices = document.querySelectorAll("#choices .choice");
    choices.forEach(function (c) {
      var on = c.getAttribute("data-id") === id;
      c.classList.toggle("selected", on);
      c.setAttribute("aria-pressed", on ? "true" : "false");
    });
    document.getElementById("btn-confirm").disabled = false;
  }

  /* ============================================================
     Conferma + esito + motivazione
     ============================================================ */
  function confirmChoice() {
    var att = state.attempt;
    if (att.confirmed || !att.selected) return;
    var manche = getManche(att.mancheId);
    var d = getDilemma(manche, att.order[att.index]);

    att.confirmed = true;
    var correct = att.selected === d.output_atteso;
    if (correct) att.score += 1;

    var timeMs = Date.now() - att.dilemmaStartedAt;

    att.results.push({
      id: d.id,
      titolo: d.titolo,
      expected: d.output_atteso,
      chosen: att.selected,
      correct: correct,
      timeMs: timeMs,
      hadMotivazione: !!(d.motivazione && d.motivazione.facoltativa !== false),
      motivazione: ""
    });

    // blocca choices e mostra esito
    var choices = document.querySelectorAll("#choices .choice");
    choices.forEach(function (c) {
      c.classList.add("locked");
      var cid = c.getAttribute("data-id");
      if (cid === d.output_atteso) {
        c.classList.add("correct");
        c.appendChild(badge("ok", "Attesa"));
      } else if (cid === att.selected) {
        c.classList.add("wrong");
        c.appendChild(badge("no", "Scelta"));
      }
      // Disable non-selected
      if (cid !== att.selected && cid !== d.output_atteso) {
        c.classList.add("disabled");
      }
    });

    // aggiorna punteggio + stepper
    var sc = document.getElementById("play-score");
    sc.innerHTML = "";
    sc.appendChild(document.createTextNode(String(att.score)));
    sc.appendChild(el("span", null, "/" + att.order.length));
    renderStepper(manche);

    // nascondi conferma
    document.querySelector(".confirm-bar").hidden = true;

    // pannello avanti / motivazione
    var motiv = document.getElementById("motivazione");
    motiv.hidden = false;
    var hasMotiv = d.motivazione && d.motivazione.facoltativa !== false;
    var head = motiv.querySelector(".motiv-head");
    var ta = document.getElementById("motiv-text");
    var count = document.getElementById("motiv-count");
    var btnNext = document.getElementById("btn-next");

    if (hasMotiv) {
      motiv.classList.remove("no-motiv");
      head.style.display = "";
      ta.style.display = "";
      count.style.display = "";
      ta.maxLength = (d.motivazione.limite_caratteri || 300);
      count.textContent = "0 / " + ta.maxLength;
      document.getElementById("motiv-domanda").textContent = d.motivazione.domanda || "Motiva la tua scelta (facoltativa)";
      btnNext.textContent = att.index >= att.order.length - 1 ? "Vedi il referto →" : "Avanti →";
    } else {
      motiv.classList.add("no-motiv");
      head.style.display = "none";
      ta.style.display = "none";
      count.style.display = "none";
      btnNext.textContent = att.index >= att.order.length - 1 ? "Vedi il referto →" : "Avanti →";
    }

    persistAttempt();
    updateStatusBar(); // immediate update

    // porta il focus sul pannello senza scrollare la pagina
    try {
      var focusTarget = hasMotiv ? document.getElementById("motiv-text") : document.getElementById("btn-next");
      if (focusTarget) focusTarget.focus({ preventScroll: true });
    } catch (e) { /* focus non critico */ }
  }

  function badge(kind, txt) {
    return el("span", "choice-badge " + kind, txt);
  }

  function nextDilemma() {
    var att = state.attempt;
    if (!att.confirmed) return;

    var last = att.results[att.results.length - 1];
    if (last) {
      var ta = document.getElementById("motiv-text");
      last.motivazione = (ta && ta.style.display !== "none") ? ta.value.trim() : "";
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

  /* ============================================================
     Report finale
     ============================================================ */
  function finishAttempt() {
    var att = state.attempt;
    att.finished = true;
    var manche = getManche(att.mancheId);

    var totalMs = Date.now() - att.startedAt;
    var score = att.score;
    var n = att.order.length;

    var pr = state.progress[manche.id] || { attempts: 0, best: 0, completed: false };
    pr.attempts = (pr.attempts || 0) + 1;
    pr.best = Math.max(pr.best || 0, score);
    pr.completed = true;
    pr.lastScore = score;
    state.progress[manche.id] = pr;
    saveJSON(LS_PROGRESS, state.progress);

    state.resume = null;
    try { localStorage.removeItem(LS_ATTEMPT); } catch (e) {}

    renderReport(manche, totalMs);
    showView("report");
  }

  function renderReport(manche, totalMs) {
    var att = state.attempt;
    var score = att.score;
    var n = att.order.length;

    var lvl = null;
    for (var i = 0; i < state.livelli.length; i++) {
      if (state.livelli[i].punteggio === score) {
        lvl = state.livelli[i];
        break;
      }
    }
    document.getElementById("report-level").textContent = lvl ? lvl.titolo : "Referto";
    var sc = document.getElementById("report-score");
    sc.innerHTML = "";
    sc.appendChild(document.createTextNode(String(score)));
    sc.appendChild(el("small", null, "/ " + n));
    document.getElementById("report-level-text").textContent = lvl ? lvl.testo : "";

    document.getElementById("report-focus").textContent = manche.focus || "—";
    document.getElementById("report-recupero").textContent = manche.recupero || "—";

    var acc = n ? score / n : 0;
    var motivTotal = att.results.filter(function (r) { return r.hadMotivazione; }).length;
    var motivDone = att.results.filter(function (r) { return r.motivazione && r.motivazione.length > 0; }).length;
    var motivCov = motivTotal ? motivDone / motivTotal : 1;
    var quality = Math.round((acc * 0.7 + motivCov * 0.3) * 100);
    var qLabel = quality >= 85 ? "Ottima" : quality >= 70 ? "Buona" : quality >= 50 ? "Discreta" : "Da rivedere";
    var avgMs = n ? totalMs / n : 0;

    var metrics = document.getElementById("report-metrics");
    metrics.innerHTML = "";
    metrics.appendChild(metricCard(accPct(acc), "Accuratezza", acc >= 0.8 ? "good" : acc >= 0.5 ? "warn" : "bad"));
    metrics.appendChild(metricCard(quality + "%", "Qualità · " + qLabel, quality >= 70 ? "good" : quality >= 50 ? "warn" : "bad"));
    metrics.appendChild(metricCard(fmtTime(totalMs), "Tempo totale", ""));
    metrics.appendChild(metricCard(fmtTime(avgMs), "Tempo medio / dilemma", ""));

    var flags = document.getElementById("report-flags");
    flags.innerHTML = "";
    var missed = att.results.filter(function (r) { return !r.correct; });
    var flagItems = missed.filter(function (r) {
      var d = getDilemma(manche, r.id);
      return d && d.azione_red_flag;
    });
    if (flagItems.length === 0) {
      var li0 = el("li", "empty", missed.length === 0 ? "Nessuna red flag mancata. Tutte le scelte corrette." : "Nessuna red flag specifica associata agli errori di questa manche.");
      flags.appendChild(li0);
    } else {
      flagItems.forEach(function (r) {
        var d = getDilemma(manche, r.id);
        var li = el("li");
        var b = el("b", null, d.titolo + ": ");
        li.appendChild(b);
        li.appendChild(document.createTextNode(d.azione_red_flag));
        flags.appendChild(li);
      });
    }

    var motiv = document.getElementById("report-motiv");
    motiv.innerHTML = "";
    var motivated = att.results.filter(function (r) { return r.motivazione && r.motivazione.length > 0; });
    if (motivated.length === 0) {
      motiv.appendChild(el("li", "empty", motivTotal > 0 ? "Nessuna motivazione inserita nei dilemmi che la prevedevano." : "Questa manche non richiedeva motivazioni."));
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
      row.appendChild(main);

      row.appendChild(el("div", "review-time", fmtTime(r.timeMs)));

      if (r.motivazione) {
        row.appendChild(el("div", "review-motiv", "Motivazione: “" + r.motivazione + "”"));
      }
      review.appendChild(row);
    });
  }

  function outputText(d, outId) {
    for (var i = 0; i < d.output.length; i++) {
      if (d.output[i].id === outId) return d.output[i].testo;
    }
    return outId;
  }
  function accPct(acc) { return Math.round(acc * 100) + "%"; }
  function metricCard(val, lab, kind) {
    var m = el("div", "metric");
    m.appendChild(el("div", "m-val " + (kind || ""), val));
    m.appendChild(el("div", "m-lab", lab));
    return m;
  }

  /* ============================================================
     Fallback immagini
     ============================================================ */
  function imgFallback() {
    var svg = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="100%" height="100%" fill="#1B1F23"/><text x="50%" y="50%" fill="#6e7792" font-family="sans-serif" font-size="22" text-anchor="middle" dominant-baseline="middle">Immagine non disponibile</text></svg>'
    );
    this.onerror = null;
    this.src = svg;
    this.classList.remove("loading");
    this.classList.add("loaded");
  }

  /* ============================================================
     Eventi globali
     ============================================================ */
  function wire() {
    document.getElementById("btn-confirm").addEventListener("click", confirmChoice);
    document.getElementById("btn-next").addEventListener("click", nextDilemma);

    // STEP 1 → 2
    var btnLeggi = document.getElementById("btn-leggi");
    var btnReveal = document.getElementById("btn-reveal");
    var inputBubble = document.getElementById("input-bubble");
    if (btnLeggi) {
      btnLeggi.addEventListener("click", function () {
        inputBubble.hidden = !inputBubble.hidden;
        btnLeggi.textContent = inputBubble.hidden ? "Leggi" : "Nascondi";
        if (!inputBubble.hidden) btnReveal.disabled = false;
      });
    }
    if (btnReveal) {
      btnReveal.addEventListener("click", enterOutputStep);
    }
    var btnBack = document.getElementById("btn-back-input");
    if (btnBack) {
      btnBack.addEventListener("click", function () {
        if (state.attempt && state.attempt.confirmed) return;
        showStep("input");
      });
    }

    var ta = document.getElementById("motiv-text");
    ta.addEventListener("input", function () {
      var max = ta.maxLength || 300;
      document.getElementById("motiv-count").textContent = ta.value.length + " / " + max;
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
      var id = state.attempt.mancheId;
      startAttempt(id, false);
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
      try {
        localStorage.removeItem(LS_PROGRESS);
        localStorage.removeItem(LS_ATTEMPT);
      } catch (e) {}
      renderHome();
      showToast("Progressi azzerati.");
    });
  }

  /* ---------- Avvio ---------- */
  wire();
  boot();
})();