(function () {
  'use strict';

  if (window.m3u8_iptv_ready) return;
  window.m3u8_iptv_ready = true;

  var HLS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js';
  var KEY_URL = 'm3u8_iptv_url';
  var KEY_AUDIO = 'm3u8_iptv_audio';

  var channels = [], current = 0, listName = '';
  var hls = null, box = null, video = null, info = null, infoTimer = null;
  var returnTo = 'content';

  function noty(text) { Lampa.Noty.show(text); }

  // ---------- Плейлист ----------

  function absolute(link, base) {
    try { return new URL(link, base).href; } catch (e) { return link; }
  }

  function parse(text, base) {
    // Если это сам поток, а не список каналов
    if (/#EXT-X-(STREAM-INF|TARGETDURATION)/.test(text)) {
      return [{ name: 'Поток', group: '', url: base }];
    }
    var list = [], item = null;
    text.split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      if (line.indexOf('#EXTINF') === 0) {
        var group = line.match(/group-title="([^"]*)"/);
        var name = line.replace(/"[^"]*"/g, '""');
        var comma = name.indexOf(',');
        item = {
          name: comma >= 0 ? name.slice(comma + 1).trim() : 'Канал',
          group: group ? group[1] : ''
        };
      } else if (line.indexOf('#EXTGRP:') === 0) {
        if (item) item.group = line.slice(8).trim();
      } else if (line.charAt(0) !== '#') {
        list.push({
          name: item ? item.name : 'Канал ' + (list.length + 1),
          group: item ? item.group : '',
          url: absolute(line.split('|')[0], base)
        });
        item = null;
      }
    });
    return list;
  }

  // Пробуем несколько способов загрузки: на разных телевизорах работают разные
  function fetchText(url, ok, fail) {
    var errors = [];
    function viaLampa(method) {
      return function (done, error) {
        var net = new Lampa.Reguest();
        net.timeout(20000);
        net[method](url, done, function (x) {
          error((x && x.status) || 0);
        }, false, { dataType: 'text' });
      };
    }
    function viaXhr(done, error) {
      var x = new XMLHttpRequest();
      x.open('GET', url, true);
      x.timeout = 20000;
      x.onload = function () {
        if (x.responseText && (x.status === 200 || x.status === 0)) done(x.responseText);
        else error(x.status);
      };
      x.onerror = x.ontimeout = function () { error(x.status); };
      x.send();
    }
    var ways = [viaXhr, viaLampa('silent'), viaLampa('native')];
    (function next(i) {
      if (i >= ways.length) return fail(errors.join(', '));
      var finished = false;
      function error(code) {
        if (finished) return;
        finished = true;
        errors.push(code);
        next(i + 1);
      }
      try {
        ways[i](function (text) {
          if (finished) return;
          if (String(text).indexOf('#EXT') < 0) return error('не m3u');
          finished = true;
          ok(String(text));
        }, error);
      } catch (e) { error(e.message); }
    })(0);
  }

  function load(url) {
    var cancelled = false;
    Lampa.Loading.start(function () { cancelled = true; Lampa.Loading.stop(); });
    fetchText(url, function (text) {
      if (cancelled) return;
      Lampa.Loading.stop();
      var list = parse(text, url);
      if (!list.length) return noty('В плейлисте нет каналов');
      Lampa.Storage.set(KEY_URL, url);
      showGroups(list);
    }, function (codes) {
      if (cancelled) return;
      Lampa.Loading.stop();
      noty('Не удалось загрузить плейлист (коды: ' + codes + ')');
    });
  }

  // ---------- Меню ----------

  function select(title, items, onSelect, onBack) {
    Lampa.Select.show({ title: title, items: items, onSelect: onSelect, onBack: onBack });
  }

  function toContent() { Lampa.Controller.toggle(returnTo); }

  function askUrl() {
    Lampa.Input.edit({
      title: 'Ссылка на m3u8',
      value: Lampa.Storage.get(KEY_URL, ''),
      free: true,
      nosave: true
    }, function (value) {
      toContent();
      value = (value || '').trim();
      if (value) load(value);
    });
  }

  function openMain() {
    returnTo = Lampa.Controller.enabled().name;
    var saved = Lampa.Storage.get(KEY_URL, '');
    if (!saved) return askUrl();
    select('IPTV m3u8', [
      { title: 'Открыть плейлист', action: 'open' },
      { title: 'Изменить ссылку', action: 'edit' }
    ], function (a) {
      toContent();
      if (a.action === 'open') load(saved);
      else askUrl();
    }, toContent);
  }

  function showGroups(list) {
    var names = [];
    list.forEach(function (c) {
      var g = c.group || 'Без группы';
      if (names.indexOf(g) < 0) names.push(g);
    });
    if (names.length < 2) return showChannels(list, 'Каналы', toContent);

    select('Группы', names.map(function (n) { return { title: n }; }), function (a) {
      var part = list.filter(function (c) { return (c.group || 'Без группы') === a.title; });
      showChannels(part, a.title, function () { showGroups(list); });
    }, toContent);
  }

  function showChannels(list, title, back) {
    select(title, list.map(function (c, i) { return { title: c.name, index: i }; }), function (a) {
      channels = list;
      listName = title;
      openPlayer(a.index);
    }, back);
  }

  // ---------- Плеер ----------

  function withHls(done) {
    if (window.Hls) return done();
    var script = document.createElement('script');
    script.src = HLS_URL;
    script.onload = done;
    script.onerror = done;
    document.head.appendChild(script);
  }

  function showInfo(text) {
    info.textContent = text;
    info.style.display = 'block';
    clearTimeout(infoTimer);
    infoTimer = setTimeout(function () { info.style.display = 'none'; }, 4000);
  }

  function openPlayer(index) {
    withHls(function () {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;background:#000;z-index:40';
      video = document.createElement('video');
      video.style.cssText = 'width:100%;height:100%';
      video.autoplay = true;
      video.setAttribute('playsinline', '');
      info = document.createElement('div');
      info.style.cssText = 'position:absolute;left:2em;bottom:2em;padding:0.8em 1.2em;background:rgba(0,0,0,0.75);color:#fff;border-radius:0.5em;font-size:1.3em';
      box.appendChild(video);
      box.appendChild(info);
      box.addEventListener('click', playerMenu);
      document.body.appendChild(box);

      Lampa.Controller.add('m3u8_player', {
        toggle: function () {},
        up: function () { play(current + 1); },
        down: function () { play(current - 1); },
        left: audioMenu,
        right: audioMenu,
        enter: playerMenu,
        back: closePlayer
      });
      Lampa.Controller.toggle('m3u8_player');
      play(index);
    });
  }

  function stop() {
    if (hls) { hls.destroy(); hls = null; }
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }

  function play(index) {
    if (!channels.length) return;
    current = (index + channels.length) % channels.length;
    var channel = channels[current];
    stop();
    showInfo((current + 1) + '. ' + channel.name + '  •  ◀ ▶ звук, OK меню');

    if (window.Hls && window.Hls.isSupported()) {
      var recovered = false;
      hls = new window.Hls();
      hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, restoreAudio);
      hls.on(window.Hls.Events.MANIFEST_PARSED, function () { video.play(); });
      hls.on(window.Hls.Events.ERROR, function (e, data) {
        if (!data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
          recovered = true;
          hls.recoverMediaError();
        } else if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          hls.destroy();
          hls = null;
          playNative(channel);
        } else showInfo('Ошибка канала: ' + data.details);
      });
      hls.loadSource(channel.url);
      hls.attachMedia(video);
    } else playNative(channel);
  }

  function playNative(channel) {
    video.onloadedmetadata = restoreAudio;
    video.onerror = function () { showInfo('Канал не открылся'); };
    video.src = channel.url;
    video.play();
  }

  // ---------- Звуковые дорожки ----------

  function tracks() {
    var result = [], source = hls ? hls.audioTracks : video.audioTracks;
    if (!source) return result;
    for (var i = 0; i < source.length; i++) {
      var t = source[i];
      result.push({
        index: i,
        name: t.name || t.label || t.lang || t.language || 'Дорожка ' + (i + 1),
        lang: t.lang || t.language || '',
        active: hls ? hls.audioTrack === i : !!t.enabled
      });
    }
    return result;
  }

  function setAudio(index) {
    if (hls) hls.audioTrack = index;
    else for (var i = 0; i < video.audioTracks.length; i++) video.audioTracks[i].enabled = i === index;
  }

  // Выбранная дорожка запоминается для каждого канала
  function restoreAudio() {
    var saved = Lampa.Storage.get(KEY_AUDIO, {})[channels[current].url];
    if (!saved) return;
    tracks().some(function (t) {
      if (t.name + '|' + t.lang !== saved) return false;
      setAudio(t.index);
      return true;
    });
  }

  function backToPlayer() { Lampa.Controller.toggle('m3u8_player'); }

  function audioMenu() {
    var list = tracks();
    if (list.length < 2) return showInfo('Плеер видит только одну звуковую дорожку');

    select('Звуковая дорожка', list.map(function (t) {
      return { title: (t.active ? '✓ ' : '') + t.name, track: t };
    }), function (a) {
      setAudio(a.track.index);
      var saved = Lampa.Storage.get(KEY_AUDIO, {});
      saved[channels[current].url] = a.track.name + '|' + a.track.lang;
      Lampa.Storage.set(KEY_AUDIO, saved);
      backToPlayer();
      showInfo('Звук: ' + a.track.name);
    }, backToPlayer);
  }

  function playerMenu() {
    select(listName, [
      { title: 'Звуковая дорожка', action: 'audio' },
      { title: 'Следующий канал', action: 'next' },
      { title: 'Предыдущий канал', action: 'prev' },
      { title: 'Закрыть плеер', action: 'close' }
    ], function (a) {
      backToPlayer();
      if (a.action === 'audio') audioMenu();
      if (a.action === 'next') play(current + 1);
      if (a.action === 'prev') play(current - 1);
      if (a.action === 'close') closePlayer();
    }, backToPlayer);
  }

  function closePlayer() {
    stop();
    clearTimeout(infoTimer);
    if (box) box.remove();
    box = video = null;
    toContent();
  }

  // ---------- Пункт в боковом меню ----------

  function addMenu() {
    var button = $('<li class="menu__item selector"><div class="menu__ico">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
      '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/></svg>' +
      '</div><div class="menu__text">IPTV m3u8</div></li>');
    button.on('hover:enter', openMain);
    $('.menu .menu__list').eq(0).append(button);
  }

  if (window.appready) addMenu();
  else Lampa.Listener.follow('app', function (e) {
    if (e.type === 'ready') addMenu();
  });
})();
