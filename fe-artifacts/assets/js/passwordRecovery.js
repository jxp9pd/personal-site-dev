export async function wirePasswordReset({ openPasswordRecovery }) {
  const params = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const form = document.getElementById('resetForm');
  const status = document.getElementById('resetStatus');
  const button = form.querySelector('button');
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  const invalid = 'This reset link is missing, invalid, or expired. Request a new one from the sign-in form.';
  if (params.get('type') !== 'recovery' || !access_token || !refresh_token) {
    status.textContent = invalid;
    return;
  }
  let save;
  try {
    save = await openPasswordRecovery({ access_token, refresh_token });
  } catch {
    status.textContent = invalid;
    return;
  }
  status.textContent = 'Choose a new password for your account.';
  form.hidden = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    try {
      await save(String(new FormData(form).get('password')));
      form.reset();
      form.hidden = true;
      status.textContent = 'Password updated. You can sign in with your new password.';
    } catch {
      status.textContent = 'Could not reset your password. Try a different password or request a new link.';
    } finally {
      button.disabled = false;
    }
  });
}
