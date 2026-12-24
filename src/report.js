// "Report a mistake": visitors who know the campus say what is wrong or outdated, with the spot they are standing on.
// Reports go to an insert-only Supabase table (supabase/campus_reports.sql): the public key below can add rows but
// cannot read, change or delete them.
const URL_ = 'https://xcfcwnheccrbnmvepoah.supabase.co/rest/v1/campus_reports';
const KEY = 'sb_publishable_Suj6RkS-YoRqrTEQ2tepjg_6_MRkx76';

const CSS = `
#rbtn{pointer-events:auto;position:fixed;right:18px;bottom:44px;z-index:15;font:inherit;font-size:13px;color:#1a2a55;background:#ffd98a;border:0;border-radius:22px;padding:10px 18px;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.35)}
#rform{pointer-events:auto;position:fixed;right:18px;bottom:94px;z-index:16;display:none;box-sizing:border-box;width:min(340px,calc(100vw - 36px));padding:16px;border-radius:14px;background:rgba(20,30,58,.95);color:#fff;font-size:13px;box-shadow:0 10px 34px rgba(0,0,0,.45)}
#rform textarea,#rform input{box-sizing:border-box;width:100%;margin-top:8px;font:inherit;padding:9px;border-radius:8px;border:0}
#rform textarea{height:96px;resize:vertical}
#rform button{font:inherit;margin:10px 8px 0 0;border:0;border-radius:18px;padding:8px 16px;cursor:pointer;background:#ffd98a;color:#1a2a55}
#rform button[type=button]{background:transparent;color:#fff;opacity:.75}
#rform small{display:block;margin-top:8px;opacity:.7;min-height:1.2em}`;

export function setupReport(state) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const btn = document.createElement('button'); btn.id = 'rbtn'; btn.textContent = 'Spotted a mistake? (R)';
  const form = document.createElement('form'); form.id = 'rform';
  form.innerHTML = `<b>What is wrong or outdated here?</b>
    <textarea required minlength="3" maxlength="1000" placeholder="e.g. the statues are on the wrong posts"></textarea>
    <input maxlength="80" placeholder="Your name or role (optional)">
    <button type="submit">Send</button><button type="button">Close</button>
    <small>Sent with your spot in the game. Don't include personal details.</small>`;
  document.getElementById('hud').append(btn, form);   // inside the HUD so the title screen and map cover it
  const text = form.querySelector('textarea'), who = form.querySelector('input'), note = form.querySelector('small'), send = form.querySelector('[type=submit]');
  const show = (v) => { form.style.display = v ? 'block' : 'none'; if (v) text.focus(); else document.activeElement?.blur(); };
  btn.onclick = () => show(form.style.display !== 'block');
  form.querySelector('[type=button]').onclick = () => show(false);
  // typing must not walk the player or fire the game's hotkeys (keyup still passes, so no key stays stuck)
  form.addEventListener('keydown', e => { e.stopPropagation(); if (e.code === 'Escape') show(false); });
  addEventListener('keydown', e => {
    if (e.code !== 'KeyR' || e.metaKey || e.ctrlKey || e.altKey || document.activeElement?.tagName === 'INPUT') return;
    if (document.getElementById('title').style.display !== 'none') return;
    e.preventDefault(); show(true);
  });
  form.onsubmit = async (e) => {
    e.preventDefault(); send.disabled = true; note.textContent = 'Sending…';
    const row = {
      message: text.value.trim(), author: who.value.trim() || null, place: document.getElementById('place').textContent.slice(0, 80) || null,
      x: +state.x.toFixed(1), z: +state.z.toFixed(1), yaw: +state.camYaw.toFixed(2),
    };
    try {
      const r = await fetch(URL_, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row) });
      if (!r.ok) throw new Error(r.status);
      text.value = ''; note.textContent = 'Thanks! Your report was sent.';
    } catch (err) { console.warn('report', err); note.textContent = 'Could not send, please try again.'; }
    send.disabled = false;
  };
}
