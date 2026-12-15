// End-to-end check of a running API against a seeded database (used by CI; also handy locally).
//
//   API_URL=http://localhost:4000 DEMO_PASSWORD=... node scripts/smoke-api.mjs
//
// Checks: docs are public, invoices need a token, the demo owner can sign in and sees exactly the seeded
// invoices, a newly registered business sees none of them, refresh tokens rotate and reuse is refused.
const base = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const demoPassword = process.env.DEMO_PASSWORD;
if (!demoPassword) throw new Error('Set DEMO_PASSWORD to the password the demo data was seeded with.');

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

function expect(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`,
  );
  if (!ok) process.exitCode = 1;
}

const docs = await call('GET', '/docs-json');
expect('OpenAPI docs are public', docs.status, 200);
expect('invoices need a token', (await call('GET', '/api/invoices/summary')).status, 401);

const demo = await call('POST', '/api/auth/login', {
  body: { email: 'owner@printnsign.example', password: demoPassword },
});
expect('demo owner signs in', demo.status, 200);
const demoToken = demo.body?.tokens?.accessToken;
const summary = await call('GET', '/api/invoices/summary', { token: demoToken });
expect('demo owner sees the seeded invoices', summary.body?.counts, {
  draft: 1,
  cancelled: 0,
  paid: 1,
  partially_paid: 2,
  due: 2,
  overdue: 1,
});
expect(
  'wrong password is refused',
  (
    await call('POST', '/api/auth/login', {
      body: { email: 'owner@printnsign.example', password: 'wrong-password-1' },
    })
  ).status,
  401,
);

const email = `smoke-${Date.now()}@example.com`;
const other = await call('POST', '/api/auth/register', {
  body: {
    businessName: 'Smoke Test Shop (demo)',
    stateCode: '07',
    name: 'Smoke Test',
    email,
    password: 'smoke-test-2026',
  },
});
expect('a new business registers', other.status, 201);
expect(
  'registering the same email again is refused',
  (
    await call('POST', '/api/auth/register', {
      body: { businessName: 'Copy (demo)', stateCode: '07', name: 'Copy', email, password: 'smoke-test-2026' },
    })
  ).status,
  409,
);
const otherToken = other.body?.tokens?.accessToken;
const otherInvoices = await call('GET', '/api/invoices', { token: otherToken });
expect('the new business sees none of the demo invoices', otherInvoices.body?.length, 0);
expect(
  'the new business profile',
  (await call('GET', '/api/business', { token: otherToken })).body?.name,
  'Smoke Test Shop (demo)',
);

const firstRefresh = other.body?.tokens?.refreshToken;
const rotated = await call('POST', '/api/auth/refresh', { body: { refreshToken: firstRefresh } });
expect('a refresh token gives a new pair', rotated.status, 200);
expect(
  'a used refresh token is refused',
  (await call('POST', '/api/auth/refresh', { body: { refreshToken: firstRefresh } })).status,
  401,
);
expect(
  'reuse revokes the newer token too',
  (
    await call('POST', '/api/auth/refresh', {
      body: { refreshToken: rotated.body?.refreshToken },
    })
  ).status,
  401,
);

expect(
  'a viewer cannot change the business',
  await (async () => {
    const added = await call('POST', '/api/users', {
      token: demoToken,
      body: { name: 'Smoke Viewer', email: `viewer-${email}`, password: 'smoke-test-2026', role: 'viewer' },
    });
    if (added.status !== 201) return `add user: ${added.status}`;
    const viewer = await call('POST', '/api/auth/login', {
      body: { email: `viewer-${email}`, password: 'smoke-test-2026' },
    });
    return (await call('PATCH', '/api/business', { token: viewer.body?.tokens?.accessToken, body: { name: 'x' } }))
      .status;
  })(),
  403,
);

const logout = await call('POST', '/api/auth/logout', { body: { refreshToken: demo.body?.tokens?.refreshToken } });
expect('logout', logout.status, 204);
expect(
  'a signed-out refresh token is refused',
  (
    await call('POST', '/api/auth/refresh', {
      body: { refreshToken: demo.body?.tokens?.refreshToken },
    })
  ).status,
  401,
);
