import { describe, expect, it, vi } from 'vitest';
import { createHandler } from '../supabase/functions/shared-account/handler.mjs';

function setup() {
  const lookup = vi.fn(async name => ({
    member: 'member@domain.com',
    placeholder: 'test@example.com',
    'member@handle': 'linked@domain.com',
    'shared@domain.com': 'other@domain.com',
    'MEMBER@domain.com': 'member@domain.com',
  })[name] ?? null);
  const signIn = vi.fn(async email => ({
    status: email === 'member@domain.com' ? 200 : 400,
    session: email === 'member@domain.com'
      ? { access_token: 'access', refresh_token: 'refresh', user: { email } } : null,
  }));
  const recover = vi.fn(async () => {});
  const pending = [];
  const handler = createHandler({ lookup, signIn, recover, defer: promise => pending.push(promise) });
  const send = body => handler(new Request('https://test.invalid', {
    method: 'POST',
    headers: { Origin: 'https://jpentakalos.com' },
    body: JSON.stringify(body),
  }));
  return { handler, send, lookup, signIn, recover, pending };
}

describe('shared account function', () => {
  it.each([
    'https://jpentakalos.com',
    'http://127.0.0.1:8000',
    'http://localhost:8000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ])('allows CORS preflight from %s', async origin => {
    const { handler } = setup();
    const response = await handler(new Request('https://test.invalid', { method: 'OPTIONS', headers: { Origin: origin } }));
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
  });

  it('rejects other origins', async () => {
    const { handler } = setup();
    const response = await handler(new Request('https://test.invalid', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:8888' },
    }));
    expect(response.status).toBe(403);
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
  });

  it('signs in by username without including the resolved email in the response body', async () => {
    const { send, signIn } = setup();
    const response = await send({ action: 'sign-in', identifier: ' member ', password: 'pass' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ access_token: 'access', refresh_token: 'refresh' });
    expect(signIn).toHaveBeenCalledWith('member@domain.com', 'pass');
  });

  it('returns a generic failure without using the Auth rate limit for an unknown username', async () => {
    const { send, signIn } = setup();
    const response = await send({ action: 'sign-in', identifier: 'unknown', password: 'pass' });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Invalid login credentials' });
    expect(signIn).not.toHaveBeenCalled();
  });

  it('returns the same recovery response for emails, usernames, placeholders, and missing accounts', async () => {
    const { send, recover, pending } = setup();
    for (const identifier of ['member', 'member@handle', 'email@domain.com', 'placeholder', 'unknown']) {
      const response = await send({ action: 'recover', identifier });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ accepted: true });
    }
    await Promise.all(pending);
    expect(recover.mock.calls).toHaveLength(4);
    expect(recover.mock.calls).toEqual(expect.arrayContaining([
      ['member@domain.com'], ['member@handle'], ['linked@domain.com'], ['email@domain.com'],
    ]));
  });

  it('recovers both accounts when an email is another account’s username', async () => {
    const { send, recover, pending } = setup();
    const response = await send({ action: 'recover', identifier: 'shared@domain.com' });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: true });
    await Promise.all(pending);
    expect(recover.mock.calls).toEqual([['shared@domain.com'], ['other@domain.com']]);
  });

  it('only recovers once when the email and username resolve to the same inbox', async () => {
    const { send, recover, pending } = setup();
    await send({ action: 'recover', identifier: 'MEMBER@domain.com' });
    await Promise.all(pending);
    expect(recover.mock.calls).toEqual([['member@domain.com']]);
  });
});
