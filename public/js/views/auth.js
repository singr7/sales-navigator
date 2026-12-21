import { api, esc, fail, brandMark } from '../core.js';

export function renderAuth(app, { needsSetup, onDone }) {
  app.innerHTML = `
    <div class="auth">
      <div class="auth-art">
        <div class="brand" style="padding:0">${brandMark()}<div class="brand-name">Panacea Bioedge<small>Sales Navigator</small></div></div>
        <div>
          <h1>Plan the week.<br>Own the <em>field</em>.</h1>
          <p>Weekly plans, one-tap check-ins, lead follow-ups, demos and partner goals — in one calm place that keeps you moving.</p>
        </div>
        <div style="color:#7e84ab;font-size:12.5px;position:relative;z-index:1">© ${new Date().getFullYear()} Panacea Bioedge</div>
      </div>
      <div class="auth-form">
        <form novalidate>
          <h2>${needsSetup ? 'Set up your workspace' : 'Welcome back'}</h2>
          <p class="muted" style="margin:0 0 6px">${needsSetup ? 'Create the first account. You’ll be the admin and can add teammates later.' : 'Sign in to continue.'}</p>
          ${needsSetup ? `<div class="field"><label>Your name</label><input class="input" name="name" autocomplete="name" required></div>` : ''}
          <div class="field"><label>Email</label><input class="input" type="email" name="email" autocomplete="username" required autofocus></div>
          <div class="field"><label>Password</label><input class="input" type="password" name="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required minlength="8">${needsSetup ? '<div class="hint">At least 8 characters.</div>' : ''}</div>
          ${needsSetup ? `<div class="field"><label>Admin email for demo invites & recordings</label><input class="input" type="email" name="admin_email" placeholder="Defaults to your email"><div class="hint">Added to every demo invite so Teams recordings stay accessible.</div></div>` : ''}
          <button class="btn lg block" type="submit">${needsSetup ? 'Create workspace' : 'Sign in'}</button>
        </form>
      </div>
    </div>`;
  const form = app.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.classList.add('loading');
    try {
      await api(needsSetup ? '/auth/setup' : '/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      onDone();
    } catch (err) {
      fail(err);
      btn.classList.remove('loading');
    }
  };
}
