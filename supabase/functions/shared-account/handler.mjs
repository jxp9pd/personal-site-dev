const invalid = { error: 'Invalid login credentials' };
const accepted = { accepted: true };
const allowedOrigins = new Set([
  'https://jpentakalos.com',
  'http://127.0.0.1:8000',
  'http://localhost:8000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

function isPlaceholder(email) {
  const domain = email.split('@').at(-1).toLowerCase();
  return /(?:^|\.)example(?:\.(?:com|net|org))?$|\.(?:invalid|test|localhost)$/.test(domain);
}

export function createHandler({ lookup, signIn, recover, defer }) {
  return async request => {
    const origin = request.headers.get('Origin');
    const headers = {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    };
    if (origin && allowedOrigins.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (body, status = 200) => Response.json(body, { headers, status });
    if (origin && !allowedOrigins.has(origin)) return reply({}, 403);
    if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 });
    if (request.method !== 'POST') return reply({}, 405);

    let body;
    try {
      body = await request.json();
    } catch {
      return reply({}, 400);
    }
    const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : '';
    if (body?.action === 'recover') {
      if (identifier && identifier.length <= 320) {
        defer((async () => {
          const recipients = new Map();
          if (identifier.includes('@') && !isPlaceholder(identifier)) {
            recipients.set(identifier.toLowerCase(), identifier);
          }
          try {
            const email = await lookup(identifier);
            if (email && !isPlaceholder(email)) recipients.set(email.toLowerCase(), email);
          } catch {
            console.error('Account recovery lookup failed');
          }
          for (const email of recipients.values()) {
            try {
              await recover(email);
            } catch {
              console.error('Account recovery request failed');
            }
          }
        })());
      }
      return reply(accepted, 202);
    }
    if (body?.action !== 'sign-in') return reply({}, 400);
    const { password } = body;
    if (!identifier || identifier.length > 320 || typeof password !== 'string' || !password || password.length > 1024) {
      return reply(invalid, 401);
    }
    try {
      const email = await lookup(identifier);
      if (!email) return reply(invalid, 401);
      const result = await signIn(email, password);
      if (result.status === 429) return reply({ error: 'Too many attempts. Please try again later.' }, 429);
      if (result.status >= 500) return reply({}, 503);
      if (!result.session) return reply(invalid, 401);
      const { access_token, refresh_token } = result.session;
      return reply({ access_token, refresh_token });
    } catch {
      return reply({}, 503);
    }
  };
}
