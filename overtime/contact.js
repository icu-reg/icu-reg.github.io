/* Where feedback and requests to add a hospital are sent, and the feedback questions, for both sections of the app.
   Uses the page's own sheet (#sheet). Nothing is sent from here: it ends in the person's own email app. */
window.CONTACT = { email: 'victorianclaimsapp@gmail.com' };
(() => {
  'use strict';
  const C = window.CONTACT, $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // The buttons for the Settings page.
  C.feedbackCard = () => `<h2 class="section-title">Feedback</h2>
      <div class="card">
        <button type="button" class="btn soft" data-fb="bug">Report a bug</button>
        <button type="button" class="btn soft" data-fb="change">Request a change</button>
      </div>`;

  let f = null; // { kind, step, device, other, text }
  const subject = () => `Vic Claims – ${f.kind === 'bug' ? 'bug report' : 'change request'}`;
  const device = () => (f.device === 'Other' ? f.other.trim() : f.device);
  const body = () => (f.kind === 'bug' ? `Bug report for Vic Claims\n\nUsed on: ${device()}\n\nWhat went wrong:\n${f.text.trim()}\n`
    : `Change request for Vic Claims\n\n${f.text.trim()}\n`);

  function draw() {
    const dlg = $('#sheet');
    $('#sheet-title').textContent = f.kind === 'bug' ? 'Report a bug' : 'Request a change';
    $('#sheet-save').style.visibility = 'hidden';
    const back = '<button type="button" class="link" data-fb="back">‹ Back</button>';
    let html;
    if (f.step === 'device') {
      html = `<h3 class="wiz-q">What did you use it on?</h3>
        <div class="choices">${['iPhone', 'Android', 'Other'].map((d) => `<button type="button" class="choice row-choice${d === 'Other' ? ' manual' : ''}" data-fb="device" data-device="${d}"><b>${d}</b>${d === 'Other' ? '<span>Type it in</span>' : ''}</button>`).join('')}</div>`;
    } else if (f.step === 'other') {
      html = `<h3 class="wiz-q">What did you use it on?</h3>
        <input class="big-input" id="fb-other" value="${esc(f.other)}" maxlength="60" autocomplete="off" placeholder="e.g. iPad, work computer" aria-label="What did you use it on?">
        <p class="note" id="fb-need" style="margin-bottom:12px" hidden>Type what you used it on.</p>
        <button type="button" class="btn primary huge" data-fb="other-next" style="margin-top:14px">Next</button>${back}`;
    } else if (f.step === 'text') {
      html = `<h3 class="wiz-q">${f.kind === 'bug' ? 'What went wrong?' : 'What would you like changed?'}</h3>
        <label class="field"><span>Please leave out patient details</span>
          <textarea id="fb-text" rows="6" aria-label="${f.kind === 'bug' ? 'What went wrong?' : 'What would you like changed?'}">${esc(f.text)}</textarea></label>
        <p class="note" id="fb-need" style="margin-bottom:12px" hidden>${f.kind === 'bug' ? 'Describe what went wrong first.' : 'Describe the change first.'}</p>
        <button type="button" class="btn primary huge" data-fb="send">Send now</button>${f.kind === 'bug' ? back : ''}`;
    } else {
      html = `<ol class="send-steps">
          <li class="addr-step"><span class="n">1</span><div><b>Copy the email address</b></div>
            <button type="button" class="btn soft" data-fb="copy">Copy</button><span class="addr">${esc(C.email)}</span></li>
          <li><span class="n">2</span><div><b>Open email</b></div><button type="button" class="btn primary" data-fb="open">Open</button></li>
          <li><span class="n">3</span><div><b>Paste the address into “To”</b></div></li>
          <li><span class="n">4</span><div><b>Send</b></div></li>
        </ol>
        <button type="button" class="btn outline" data-act="sheet-cancel">Done</button>${back}`;
    }
    $('#sheet-body').innerHTML = html;
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    $('#sheet-body').scrollTop = 0;
    const box = $('#fb-other') || $('#fb-text');
    if (box) box.focus();
  }
  const copy = () => { try { navigator.clipboard.writeText(C.email).catch(() => {}); return true; } catch { return false; } };
  function email() {
    location.href = `mailto:?subject=${encodeURIComponent(subject())}&body=${encodeURIComponent(body())}`;
  }
  // Keep what's been typed, or point out that it's missing.
  function keep(id, key) {
    const el = $(id);
    if (el) f[key] = el.value;
    if (f[key].trim()) return true;
    $('#fb-need').hidden = false; el.focus();
    return false;
  }
  const actions = {
    bug() { f = { kind: 'bug', step: 'device', device: '', other: '', text: '' }; draw(); },
    change() { f = { kind: 'change', step: 'text', device: '', other: '', text: '' }; draw(); },
    device(el) { f.device = el.dataset.device; f.step = f.device === 'Other' ? 'other' : 'text'; draw(); },
    'other-next'() { if (keep('#fb-other', 'other')) { f.step = 'text'; draw(); } },
    send() { if (keep('#fb-text', 'text')) { f.step = 'send'; draw(); } },
    back() {
      if ($('#fb-text')) f.text = $('#fb-text').value;
      f.step = f.step === 'send' ? 'text' : f.step === 'text' && f.device === 'Other' ? 'other' : 'device';
      draw();
    },
    copy(el) { if (copy()) { el.textContent = 'Copied'; el.classList.add('copied'); } },
    // As for claim forms: the address is copied again, then the share sheet offers their email app.
    open() {
      copy();
      if (!navigator.share) { email(); return; }
      navigator.share({ title: subject(), text: body() }).catch((e) => { if (e && e.name !== 'AbortError') email(); });
    },
  };
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-fb]');
    if (el && actions[el.dataset.fb]) actions[el.dataset.fb](el);
  });
})();
