const byId = id => document.getElementById(id);
const panel = byId('cxHistorySearch');
if (panel) {
  const form = byId('cxHistoryForm');
  const input = byId('cxHistoryQuery');
  const status = byId('cxHistoryStatus');
  const list = byId('cxHistoryResults');
  const more = byId('cxHistoryMore');
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let query = '', cursor = null, request = null;

  function highlight(target, body, term) {
    const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    let offset = 0, count = 0;
    for (const hit of body.matchAll(rx)) {
      if (++count > 30) break;
      const mark = document.createElement('mark');
      mark.textContent = hit[0];
      target.append(body.slice(offset, hit.index), mark);
      offset = hit.index + hit[0].length;
    }
    target.append(body.slice(offset));
  }

  async function search(append) {
    request?.abort();
    const run = new AbortController();
    request = run;
    if (!append) {
      query = input.value.trim();
      cursor = null;
      list.replaceChildren();
      list.scrollTop = 0;
    }
    const term = query;
    more.hidden = !append;
    more.disabled = true;
    if (!term) {
      status.textContent = 'Enter a word or phrase.';
      return;
    }
    const params = new URLSearchParams({ q: term, ...(append ? cursor : null) });
    status.textContent = append ? 'Loading older matches…' : 'Searching chat history…';
    try {
      const response = await fetch('/api/chat/search?' + params, { signal: run.signal, cache: 'no-store' });
      const data = await response.json();
      if (run.signal.aborted) return;
      if (!response.ok || !data.success) throw Error('Search unavailable');
      const fragment = document.createDocumentFragment();
      for (const message of data.messages) {
        const item = document.createElement('li');
        const meta = document.createElement('header');
        const name = document.createElement('strong');
        const when = document.createElement('time');
        const body = document.createElement('p');
        name.textContent = message.username;
        const created = new Date(message.created_at);
        if (Number.isFinite(created.getTime())) {
          when.dateTime = created.toISOString();
          when.textContent = date.format(created);
        }
        meta.append(name, when);
        highlight(body, message.message, term);
        item.append(meta, body);
        fragment.append(item);
      }
      list.append(fragment);
      cursor = data.next;
      const count = list.children.length;
      status.textContent = count ? `${count} ${count === 1 ? 'match' : 'matches'} shown` : 'No messages found.';
      more.hidden = !cursor;
    } catch {
      if (!run.signal.aborted) {
        status.textContent = 'Couldn’t search right now. Try again.';
        more.hidden = !cursor;
      }
    } finally {
      if (!run.signal.aborted) more.disabled = false;
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    search(false);
  });
  more.addEventListener('click', () => { if (cursor) search(true); });
  panel.hidden = false;
}
