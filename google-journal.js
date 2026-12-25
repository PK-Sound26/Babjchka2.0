/* Explicit, private Google Sheets connection for the test PWA. */
(function (root) {
  'use strict';
  var CONFIG = 'babochka.test.google.config.v1', SENT = 'babochka.test.google.sent.v1';
  var SHEET = 'Журнал обмена';
  var HEAD = ['ID записи','Время UTC','Источник','Тип','ID объекта','Версия','Автор','Данные JSON','SHA256'];
  var token = '', expires = 0, confirmed = '', library, chain = Promise.resolve();
  function get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) || fallback; } catch (e) { return fallback; } }
  function put(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function config() { return get(CONFIG, { client: '', sheet: '' }); }
  function entries() { return get('babochka.test.journal.v1', { entries: [] }).entries || []; }
  function sent() { return get(SENT, {}); }
  function active() { return token && Date.now() < expires - 60000 && confirmed === config().sheet; }
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
    return JSON.stringify(v);
  }
  async function hash(text) {
    var bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes)).map(function (b) { return b.toString(16).padStart(2,'0'); }).join('');
  }
  function say(message) {
    var el = document.getElementById('google-journal-status');
    if (el) el.textContent = message;
    var note = document.getElementById('test-journal-status');
    if (note) note.textContent = message;
  }
  async function api(path, options) {
    if (!token || Date.now() >= expires - 60000) throw Error('Подключите Google заново.');
    options = options || {}; options.headers = Object.assign({}, options.headers, {Authorization:'Bearer ' + token, 'Content-Type':'application/json'});
    var res = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(config().sheet) + path, options);
    if (!res.ok) {
      if (res.status === 401) { token = ''; confirmed = ''; throw Error('Сеанс Google завершён. Подключитесь заново.'); }
      throw Error('Google Sheets вернул ошибку ' + res.status + '. Проверьте доступ к тестовой таблице.');
    }
    return res.json();
  }
  function range(a1) { return '/values/' + encodeURIComponent("'" + SHEET + "'!" + a1); }
  async function checkHeader() {
    var result = await api(range('A1:I1'));
    if (!result.values || JSON.stringify(result.values[0]) !== JSON.stringify(HEAD)) throw Error('Заголовки листа журнала отличаются. Запись остановлена.');
  }
  async function send(entry) {
    if (!active()) return false;
    await checkHeader();
    var rows = (await api(range('A2:I'))).values || [];
    var json = stable(entry.payload), digest = await hash(json);
    if (json.length > 40000) throw Error('Запись слишком большая для одной ячейки журнала.');
    var matches = rows.filter(function (r) { return r[2] === entry.source && r[3] === entry.kind && String(r[4]) === entry.entityId; });
    var latest = matches.reduce(function (a, r) { return !a || Number(r[5]) > Number(a[5]) ? r : a; }, null);
    if (latest && matches.some(function (r) { return Number(r[5]) === Number(latest[5]) && r[8] !== latest[8]; }))
      throw Error('В журнале обнаружены две разные версии с одним номером. Проверьте записи.');
    if (latest && Number(latest[5]) === entry.version && latest[8] === digest) return true;
    if ((latest ? Number(latest[5]) : 0) !== entry.version - 1) throw Error('Версия заявки изменилась в журнале. Проверьте её перед повторной отправкой.');
    var id = await hash(stable([entry.source,entry.kind,entry.entityId,entry.version,digest]));
    if (rows.some(function (r) { return r[0] === id; })) return true;
    await api(range('A:I') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {
      method:'POST', body:JSON.stringify({values:[[id,entry.time,entry.source,entry.kind,entry.entityId,entry.version,'Бабочка',json,digest]]})
    });
    return true;
  }
  function submit(entry) {
    chain = chain.catch(function () {}).then(async function () {
      var mark = config().sheet + ':' + entry.entityId + ':' + entry.version, done = sent();
      if (done[mark]) return true;
      if (!active()) { say('Запись сохранена на устройстве. Подключите Google в разделе ниже.'); return false; }
      try {
        if (await send(entry)) { done[mark] = true; put(SENT, done); say('Запись передана в тестовый журнал.'); return true; }
      } catch (e) { say('Запись осталась на устройстве. ' + e.message); }
      return false;
    });
    return chain;
  }
  function loadLibrary() {
    if (root.google && root.google.accounts && root.google.accounts.oauth2) return Promise.resolve();
    if (library) return library;
    library = new Promise(function (resolve, reject) {
      var script = document.createElement('script'); script.src = 'https://accounts.google.com/gsi/client'; script.async = true;
      script.onload = function () { resolve(); };
      script.onerror = function () { library = null; reject(Error('Не удалось загрузить вход Google.')); };
      document.head.appendChild(script);
    });
    return library;
  }
  function mount(host) {
    var box = document.createElement('details'), summary = document.createElement('summary');
    summary.textContent = 'Подключение тестового журнала'; box.appendChild(summary);
    var c = config();
    function field(title, value) {
      var label = document.createElement('label'), input = document.createElement('input');
      label.textContent = title; input.value = value || ''; input.autocomplete = 'off'; input.spellcheck = false;
      label.appendChild(input); box.appendChild(label); return input;
    }
    var client = field('Google OAuth Client ID', c.client), sheet = field('ID тестовой таблицы', c.sheet);
    var status = document.createElement('p'); status.id = 'google-journal-status'; status.setAttribute('role','status');
    function button(label, fn) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'ghost'; b.textContent = label;
      b.onclick = function () { Promise.resolve().then(fn).catch(function (e) { say(e.message); }); };
      box.appendChild(b); return b;
    }
    function saveConfig() {
      var next = {client:client.value.trim(), sheet:sheet.value.trim()};
      if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(next.client) || !/^[\w-]{20,}$/.test(next.sheet)) throw Error('Проверьте Client ID и ID таблицы. Введите ID без полного адреса.');
      if (JSON.stringify(next) !== JSON.stringify(config())) { token = ''; confirmed = ''; }
      if (!put(CONFIG, next)) throw Error('Не удалось сохранить настройки.');
      return next;
    }
    var connect = button('Подключить Google', function () {});
    // Preserve the user gesture for the Google popup.
    connect.onclick = function () {
      try {
        var cfg = saveConfig();
        if (!root.google || !root.google.accounts) {
          say('Загружаю вход Google.'); loadLibrary().then(function () { say('Нажмите «Подключить Google» ещё раз.'); }, function (e) { say(e.message); }); return;
        }
        var auth = root.google.accounts.oauth2.initTokenClient({
          client_id:cfg.client, scope:'https://www.googleapis.com/auth/spreadsheets', include_granted_scopes:false,
          callback:async function (response) {
            if (response.error || !response.access_token) { say('Вход Google отменён или не удался.'); return; }
            if (JSON.stringify(config()) !== JSON.stringify(cfg)) { say('Настройки изменились. Подключитесь заново.'); return; }
            token = response.access_token; expires = Date.now() + Number(response.expires_in || 3600) * 1000; confirmed = '';
            try {
              var meta = await api('?fields=spreadsheetId,properties(title),sheets(properties(title))');
              box.dataset.checked = meta.spreadsheetId;
              say('Выбрана таблица «' + meta.properties.title + '». Проверьте название и подтвердите тестовую таблицу ниже.');
            } catch (e) { say(e.message); }
          },
          error_callback:function () { say('Окно входа не открылось. Проверьте разрешение всплывающих окон.'); }
        });
        auth.requestAccessToken({prompt:''});
      } catch (e) { say(e.message); }
    };
    button('Подтвердить тестовую таблицу', async function () {
      var cfg = saveConfig();
      if (!token || box.dataset.checked !== cfg.sheet) throw Error('Сначала подключите Google к указанной таблице.');
      if (!root.confirm('Разрешить запись в указанную тестовую таблицу?')) return;
      confirmed = cfg.sheet;
      var meta = await api('?fields=sheets(properties(title))');
      var exists = (meta.sheets || []).some(function (s) { return s.properties.title === SHEET; });
      if (exists) { await checkHeader(); say('Журнал готов. Следующее скачивание DOCX передаст запись.'); }
      else say('Листа «Журнал обмена» пока нет. Нажмите «Создать лист журнала».');
    });
    button('Создать лист журнала', async function () {
      if (!active()) throw Error('Сначала подтвердите тестовую таблицу.');
      var meta = await api('?fields=sheets(properties(title))');
      if (!(meta.sheets || []).some(function (s) { return s.properties.title === SHEET; })) {
        var full = await api('?fields=sheets(properties(sheetId,title))');
        var used = (full.sheets || []).map(function (s) { return s.properties.sheetId; });
        var sheetId;
        do { sheetId = Math.floor(Math.random() * 2000000000) + 1; } while (used.indexOf(sheetId) !== -1);
        await api(':batchUpdate', {method:'POST',body:JSON.stringify({requests:[
          {addSheet:{properties:{title:SHEET,sheetId:sheetId,gridProperties:{frozenRowCount:1}}}},
          {updateCells:{start:{sheetId:sheetId,rowIndex:0,columnIndex:0},rows:[{values:HEAD.map(function (h) { return {userEnteredValue:{stringValue:h}}; })}],fields:'userEnteredValue'}}
        ]})});
      }
      await checkHeader(); say('Журнал готов.');
    });
    button('Передать сохранённые записи', async function () {
      if (!active()) throw Error('Подключите Google и подтвердите таблицу.');
      var all = entries();
      var ok = true;
      for (var i = 0; i < all.length; i++) if (!await submit(all[i])) ok = false;
      if (ok) say('Все сохранённые записи переданы.');
    });
    box.appendChild(status); host.appendChild(box);
  }
  root.GoogleJournal = { mount:mount, submit:submit };
})(window);
