// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { wirePasswordReset } from '../fe-artifacts/assets/js/passwordRecovery.js';

beforeEach(() => {
  document.body.innerHTML = '<p id="resetStatus"></p><form id="resetForm" hidden><input name="password"><button>Reset</button></form>';
  history.replaceState(null, '', '/reset-password.html');
});

it('does not accept an ordinary session as a recovery link', async () => {
  history.replaceState(null, '', '/reset-password.html#type=signup&access_token=a&refresh_token=r');
  const openPasswordRecovery = vi.fn();
  await wirePasswordReset({ openPasswordRecovery });
  expect(openPasswordRecovery).not.toHaveBeenCalled();
  expect(document.querySelector('form').hidden).toBe(true);
  expect(location.hash).toBe('');
});

it('clears the recovery fragment and saves the password through the recovery session', async () => {
  history.replaceState(null, '', '/reset-password.html#type=recovery&access_token=a&refresh_token=r');
  const save = vi.fn(async () => {});
  const openPasswordRecovery = vi.fn(async () => save);
  await wirePasswordReset({ openPasswordRecovery });
  expect(openPasswordRecovery).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
  expect(location.hash).toBe('');
  const form = document.querySelector('form');
  expect(form.hidden).toBe(false);
  form.elements.password.value = 'new-password';
  form.requestSubmit();
  await vi.waitFor(() => expect(form.hidden).toBe(true));
  expect(save).toHaveBeenCalledWith('new-password');
  expect(document.getElementById('resetStatus').textContent).toMatch(/Password updated/);
});
