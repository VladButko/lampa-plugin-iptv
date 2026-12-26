(function () {
  'use strict';
  if (window.m3u8_iptv_ready) return;
  window.m3u8_iptv_ready = true;

  var CDN = 'https://cdn.jsdelivr.net/npm/';
  var COLS = 7, ROWS = 3;
  var track, size = {}, nodes = {}, busy = {}, side = null, sidePos = 0;
  var S = function (k, d) { return Lampa.Storage.get('m3u8_' + k, d); };
  var W = function (k, v) { Lampa.Storage.set('m3u8_' + k, v); };

  var lists = [], active = 0, all = [], groups = [], group = 0, shown = [];
  var zone = 'grid', pos = 0, topPos = 0, firstRow = 0, opened = false;
  var epg = {}, epgNote = 'Нет программы', status = {}, queue = [], running = 0, checks = [];
  var root, head, grid, player, video, panel, panelTimer, ticker, hls, playing = -1, playList = [], returnTo = 'content', loadId = 0;

  function noty(t) { Lampa.Noty.show(t); }
  function el(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function script(src, done) {
    var s = el('script', '', document.head);
    s.onload = s.onerror = done;
    s.src = src;
  }

  var CSS = '.fb{position:fixed;left:0;top:0;width:100%;height:100%;z-index:40;background:#1d1f20;color:#fff;overflow:hidden;font-size:1.15vw}' +
    '.fb-head{display:flex;align-items:flex-start;flex-wrap:nowrap;overflow:hidden;padding:1.5vw 2vw;height:6vw;box-sizing:border-box}' +
    '.fb-tab svg{display:block;flex-shrink:0;width:1em;height:1em;margin-right:.5em}' +
    '.fb-tab{display:flex;align-items:center;flex-shrink:0;padding:.6em 1.2em;margin-right:.5em;border-radius:2em;background:rgba(255,255,255,.08);white-space:nowrap}' +
    '.fb-tab.on{background:rgba(255,255,255,.28)}.fb-tab.focus{background:#fff;color:#000}' +
    '.fb-view{position:absolute;left:0;width:100%;overflow:hidden}' +
    '.fb-track{position:absolute;left:0;top:0;width:100%;transition:transform .18s ease-out}' +
    '.fb-tile{position:absolute}' +
    '.fb-logo{box-sizing:border-box;border:.3vw solid #3a3d3f;border-radius:1vw;background:#2b2e30;display:flex;align-items:center;justify-content:center;font-size:2.5vw;overflow:hidden}' +
    '.fb-logo img{max-width:80%;max-height:80%}' +
    '.fb-logo.ok{border-color:#2ecc57}.fb-logo.off{border-color:#888}' +
    '.fb-tile.focus .fb-logo{box-shadow:0 0 0 .25vw #fff;transform:scale(1.03)}' +
    '.fb-name,.fb-now{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.25;margin-top:.15em}.fb-now{opacity:.6;font-size:.9em}' +
    '.fb-bar{height:.25vw;background:rgba(255,255,255,.15);margin-top:.35em}.fb-bar i{display:block;height:100%;background:#fff}' +
    '.fb-player{position:fixed;left:0;top:0;width:100%;height:100%;z-index:41;background:#000}.fb-player video{width:100%;height:100%}' +
    '.fb-panel{position:absolute;left:3vw;right:3vw;bottom:2vw;padding:1.5vw 2vw;border-radius:1vw;background:rgba(20,20,20,.85);font-size:1.4vw;line-height:1.6}' +
    '.fb-side{position:absolute;right:0;top:0;bottom:0;width:30vw;box-sizing:border-box;padding:1vh 1vw;background:rgba(25,27,28,.93);font-size:1.15vw}' +
    '.fb-item{display:flex;align-items:center;height:12vh;padding:0 .6vw;border-radius:.6vw}.fb-item.focus{background:rgba(255,255,255,.18)}' +
    '.fb-item .fb-logo{width:9vh;height:9vh;flex-shrink:0;margin-right:1vw;font-size:1.4vw}' +
    '.fb-text{flex:1;min-width:0;overflow:hidden}.fb-run{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.6;margin-top:.3em}' +
    '.fb-now span.go,.fb-run span.go{display:inline-block;white-space:pre;animation:fbrun linear infinite}' +
    '@keyframes fbrun{from{transform:translateX(0)}to{transform:translateX(-50%)}}';

  // ---------- Загрузка ----------

  function fetch(url, type, ok, fail) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.timeout = 60000;
    if (type) x.responseType = type;
    x.onload = function () {
      if (x.status === 200 || x.status === 0) ok(type ? x.response : x.responseText);
      else fail(x.status);
    };
    x.onerror = x.ontimeout = function () { fail(x.status); };
    x.send();
  }

  function fetchText(url, ok, fail) {
    function lampa(method, next) {
      var net = new Lampa.Reguest();
      net.timeout(20000);
      net[method](url, function (t) { ok(String(t)); }, function (x) { next((x && x.status) || 0); }, false, { dataType: 'text' });
    }
    fetch(url, '', ok, function () {
      lampa('silent', function () { lampa('native', fail); });
    });
  }

  function absolute(link, base) {
    try { return new URL(link, base).href; } catch (e) { return link; }
  }

  function parse(text, base) {
    var head = (text.match(/#EXTM3U[^\n]*/) || [''])[0];
    var guide = head.match(/(?:url-tvg|x-tvg-url)="([^",]+)/);
    var out = [], item = null;
    if (/#EXT-X-(STREAM-INF|TARGETDURATION)/.test(text)) return { channels: [{ name: 'Поток', group: '', url: base }] };
    function attr(line, name) {
      var m = line.match(new RegExp(name + '="([^"]*)"'));
      return m ? m[1] : '';
    }
    text.split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (line.indexOf('#EXTINF') === 0) {
        var clean = line.replace(/"[^"]*"/g, '""');
        item = {
          name: clean.slice(clean.indexOf(',') + 1).trim() || 'Канал',
          group: attr(line, 'group-title'),
          logo: attr(line, 'tvg-logo'),
          id: attr(line, 'tvg-id')
        };
      } else if (line.indexOf('#EXTGRP:') === 0) {
        if (item) item.group = line.slice(8).trim();
      } else if (line && line.charAt(0) !== '#') {
        var c = item || { name: 'Канал ' + (out.length + 1), group: '' };
        c.url = absolute(line.split('|')[0], base);
        if (c.logo) c.logo = absolute(c.logo, base);
        out.push(c);
        item = null;
      }
    });
    return { channels: out, guide: guide ? guide[1] : '' };
  }

  function loadList() {
    var list = lists[active], id = ++loadId;
    all = []; epg = {}; status = {}; queue = []; group = 0; pos = 0; firstRow = 0;
    build();
    noty('Загружаю: ' + list.name);
    fetchText(list.url, function (text) {
      if (id !== loadId || !opened) return;
      var data = parse(text, list.url);
      all = data.channels;
      if (!all.length) noty('В плейлисте нет каналов');
      build();
      loadGuide(list.guide || data.guide, id);
    }, function (code) {
      if (id === loadId) noty('Не удалось загрузить плейлист (код ' + code + ')');
    });
  }

  // ---------- Программа передач (XMLTV) ----------

  function xmlTime(s) {
    var m = s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*([+-])?(\d\d)?(\d\d)?/);
    if (!m) return 0;
    var t = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[7]) t -= (m[7] === '+' ? 1 : -1) * (m[8] * 60 + +m[9]) * 60000;
    return t;
  }

  function unxml(s) {
    return s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }

  function loadGuide(url, id) {
    epgNote = 'Нет программы';
    if (!url) return;
    epgNote = 'Загрузка программы…';
    function fail() { epgNote = 'Нет программы'; reset(); }
    fetch(url, 'arraybuffer', function (buffer) {
      var bytes = new Uint8Array(buffer);
      function read(data) {
        if (id !== loadId) return;
        try { readGuide(new TextDecoder('utf-8').decode(data)); reset(); } catch (e) { fail(); }
      }
      if (bytes[0] !== 31 || bytes[1] !== 139) return read(bytes);
      script(CDN + 'pako@2.1.0/dist/pako_inflate.min.js', function () {
        try { read(window.pako.inflate(bytes)); } catch (e) { fail(); }
      });
    }, fail);
  }

  function readGuide(xml) {
    var names = {}, wanted = {}, m, now = Date.now();
    var re = /<channel\s[^>]*id="([^"]*)"[^>]*>([\s\S]*?)<\/channel>/g;
    while ((m = re.exec(xml))) {
      (m[2].match(/<display-name[^>]*>[^<]*/g) || []).forEach(function (n) {
        names[unxml(n.replace(/<[^>]*>/, '')).toLowerCase().trim()] = m[1];
      });
    }
    all.forEach(function (c) {
      c.epg = c.id || names[c.name.toLowerCase()] || '';
      if (c.epg) wanted[c.epg] = true;
    });
    re = /<programme\s([^>]*)>([\s\S]*?)<\/programme>/g;
    while ((m = re.exec(xml))) {
      var ch = (m[1].match(/channel="([^"]*)"/) || [])[1];
      if (!wanted[ch]) continue;
      var start = xmlTime((m[1].match(/start="([^"]*)"/) || ['', ''])[1]);
      var stop = xmlTime((m[1].match(/stop="([^"]*)"/) || ['', ''])[1]);
      if (stop < now || start > now + 43200000) continue;
      var title = m[2].match(/<title[^>]*>([\s\S]*?)<\/title>/);
      (epg[ch] = epg[ch] || []).push({ start: start, stop: stop, title: title ? unxml(title[1]) : '' });
    }
    Object.keys(epg).forEach(function (k) { epg[k].sort(function (a, b) { return a.start - b.start; }); });
    epgNote = 'Нет программы';
  }

  function programs(c) {
    var now = Date.now();
    return (epg[c.epg] || []).filter(function (p) { return p.stop > now; });
  }

  // ---------- Экран с плитками ----------

  function fav() { return S('fav', []); }
  function isFav(c, f) { return f.indexOf(c.name) >= 0 || f.indexOf(c.url) >= 0; }

  function build() {
    var names = ['Все'];
    if (all.some(function (c) { return isFav(c, fav()); })) names.push('★ Избранное');
    all.forEach(function (c) {
      if (c.group && names.indexOf(c.group) < 0) names.push(c.group);
    });
    groups = names;
    if (group >= groups.length) group = 0;
    var g = groups[group], f = fav();
    shown = all.filter(function (c) {
      if (g === 'Все') return true;
      return g === '★ Избранное' ? isFav(c, f) : c.group === g;
    });
    pos = Math.max(0, Math.min(pos, shown.length - 1));
    reset();
  }

  function logoBox(c, parent) {
    var logo = el('div', 'fb-logo ' + state(c), parent), letters = c.name.slice(0, 2).toUpperCase();
    if (c.logo) {
      var img = el('img', '', logo);
      img.onerror = function () { logo.textContent = letters; };
      img.src = c.logo;
    } else logo.textContent = letters;
    return logo;
  }

  // Бегущая строка под курсором, если текст не помещается
  function marquee(box, on) {
    var span = box.firstChild;
    if (!on) {
      if (span.className) { span.className = ''; span.textContent = span.getAttribute('data-text'); }
      return;
    }
    var text = span.textContent;
    if (span.className || span.offsetWidth <= box.clientWidth) return;
    span.setAttribute('data-text', text);
    span.textContent = text + '      ' + text + '      ';
    span.style.animationDuration = Math.max(4, Math.round(span.offsetWidth / 140)) + 's';
    span.className = 'go';
  }

  function need(c, logo) {
    var s = status[c.url];
    if (!busy[c.url] && (!s || Date.now() - s.time > 300000)) queue.push({ c: c, logo: logo });
  }

  // Размеры считаются от экрана, чтобы сетка заполняла его ровно
  function layout() {
    var w = root.clientWidth, h = root.clientHeight;
    size.pad = Math.round(w * 0.02);
    size.head = Math.round(h * 0.1);
    size.edge = Math.round(h * 0.01);
    size.row = Math.floor((h - size.head - size.edge * 2) / ROWS);
    var text = Math.round(h * 0.056);
    size.logo = Math.floor(Math.min((w - size.pad * 2 - size.pad * 0.6 * (COLS - 1)) / COLS, size.row - text - size.edge * 1.5));
    size.gap = (w - size.pad * 2 - size.logo * COLS) / (COLS - 1);
    root.style.fontSize = Math.round(h * 0.018) + 'px';
    head.style.height = size.head + 'px';
    grid.style.top = (size.head - size.edge) + 'px';
    grid.style.height = (size.row * ROWS + size.edge) + 'px';
  }

  function makeTile(i) {
    var c = shown[i];
    var tile = el('div', 'fb-tile', track);
    tile.style.width = size.logo + 'px';
    tile.style.left = (size.pad + (i % COLS) * (size.logo + size.gap)) + 'px';
    tile.style.top = (size.edge + Math.floor(i / COLS) * size.row) + 'px';
    var logo = logoBox(c, tile);
    logo.style.width = logo.style.height = size.logo + 'px';
    el('div', 'fb-name', tile, c.name);
    var now = programs(c)[0];
    if (now && now.start <= Date.now()) {
      var line = el('div', 'fb-now', tile);
      el('span', '', line, now.title);
      el('i', '', el('div', 'fb-bar', tile)).style.width = (Date.now() - now.start) / (now.stop - now.start) * 100 + '%';
    } else el('span', '', line = el('div', 'fb-now', tile), epgNote);
    tile.onclick = function () { pos = i; zone = 'grid'; press(); };
    nodes[i] = { tile: tile, logo: logo, line: line };
  }

  // Полная перерисовка без анимации: смена группы, плейлиста, программы
  function reset() {
    if (!opened) return;
    layout();
    grid.innerHTML = '';
    nodes = {};
    track = el('div', 'fb-track', grid);
    track.style.transition = 'none';
    render();
    track.offsetHeight;
    track.style.transition = '';
  }

  function render() {
    if (!opened) return;
    if (!track) return reset();
    head.innerHTML = '';
    var menuIcon = '<svg width="1em" height="1em" viewBox="0 0 16 16" stroke="currentColor" stroke-width="2"><path d="M1 3h14M1 8h14M1 13h14"/></svg>';
    var tabs = [lists[active].name].concat(groups);
    var from = zone === 'top' ? Math.max(0, topPos - 3) : Math.max(0, group - 2);
    tabs.forEach(function (name, i) {
      if (i && i < from) return;
      var tab = el('div', 'fb-tab' + (i === group + 1 ? ' on' : '') + (zone === 'top' && i === topPos ? ' focus' : ''), head, name);
      if (!i) tab.innerHTML = menuIcon + tab.innerHTML;
      tab.onclick = function () { topPos = i; zone = 'top'; press(); };
    });

    var row = Math.floor(pos / COLS);
    if (row < firstRow) firstRow = row;
    if (row >= firstRow + ROWS) firstRow = row - ROWS + 1;
    var first = Math.max(0, firstRow - 1) * COLS, last = Math.min(shown.length, (firstRow + ROWS + 1) * COLS);
    Object.keys(nodes).forEach(function (k) {
      if (k < first - COLS || k >= last + COLS) { nodes[k].tile.remove(); delete nodes[k]; }
    });
    queue = [];
    for (var i = first; i < last; i++) {
      if (!nodes[i]) makeTile(i);
      var on = zone === 'grid' && i === pos;
      nodes[i].tile.classList.toggle('focus', on);
      marquee(nodes[i].line, on);
      if (i >= firstRow * COLS && i < (firstRow + ROWS) * COLS) need(shown[i], nodes[i].logo);
    }
    track.style.transform = 'translateY(' + (-firstRow * size.row) + 'px)';
    check();
  }

  // ---------- Статус каналов ----------

  function state(c) {
    var s = status[c.url];
    return !s ? '' : s.ok ? 'ok' : 'off';
  }

  function check() {
    while (opened && (!player || side) && running < (side ? 1 : 2) && queue.length) (function (job) {
      var x = new XMLHttpRequest(), done = false;
      running++;
      busy[job.c.url] = true;
      function finish(ok) {
        if (done) return;
        done = true;
        running--;
        delete busy[job.c.url];
        checks.splice(checks.indexOf(x), 1);
        if (ok !== null) {
          status[job.c.url] = { ok: ok, time: Date.now() };
          job.logo.classList.remove('ok', 'off');
          job.logo.classList.add(state(job.c));
          // Список мог перерисоваться, пока шла проверка
          if (side && !document.body.contains(job.logo)) drawSide();
        }
        x.abort();
        check();
      }
      x.onreadystatechange = function () {
        // Достаточно ответа сервера, поток не скачиваем
        if (x.readyState === 2 && x.status) finish(x.status < 400);
      };
      // Код 0 может означать запрет CORS у рабочего канала, поэтому цвет не меняем
      x.onerror = function () { finish(null); };
      x.ontimeout = function () { finish(false); };
      checks.push(x);
      try {
        x.open('GET', job.c.url, true);
        x.timeout = 8000;
        x.send();
      } catch (e) { finish(null); }
    })(queue.shift());
  }

  // ---------- Управление ----------

  function focusScreen() { Lampa.Controller.toggle('fb_screen'); }
  function hide(on) { if (root) root.style.display = on ? 'none' : ''; }

  function move(dx, dy) {
    if (zone === 'top') {
      if (dy > 0 && shown.length) zone = 'grid';
      topPos = Math.max(0, Math.min(groups.length, topPos + dx));
      // Группа переключается сразу при наведении
      if (dx && topPos) { group = topPos - 1; pos = 0; firstRow = 0; return build(); }
    } else if (dy < 0 && pos < COLS) {
      zone = 'top';
      topPos = group + 1;
    } else pos = Math.max(0, Math.min(shown.length - 1, pos + dx + dy * COLS));
    render();
  }

  function press() {
    if (zone === 'grid') {
      if (shown[pos]) openPlayer(pos);
    } else if (!topPos) playlists();
    else { group = topPos - 1; pos = 0; firstRow = 0; build(); }
  }

  function select(title, items, onSelect, back) {
    Lampa.Select.show({ title: title, items: items, onSelect: onSelect, onBack: back });
  }

  // ---------- Плейлисты ----------

  function input(title, value, done) {
    hide(true);
    Lampa.Input.edit({ title: title, value: value, free: true, nosave: true }, function (v) {
      hide(false);
      focusScreen();
      done((v || '').trim());
    });
  }

  function save() { W('lists', lists); W('active', active); }

  function addList() {
    input('Ссылка на плейлист', '', function (url) {
      if (!url) { if (!lists.length) close(); return; }
      input('Название плейлиста', 'Плейлист ' + (lists.length + 1), function (name) {
        lists.push({ name: name || 'Плейлист ' + (lists.length + 1), url: url });
        active = lists.length - 1;
        save();
        loadList();
      });
    });
  }

  function playlists() {
    var items = lists.map(function (l, i) { return { title: (i === active ? '✓ ' : '') + l.name, index: i }; });
    items.push({ title: '+ Добавить плейлист', act: 'add' }, { title: 'Ссылка на программу передач', act: 'guide' },
      { title: 'Обновить текущий', act: 'reload' }, { title: 'Удалить текущий', act: 'delete' });
    select('Плейлисты', items, function (a) {
      focusScreen();
      if (a.act === 'add') return addList();
      if (a.act === 'guide') return input('Ссылка XMLTV', lists[active].guide || '', function (v) {
        lists[active].guide = v;
        save();
        loadList();
      });
      if (a.act === 'delete') return select('Удалить «' + lists[active].name + '»?', [{ title: 'Нет' }, { title: 'Да', yes: true }], function (b) {
        focusScreen();
        if (!b.yes) return;
        lists.splice(active, 1);
        active = 0;
        save();
        if (lists.length) loadList(); else close();
      }, focusScreen);
      if (a.act !== 'reload') active = a.index;
      save();
      loadList();
    }, focusScreen);
  }

  // ---------- Плеер ----------

  // Заставка Lampa выключается на время просмотра
  function screensaver(on) {
    var saver = Lampa.Screensaver;
    if (saver && saver.enable && saver.disable) saver[on ? 'enable' : 'disable']();
  }

  function toPlayer() { Lampa.Controller.toggle('fb_player'); }

  function time(t) {
    var d = new Date(t);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function info(message) {
    var c = playList[playing], p = programs(c);
    panel.innerHTML = '';
    el('div', '', panel, c.name + (message ? '  •  ' + message : ''));
    if (p.length) p.slice(0, 3).forEach(function (x) { el('div', '', panel, time(x.start) + '  ' + x.title); });
    else el('div', '', panel, epgNote);
    el('div', 'fb-now', panel, '▲▼ канал   ◀ список   ▶ звук   OK ещё раз: меню');
    panel.style.display = '';
    clearTimeout(panelTimer);
    panelTimer = setTimeout(function () { panel.style.display = 'none'; }, 5000);
  }

  function openPlayer(index) {
    checks.slice().forEach(function (x) { x.abort(); });
    checks = []; running = 0; queue = []; busy = {};
    playList = shown;
    function start() {
      if (!opened || player) return;
      player = el('div', 'fb-player', document.body);
      video = el('video', '', player);
      video.setAttribute('playsinline', '');
      panel = el('div', 'fb-panel', player);
      player.onclick = menu;
      toPlayer();
      screensaver(false);
      play(index);
    }
    if (window.Hls) start(); else script(CDN + 'hls.js@1.5.20/dist/hls.min.js', start);
  }

  function stop() {
    if (hls) { hls.destroy(); hls = null; }
    if (video) { video.onerror = null; video.pause(); video.removeAttribute('src'); video.load(); }
  }

  function mark(c, ok) { status[c.url] = { ok: ok, time: Date.now() }; }

  function play(index) {
    playing = (index + playList.length) % playList.length;
    var c = playList[playing], recovered = false;
    stop();
    info();
    video.onplaying = function () { mark(c, true); };
    video.onloadedmetadata = restoreAudio;
    if (!window.Hls || !window.Hls.isSupported()) return native(c);
    hls = new window.Hls();
    hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, restoreAudio);
    hls.on(window.Hls.Events.MANIFEST_PARSED, function () { video.play(); });
    hls.on(window.Hls.Events.ERROR, function (e, data) {
      if (!data.fatal) return;
      if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
        recovered = true;
        return hls.recoverMediaError();
      }
      hls.destroy();
      hls = null;
      native(c);
    });
    hls.loadSource(c.url);
    hls.attachMedia(video);
  }

  function native(c) {
    video.onerror = function () { mark(c, false); info('канал не открылся'); };
    video.src = c.url;
    video.play();
  }

  function tracks() {
    var src = (hls ? hls.audioTracks : video.audioTracks) || [], out = [];
    for (var i = 0; i < src.length; i++) out.push({
      index: i,
      key: (src[i].name || src[i].label || '') + '|' + (src[i].lang || src[i].language || ''),
      name: src[i].name || src[i].label || src[i].lang || src[i].language || 'Дорожка ' + (i + 1),
      on: hls ? hls.audioTrack === i : !!src[i].enabled
    });
    return out;
  }

  function setAudio(i) {
    if (hls) hls.audioTrack = i;
    else for (var n = 0; n < video.audioTracks.length; n++) video.audioTracks[n].enabled = n === i;
  }

  function restoreAudio() {
    var all_ = Lampa.Storage.get('m3u8_iptv_audio', {}), c = playList[playing], saved = all_[c.name] || all_[c.url];
    tracks().forEach(function (t) { if (t.key === saved) setAudio(t.index); });
  }

  function audioMenu() {
    var list = tracks();
    if (list.length < 2) return info('одна звуковая дорожка');
    select('Звуковая дорожка', list.map(function (t) {
      return { title: (t.on ? '✓ ' : '') + t.name, track: t };
    }), function (a) {
      setAudio(a.track.index);
      var saved = Lampa.Storage.get('m3u8_iptv_audio', {});
      saved[playList[playing].name] = a.track.key;
      Lampa.Storage.set('m3u8_iptv_audio', saved);
      toPlayer();
      info('звук: ' + a.track.name);
    }, toPlayer);
  }

  function guideLine(c) {
    var p = programs(c).slice(0, 4);
    return p.length ? p.map(function (x) { return time(x.start) + ' ' + x.title; }).join('   •   ') : epgNote;
  }

  function drawSide() {
    side.innerHTML = '';
    queue = [];
    var from = Math.max(0, Math.min(sidePos - 3, playList.length - 8));
    playList.slice(from, from + 8).forEach(function (c, n) {
      var i = from + n;
      var item = el('div', 'fb-item' + (i === sidePos ? ' focus' : ''), side);
      var logo = logoBox(c, item), box = el('div', 'fb-text', item);
      el('div', 'fb-name', box, (i === playing ? '▶ ' : '') + c.name);
      var line = el('div', 'fb-run', box);
      el('span', '', line, guideLine(c));
      marquee(line, i === sidePos);
      item.onclick = function (e) { e.stopPropagation(); closeSide(); play(i); };
      need(c, logo);
    });
    check();
  }

  function channelMenu() {
    if (side) return;
    clearTimeout(panelTimer);
    panel.style.display = 'none';
    side = el('div', 'fb-side', player);
    sidePos = playing;
    drawSide();
  }

  function closeSide() {
    if (!side) return;
    side.remove();
    side = null;
    queue = [];
  }

  function step(d) {
    if (!side) return play(playing - d);
    sidePos = (sidePos + d + playList.length) % playList.length;
    drawSide();
  }

  function menu() {
    var c = playList[playing], is = isFav(c, fav());
    select('Меню', [{ title: 'Список каналов', act: channelMenu }, { title: 'Звуковая дорожка', act: audioMenu },
      { title: is ? 'Убрать из избранного' : 'Добавить в избранное', act: function () {
        var f = fav();
        if (is) f = f.filter(function (k) { return k !== c.name && k !== c.url; });
        else f.push(c.name);
        W('fav', f);
        info(is ? 'убран из избранного' : 'добавлен в избранное');
      } }, { title: 'Закрыть плеер', act: closePlayer }], function (a) { toPlayer(); a.act(); }, toPlayer);
  }

  function closePlayer() {
    closeSide();
    stop();
    clearTimeout(panelTimer);
    player.remove();
    player = video = null;
    screensaver(true);
    focusScreen();
    build();
  }

  // ---------- Открытие и закрытие ----------

  function open() {
    returnTo = Lampa.Controller.enabled().name;
    opened = true;
    root = el('div', 'fb', document.body);
    head = el('div', 'fb-head', root);
    grid = el('div', 'fb-view', root);
    zone = 'grid';
    Lampa.Controller.add('fb_screen', {
      toggle: function () {},
      left: function () { move(-1, 0); }, right: function () { move(1, 0); },
      up: function () { move(0, -1); }, down: function () { move(0, 1); },
      enter: press, back: close
    });
    Lampa.Controller.add('fb_player', {
      toggle: function () {},
      up: function () { step(-1); }, down: function () { step(1); },
      left: channelMenu, right: function () { if (side) closeSide(); else audioMenu(); },
      enter: function () {
        if (side) { closeSide(); play(sidePos); }
        else if (panel.style.display === 'none') info();
        else menu();
      },
      back: function () { if (side) closeSide(); else closePlayer(); }
    });
    focusScreen();
    ticker = setInterval(function () { if (!player) reset(); else if (side) drawSide(); }, 60000);

    lists = S('lists', []);
    if (!lists.length) {
      var old = S('iptv_url', '');
      if (old) lists = [{ name: 'Плейлист 1', url: old }];
    }
    active = Math.min(S('active', 0), Math.max(0, lists.length - 1));
    if (lists.length) { save(); loadList(); } else addList();
  }

  function close() {
    opened = false;
    loadId++;
    clearInterval(ticker);
    checks.slice().forEach(function (x) { x.abort(); });
    checks = []; running = 0; queue = []; busy = {};
    root.remove();
    root = track = null;
    Lampa.Controller.toggle(returnTo);
  }

  function addMenu() {
    el('style', '', document.head, CSS);
    var button = $('<li class="menu__item selector"><div class="menu__ico">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="10"/><path d="M12 8l4 3-1.5 4.500h-5L8 11z" fill="currentColor"/>' +
      '<path d="M12 8V2M16 11l5.500-2M14.500 15.500l3 4.500M9.500 15.500l-3 4.500M8 11L2.500 9"/></svg>' +
      '</div><div class="menu__text">Футбол</div></li>');
    button.on('hover:enter', open);
    $('.menu .menu__list').eq(0).append(button);
  }

  if (window.appready) addMenu();
  else Lampa.Listener.follow('app', function (e) { if (e.type === 'ready') addMenu(); });
})();
