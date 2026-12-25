/* Local test journal. No writes to Google Sheets or the working application. */
(function (root) {
  'use strict';
  var KEY = 'babochka.test.journal.v1';
  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{"current":"","entries":[]}'); }
    catch (e) { return { current: '', entries: [] }; }
  }
  function save(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch (e) { return false; }
  }
  function uuid() {
    return 'babochka-' + (root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() :
      Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
  }
  function status(text) {
    var p = document.getElementById('test-journal-status');
    if (p) p.textContent = text;
  }
  function newDraft() { var s = read(); s.current = ''; save(s); }
  function recordTest(d, dates) {
    try {
      if (!d.event || !d.person || !dates.from || !dates.to || dates.from > dates.to) {
        status('Для записи заполните мероприятие, ответственного и даты. DOCX подготовлен.'); return;
      }
      var items = d.result.calc.filter(function (c) { return c.total > 0; }).map(function (c) {
        return { itemId: 'babochka:' + c.item.n, catalogId: String(c.item.n), name: c.item.name,
          qty: c.total, unit: c.item.unit, stock: c.stock, channel: c.channel, shortage: c.short };
      });
      if (!items.length) { status('В заявке нет позиций для записи.'); return; }
      var s = read(); if (!s.current) s.current = uuid();
      var payload = { id: s.current, title: d.event, responsible: d.person, from: dates.from, to: dates.to, location: d.where, items: items };
      var last = s.entries.filter(function (x) { return x.entityId === s.current; }).slice(-1)[0];
      if (!last || JSON.stringify(last.payload) !== JSON.stringify(payload)) {
        last = { source: 'babochka', kind: 'request.saved', entityId: s.current,
          version: last ? last.version + 1 : 1, time: new Date().toISOString(), payload: payload };
        s.entries.push(last);
      }
      if (!save(s)) { status('Не удалось сохранить журнал на устройстве.'); return; }
      status('Версия записана на устройстве.');
      if (root.GoogleJournal) root.GoogleJournal.submit(last);
    } catch (e) { status('Не удалось записать журнал. DOCX подготовлен.'); }
  }
  function mount(host) {
    var note = document.createElement('p'); note.id = 'test-journal-status'; note.className = 'hint';
    note.textContent = 'После скачивания DOCX версия сохраняется на устройстве. При подключённом Google запись также передаётся в тестовый журнал.';
    note.setAttribute('role','status'); host.appendChild(note);
    var button = document.createElement('button'); button.type = 'button'; button.className = 'ghost';
    button.textContent = 'Скачать последнюю запись журнала';
    button.onclick = function () {
      var s = read(), entries = s.entries.filter(function (x) { return x.entityId === s.current; }), entry = entries[entries.length-1];
      if (!entry) { status('Сначала скачайте DOCX.'); return; }
      var a = document.createElement('a'), blob = new Blob([JSON.stringify(entry,null,2)], {type:'application/json'});
      a.href = URL.createObjectURL(blob); a.download = entry.payload.from + ' ' + entry.payload.title.replace(/[\\/:*?"<>|]+/g,' ') + '.json';
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); },4000);
    };
    host.appendChild(button);
    if (root.GoogleJournal) root.GoogleJournal.mount(host);
  }
  root.BabochkaExchange = { recordTest: recordTest, newDraft: newDraft, mount: mount };
})(window);
