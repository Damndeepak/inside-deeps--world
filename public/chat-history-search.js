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
  const root = byId('cxChat');
  const context = byId('cxHistoryContext');
  const heading = byId('cxHistoryContextTitle');
  const timeline = byId('cxContextTimeline');
  const timelineStatus = byId('cxContextStatus');
  const earlier = byId('cxContextOlder');
  const later = byId('cxContextNewer');
  let timelineRequest = null, current = [], selected = '', searchButton = null;

  function timestamp(value) {
    const node = document.createElement('time');
    const created = new Date(value);
    if (Number.isFinite(created.getTime())) {
      node.dateTime = created.toISOString();
      node.textContent = date.format(created);
    }
    return node;
  }

  function leaveTimeline(backToResults) {
    timelineRequest?.abort();
    context.hidden = true;
    root.classList.remove('cx-history-mode');
    timeline.replaceChildren();
    timelineStatus.textContent = '';
    current = [];
    panel.open = backToResults;
    if (backToResults) {
      (searchButton?.isConnected ? searchButton : input).focus();
    } else {
      const live = byId('cxThread');
      live.scrollTop = live.scrollHeight;
      panel.querySelector('summary').focus();
    }
  }

  async function showTimeline(id, direction, button) {
    timelineRequest?.abort();
    const task = new AbortController();
    timelineRequest = task;
    const opening = direction === 'around';
    if (opening) {
      selected = id;
      searchButton = button;
      button.disabled = true;
      status.textContent = 'Opening this message…';
    } else timelineStatus.textContent = 'Loading messages…';
    earlier.disabled = later.disabled = true;
    try {
      const r = await fetch('/api/chat/context?' + new URLSearchParams({id, direction}),
        {cache:'no-store', signal:task.signal});
      if (task.signal.aborted) return;
      if (r.status === 404) throw Error('That message is no longer available. Try your search again.');
      const d = await r.json();
      if (task.signal.aborted) return;
      if (!r.ok || !d.success) throw Error('Couldn’t open the chat. Try again.');
      if (!d.messages.length) {
        if (direction === 'older') earlier.hidden = true;
        if (direction === 'newer') later.hidden = true;
        timelineStatus.textContent = 'No more messages in that direction.';
        return;
      }
      const fragment = document.createDocumentFragment();
      let target = null;
      for (const msg of d.messages) {
        const row = document.createElement('li');
        row.className = 'cx-context-row';
        row.dataset.id = msg.id;
        if (msg.id === selected) {
          row.classList.add('is-target');
          row.setAttribute('aria-current', 'true');
          target = row;
        }
        const meta = document.createElement('header');
        const name = document.createElement('strong');
        name.textContent = msg.username;
        meta.append(name, timestamp(msg.created_at));
        row.append(meta);
        if (msg.message) {
          const body = document.createElement('p');
          body.textContent = msg.message;
          row.append(body);
        }
        if (msg.image) {
          const image = document.createElement('img');
          image.alt = 'Photo shared in chat';
          image.loading = 'lazy';
          image.src = '/api/chat/image/' + encodeURIComponent(msg.id);
          row.append(image);
        }
        if (msg.audio) {
          const audio = document.createElement('audio');
          audio.controls = true;
          audio.preload = 'none';
          audio.setAttribute('aria-label', 'Voice note from ' + msg.username);
          audio.src = '/api/chat/audio/' + encodeURIComponent(msg.id);
          row.append(audio);
        }
        fragment.append(row);
      }
      current = d.messages;
      earlier.hidden = !d.older;
      later.hidden = !d.newer;
      timeline.replaceChildren(fragment);
      timelineStatus.textContent = opening ? 'Selected message highlighted below.' : '';
      root.classList.add('cx-history-mode');
      context.hidden = false;
      panel.open = false;
      if (opening) {
        const count = list.children.length;
        status.textContent = count + (count === 1 ? ' match shown' : ' matches shown');
        heading.focus({preventScroll:true});
        heading.scrollIntoView({block:'start'});
      } else if (document.activeElement === document.body || document.activeElement?.hidden) {
        timeline.focus({preventScroll:true});
      }
      timeline.scrollTop = target
        ? target.getBoundingClientRect().top - timeline.getBoundingClientRect().top - timeline.clientHeight / 3
        : direction === 'older' ? timeline.scrollHeight : 0;
    } catch (e) {
      if (!task.signal.aborted) {
        (opening ? status : timelineStatus).textContent = e.message.startsWith('That message')
          ? e.message : 'Couldn’t open the chat. Try again.';
      }
    } finally {
      if (button) button.disabled = false;
      if (!task.signal.aborted) earlier.disabled = later.disabled = false;
    }
  }

  byId('cxContextResults').addEventListener('click', () => leaveTimeline(true));
  byId('cxContextLatest').addEventListener('click', () => leaveTimeline(false));
  earlier.addEventListener('click', () => { if (current.length) showTimeline(current[0].id, 'older'); });
  later.addEventListener('click', () => { if (current.length) showTimeline(current.at(-1).id, 'newer'); });
  panel.addEventListener('toggle', () => {
    if (panel.open && !context.hidden) leaveTimeline(true);
  });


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
      timelineRequest?.abort();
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
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cx-search-jump';
        const meta = document.createElement('span');
        meta.className = 'cx-search-meta';
        const name = document.createElement('strong');
        const body = document.createElement('span');
        body.className = 'cx-search-preview';
        const action = document.createElement('span');
        action.className = 'cx-search-go';
        action.textContent = 'Go to message ↗';
        name.textContent = message.username;
        meta.append(name, timestamp(message.created_at));
        highlight(body, message.message, term);
        button.append(meta, body, action);
        button.addEventListener('click', () => showTimeline(message.id, 'around', button));
        item.append(button);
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
