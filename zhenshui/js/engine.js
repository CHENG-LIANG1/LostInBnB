/* ============================================================
 * 《枕水人家》引擎 engine.js
 * 纯前端、localStorage 驱动。除机制文案(搜索失败分档文案、
 * 站点反应文案、界面提示)外,不硬编码任何剧情文本;
 * 全部页面内容来自 js/content.js 的 window.GAME_CONTENT。
 * ============================================================ */
(function () {
  "use strict";

  /* ---------------- 纯函数工具(可被 node 单独加载自测) ---------------- */
  var Util = {
    /* 取输入中最长的连续汉字串;无汉字返回 null */
    extractHan: function (input) {
      if (!input) return null;
      var runs = String(input).match(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+/g);
      if (!runs || !runs.length) return null;
      var best = runs[0];
      for (var i = 1; i < runs.length; i++) {
        if (runs[i].length > best.length) best = runs[i];
      }
      return best;
    },
    /* 由 GAME_CONTENT 构建 关键词→页码 索引(精确匹配,后出现的页不覆盖先出现的) */
    buildKwIndex: function (content) {
      var idx = {};
      if (!content || !content.pages) return idx;
      content.pages.forEach(function (p) {
        (p.kw || []).forEach(function (k) {
          if (k && !(k in idx)) idx[k] = p.num;
        });
      });
      return idx;
    },
    /* 关键词匹配:返回页码或 null */
    matchKeyword: function (content, input) {
      var han = Util.extractHan(input);
      if (!han) return { han: null, num: null };
      var idx = Util.buildKwIndex(content);
      var num = han in idx ? idx[han] : null;
      return { han: han, num: num };
    }
  };
  window.ZSUtil = Util;

  /* node 自测环境:无 DOM 时仅导出工具,不初始化 */
  if (typeof document === "undefined") return;

  /* ---------------- 机制文案(来自 page_graph.md / site_spec.md 的机制规格) ---------------- */
  var STR = {
    fail: {
      d12: "没有找到与『{q}』相关的内容。",
      d3: "没有找到与『{q}』相关的内容。要不再换个词试试?",
      d4: [
        "没有找到『{q}』。但是它找到你了。",
        "水太深了,什么都搜不到。",
        "别搜了。回头看看吧。"
      ]
    },
    noHan: "只支持汉字关键词。",
    placeholderDefault: "请输入关键字",
    placeholderHaunted: "它在等你输入",
    logoNormal: "枕水人家",
    logoDead: "枕水人冢",
    titleHaunt: "别回头",
    announceHome: "欢迎回家。",
    announceWait: "不必整修。我们等你很久了。"
  };

  /* ---------------- 存档 ---------------- */
  var LS_KEY = "zhenshui_save_v3";
  var C = window.GAME_CONTENT || { total: 30, pages: [] };
  var TOTAL = C.total || 30;
  var pagesByNum = {};
  (C.pages || []).forEach(function (p) { pagesByNum[p.num] = p; });

  function defaultState() {
    return { found: {}, current: 1, trueEnd: false };
  }
  function loadState() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return defaultState();
      var s = JSON.parse(raw);
      if (!s || typeof s !== "object") return defaultState();
      s.found = s.found || {};
      s.current = s.current || 1;
      s.trueEnd = !!s.trueEnd;
      return s;
    } catch (e) {
      return defaultState();
    }
  }
  function saveState() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  }
  var state = loadState();

  function foundNums() {
    return Object.keys(state.found).map(Number).sort(function (a, b) { return a - b; });
  }
  function isFound(num) { return !!state.found[num]; }
  function maxDepth() {
    var d = 1;
    foundNums().forEach(function (n) {
      var p = pagesByNum[n];
      if (p && p.depth > d) d = p.depth;
    });
    return d;
  }
  function unlock(num, via) {
    if (!pagesByNum[num]) return;
    if (!state.found[num]) {
      state.found[num] = { via: via || "—", ts: Date.now() };
      saveState();
      applyReactions();
    }
  }

  /* ---------------- DOM 引用 ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  var elBody = document.body;
  var elPageBody, elFooter, elAnnounce, elNotice, elSearchInput, elSearchForm,
      elNav, elLogo, elRipple, elCrumb, elStatus, elWaterLevel,
      elVisitCounter, elOnlineCount;

  /* ---------------- 深度侵蚀 ---------------- */
  function applyDepth() {
    var d = maxDepth();
    for (var i = 1; i <= 4; i++) elBody.classList.remove("depth-" + i);
    elBody.classList.add("depth-" + d);
    if (d >= 4) startRipple(); else stopRipple();
    if (d >= 3) { startTitleHaunt(); startLineDrift(); }
    else { stopTitleHaunt(); stopLineDrift(); }
  }

  /* ---------------- 渲染 ---------------- */
  function pageTitle(num) {
    var p = pagesByNum[num];
    return p ? p.title : "";
  }
  function setDocTitle(num) {
    var t = pageTitle(num);
    document.title = t ? (STR.logoNormal + " | " + t) : STR.logoNormal;
  }

  function render(num) {
    var p = pagesByNum[num];
    if (!p) return;
    state.current = num;
    unlock(num, state.found[num] ? state.found[num].via : (num === 1 ? "起点" : "导航"));
    /* 真结局(最后一页,kind=结局)通关:此后 LOGO 永久为「枕水人冢」 */
    if (p.kind === "结局" && p.num === TOTAL && !state.trueEnd) {
      state.trueEnd = true;
      saveState();
      applyLogo();
    }
    saveState();

    elPageBody.innerHTML = p.body;
    elPageBody.className = "page-body kind-" + (p.kind || "官网");
    if (elCrumb) elCrumb.textContent = p.title;
    enhancePhotos(elPageBody);

    /* 首页:追加 P7 最新公告区块 + 站点反应公告栏 */
    if (num === 1) {
      renderHomeExtras();
    } else {
      elAnnounce.hidden = true;
    }

    /* 旧站不显示调查进度，只保留互相矛盾的维护日期。 */
    var dates = ["2005-08-17", "2006-04-09", "2014-08-23", "2025-03-12"];
    elFooter.textContent = "本页最后更新：" + dates[Math.min(maxDepth() - 1, dates.length - 1)] +
      "　　责任编辑：沈青";

    /* 导航高亮 */
    if (elNav) {
      var links = elNav.querySelectorAll("a[data-num]");
      for (var i = 0; i < links.length; i++) {
        links[i].classList.toggle("active", Number(links[i].getAttribute("data-num")) === num);
      }
    }

    setDocTitle(num);
    applyDepth();
    updateLegacyChrome();
    window.scrollTo(0, 0);
  }

  function renderHomeExtras() {
    /* P7 最新公告渲染在首页正文之后 */
    var p7 = pagesByNum[7];
    var old = elPageBody.querySelector(".home-extra");
    if (old) old.parentNode.removeChild(old);
    if (p7) {
      var sec = document.createElement("section");
      sec.className = "home-extra";
      sec.innerHTML =
        '<div class="divider divider-lattice" aria-hidden="true"></div>' +
        '<h2 class="home-extra-title">' + escapeHtml(p7.title) + "</h2>" + p7.body;
      elPageBody.appendChild(sec);
      enhancePhotos(sec);
      unlock(7, "首页公告");
    }
    /* 站点反应公告栏 */
    if (isFound(25)) {
      elAnnounce.textContent = STR.announceWait;
      elAnnounce.className = "announce-bar announce-wait";
      elAnnounce.hidden = false;
      var closers = elPageBody.querySelectorAll(".closure-notice");
      for (var i = 0; i < closers.length; i++) closers[i].style.display = "none";
    } else if (isFound(17)) {
      elAnnounce.textContent = STR.announceHome;
      elAnnounce.className = "announce-bar announce-ghost";
      elAnnounce.hidden = false;
    } else {
      elAnnounce.hidden = true;
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* 图片位:有图显示图,无图降级为暗色噪点纹理框 + 图注 */
  function enhancePhotos(root) {
    var nodes = root.querySelectorAll(".photo");
    for (var i = 0; i < nodes.length; i++) {
      (function (node) {
        if (node.getAttribute("data-enhanced")) return;
        node.setAttribute("data-enhanced", "1");
        var src = node.getAttribute("data-img");
        var cap = node.getAttribute("data-cap") || "";
        node.classList.add("photo-loading");
        var caption = document.createElement("div");
        caption.className = "photo-cap";
        caption.textContent = cap;
        if (src) {
          var img = new Image();
          img.onload = function () {
            node.classList.remove("photo-loading", "photo-missing");
            node.classList.add("photo-ok");
            node.style.backgroundImage = "url('" + src.replace(/'/g, "\\'") + "')";
          };
          img.onerror = function () {
            node.classList.remove("photo-loading");
            node.classList.add("photo-missing");
          };
          img.src = src;
        } else {
          node.classList.remove("photo-loading");
          node.classList.add("photo-missing");
        }
        node.appendChild(caption);
      })(nodes[i]);
    }
  }

  /* ---------------- 搜索 ---------------- */
  function failCopy(q) {
    var d = maxDepth();
    if (d >= 4) {
      var arr = STR.fail.d4;
      return arr[Math.floor(Math.random() * arr.length)].replace("{q}", q);
    }
    if (d === 3) return STR.fail.d3.replace("{q}", q);
    return STR.fail.d12.replace("{q}", q);
  }

  var noticeTimer = null;
  function showNotice(text, isHit) {
    elNotice.textContent = text;
    elNotice.className = "search-notice" + (isHit ? " notice-hit" : " notice-miss");
    elNotice.hidden = false;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () { elNotice.hidden = true; }, isHit ? 2600 : 6000);
  }

  function doSearch(raw) {
    var han = Util.extractHan(raw);
    if (!han) {
      showNotice(STR.noHan, false);
      return;
    }
    var idx = Util.buildKwIndex(C);
    if (han in idx) {
      var num = idx[han];
      unlock(num, han);
      showNotice("找到了。", true);
      render(num);
    } else {
      showNotice(failCopy(han), false);
    }
  }

  /* ---------------- 站点反应 ---------------- */
  var logoFlickerTimer = null;
  function applyReactions() {
    applyLogo();
    applyPlaceholder();
    applyDepth();
    if (state.current === 1) renderHomeExtras();
    updateLegacyChrome();
  }

  function applyLogo() {
    var normal = elLogo.querySelector(".logo-normal");
    var alt = elLogo.querySelector(".logo-alt");
    if (state.trueEnd) {
      /* 真结局后，站名不再纪念客栈，只提醒来访者记住名字。 */
      alt.textContent = "请记住他们";
      elBody.classList.add("logo-dead");
      if (logoFlickerTimer) { clearInterval(logoFlickerTimer); logoFlickerTimer = null; }
      return;
    }
    elBody.classList.remove("logo-dead");
    alt.textContent = STR.logoDead;
    if (isFound(25)) {
      /* 解锁 P25:LOGO 间歇闪烁为「枕水人冢」 */
      if (!logoFlickerTimer) {
        logoFlickerTimer = setInterval(function () {
          if (state.trueEnd) return;
          elBody.classList.add("logo-flip");
          setTimeout(function () { elBody.classList.remove("logo-flip"); }, 420);
        }, 7000);
      }
    } else if (logoFlickerTimer) {
      clearInterval(logoFlickerTimer);
      logoFlickerTimer = null;
      elBody.classList.remove("logo-flip");
    }
    void normal; void alt;
  }

  function applyPlaceholder() {
    if (!elSearchInput) return;
    elSearchInput.setAttribute(
      "placeholder",
      isFound(21) ? STR.placeholderHaunted : STR.placeholderDefault
    );
  }

  /* 标签页标题:depth≥3 时偶尔变「别回头」,数秒后恢复 */
  var titleHauntTimer = null, titleRestoreTimer = null;
  function startTitleHaunt() {
    if (titleHauntTimer) return;
    titleHauntTimer = setInterval(function () {
      if (maxDepth() < 3) return;
      if (Math.random() > 0.35) return;
      var keep = document.title;
      document.title = STR.titleHaunt;
      if (titleRestoreTimer) clearTimeout(titleRestoreTimer);
      titleRestoreTimer = setTimeout(function () {
        if (document.title === STR.titleHaunt) document.title = keep;
      }, 3200);
    }, 14000);
  }
  function stopTitleHaunt() {
    if (titleHauntTimer) { clearInterval(titleHauntTimer); titleHauntTimer = null; }
    if (titleRestoreTimer) { clearTimeout(titleRestoreTimer); titleRestoreTimer = null; }
    if (document.title === STR.titleHaunt) setDocTitle(state.current);
  }

  /* depth3:正文偶发行错位(随机挑一行短暂漂移) */
  var lineDriftTimer = null;
  function startLineDrift() {
    if (lineDriftTimer) return;
    lineDriftTimer = setInterval(function () {
      if (maxDepth() < 3) return;
      var rows = elPageBody.querySelectorAll("p, li, h2, h3");
      if (!rows.length) return;
      var row = rows[Math.floor(Math.random() * rows.length)];
      row.classList.add("drift-once");
      setTimeout(function () { row.classList.remove("drift-once"); }, 2600);
    }, 6500);
  }
  function stopLineDrift() {
    if (lineDriftTimer) { clearInterval(lineDriftTimer); lineDriftTimer = null; }
  }

  /* ---------------- depth4 鼠标涟漪(移动端降级为水渍呼吸,由 CSS 完成) ---------------- */
  var rippleCtx = null, ripples = [], rippleRAF = null, rippleActive = false;
  var isMobileRipple = (function () {
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    var narrow = window.innerWidth < 768;
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return coarse || narrow || reduced;
  })();

  function startRipple() {
    if (isMobileRipple || !elRipple) { stopRipple(); return; }
    if (rippleActive) return;
    rippleActive = true;
    sizeRipple();
    rippleCtx = elRipple.getContext("2d");
    window.addEventListener("resize", sizeRipple);
    window.addEventListener("pointermove", onRippleMove, { passive: true });
    rippleRAF = requestAnimationFrame(drawRipples);
  }
  function stopRipple() {
    if (!rippleActive) return;
    rippleActive = false;
    window.removeEventListener("resize", sizeRipple);
    window.removeEventListener("pointermove", onRippleMove);
    if (rippleRAF) cancelAnimationFrame(rippleRAF);
    rippleRAF = null;
    ripples = [];
    if (rippleCtx && elRipple) rippleCtx.clearRect(0, 0, elRipple.width, elRipple.height);
  }
  function sizeRipple() {
    if (!elRipple) return;
    elRipple.width = window.innerWidth;
    elRipple.height = window.innerHeight;
  }
  var lastRippleAt = 0;
  function onRippleMove(e) {
    var now = Date.now();
    if (now - lastRippleAt < 90) return;
    lastRippleAt = now;
    ripples.push({ x: e.clientX, y: e.clientY, r: 2, a: 0.32 });
    if (ripples.length > 40) ripples.shift();
  }
  function drawRipples() {
    if (!rippleActive || !rippleCtx) return;
    rippleCtx.clearRect(0, 0, elRipple.width, elRipple.height);
    for (var i = ripples.length - 1; i >= 0; i--) {
      var rp = ripples[i];
      rp.r += 1.4;
      rp.a *= 0.955;
      if (rp.a < 0.01) { ripples.splice(i, 1); continue; }
      rippleCtx.beginPath();
      rippleCtx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      rippleCtx.strokeStyle = "rgba(158,196,186," + rp.a.toFixed(3) + ")";
      rippleCtx.lineWidth = 1.1;
      rippleCtx.stroke();
    }
    rippleRAF = requestAnimationFrame(drawRipples);
  }

  /* ---------------- 旧站外壳与彩蛋 ---------------- */
  var counterClicks = 0;
  var logoClicks = 0;

  function updateLegacyChrome() {
    var count = 4683 + foundNums().length * 7;
    if (elVisitCounter) elVisitCounter.textContent = ("000000" + count).slice(-6);
    if (elOnlineCount) elOnlineCount.textContent = maxDepth() >= 3 ? "2" : "1";
    if (elWaterLevel) {
      elWaterLevel.textContent = maxDepth() >= 4 ? "超过警戒线" : (maxDepth() >= 3 ? "上涨" : "正常");
      elWaterLevel.className = maxDepth() >= 3 ? "water-warn" : "";
    }
  }

  function oldAlert(type) {
    var copy = {
      home: "您的浏览器不支持自动设为首页，请手动设置。",
      favorite: "收藏失败：找不到指定的网页。",
      booking: "在线订房系统正在维护，请拨打本店座机。",
      album: "相册目录损坏：少了一张照片。",
      map: "地图插件加载失败。水神桥以后的路，请问本地人。",
      town: "无法显示该网页。",
      culture: "文化馆网站已迁移，旧资料暂不提供在线查阅。",
      ferry: "今日渡口因雾停航。",
      dead: "HTTP 410：这里原来有一座庙。",
      mail: "邮件发送失败：收件人地址不存在。",
      admin: "请输入管理员姓名。提示：她不叫沈青。"
    };
    window.alert(copy[type] || "网页暂时无法访问。");
  }

  function bindLegacyEasterEggs() {
    var oldActions = document.querySelectorAll("[data-old-action], [data-old-link]");
    for (var i = 0; i < oldActions.length; i++) {
      oldActions[i].addEventListener("click", function (e) {
        e.preventDefault();
        var type = this.getAttribute("data-old-action") || this.getAttribute("data-old-link");
        if (type === "guestbook") {
          $("guestbookWindow").hidden = false;
          return;
        }
        oldAlert(type);
      });
    }

    if ($("guestbookClose")) $("guestbookClose").addEventListener("click", function () {
      $("guestbookWindow").hidden = true;
    });
    if ($("restorePost")) $("restorePost").addEventListener("click", function (e) {
      e.preventDefault();
      $("restoredPost").hidden = false;
      this.textContent = "已恢复";
      this.removeAttribute("href");
    });

    if (elVisitCounter) elVisitCounter.addEventListener("click", function () {
      counterClicks += 1;
      if (counterClicks === 1) {
        elStatus.textContent = "统计服务最后同步于 1979 年。";
      } else if (counterClicks === 2) {
        elVisitCounter.textContent = "000046";
        elStatus.textContent = "有一位访客已经停留了 46 年。";
      } else {
        elVisitCounter.textContent = "000001";
        elStatus.textContent = "当前在线的，只有你。";
      }
    });

    if (elLogo) elLogo.addEventListener("click", function () {
      logoClicks += 1;
      var pieces = ["别", "回", "头"];
      elStatus.textContent = pieces[(logoClicks - 1) % pieces.length];
      if (logoClicks % 3 === 0) {
        elBody.classList.add("logo-flip");
        setTimeout(function () { if (!state.trueEnd) elBody.classList.remove("logo-flip"); }, 700);
      }
    });
  }

  /* ---------------- 导航(由 content.js 的 P1-P6 标题生成) ---------------- */
  function buildNav() {
    if (!elNav) return;
    elNav.innerHTML = "";
    for (var n = 1; n <= 6; n++) {
      var p = pagesByNum[n];
      if (!p) continue;
      var a = document.createElement("a");
      a.href = "#";
      a.setAttribute("data-num", n);
      a.textContent = p.title;
      (function (num) {
        a.addEventListener("click", function (e) {
          e.preventDefault();
          unlock(num, "导航");
          render(num);
        });
      })(n);
      elNav.appendChild(a);
    }
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    elPageBody = $("pageBody");
    elFooter = $("pageFooter");
    elAnnounce = $("announceBar");
    elNotice = $("searchNotice");
    elSearchInput = $("searchInput");
    elSearchForm = $("searchForm");
    elNav = $("mainNav");
    elLogo = $("logo");
    elRipple = $("rippleCanvas");
    elCrumb = $("crumbText");
    elStatus = $("legacyStatus");
    elWaterLevel = $("waterLevel");
    elVisitCounter = $("visitCounter");
    elOnlineCount = $("onlineCount");

    buildNav();
    bindLegacyEasterEggs();

    if (elSearchForm) {
      elSearchForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = elSearchInput.value;
        elSearchInput.value = "";
        elSearchInput.blur();
        doSearch(v);
      });
    }
    if (elNotice) {
      elNotice.addEventListener("click", function () { elNotice.hidden = true; });
    }
    /* 首次访问:从首页开始;老玩家:回到离开时的页 */
    var start = (state.current && pagesByNum[state.current]) ? state.current : 1;
    unlock(start, start === 1 ? "起点" : "导航");
    saveState();
    applyReactions();
    render(start);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
