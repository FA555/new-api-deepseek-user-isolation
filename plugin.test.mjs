import test from 'node:test';
import assert from 'node:assert/strict';
import { outbound, egress } from './plugin.js';

const ctx = { user: { id: 23 }, config: { prefix: 'lab_' }, format: 'openai' };
const chat = { model: 'deepseek-v4-pro', messages: [{ role: 'user', content: 'Hi' }], stream: true };

function check(context, body, expected) {
  const before = structuredClone(body);
  const result = outbound(context, { body });
  assert.deepEqual(body, before);
  assert.deepEqual(result, {
    action: 'continue', effects: [{ type: 'json.patch', ops: [{ op: 'add', ...expected }] }],
  });
}

for (const format of ['openai', 'claude']) {
  const context = { ...ctx, format };
  const payload = user_id => format === 'claude'
    ? { ...chat, metadata: { trace: 'keep', user_id } }
    : { ...chat, user_id };
  const path = format === 'claude' ? '/metadata/user_id' : '/user_id';

  test(`${format}: overwrite spoofed IDs without touching sibling fields`, () => {
    check(context, payload('forged'), { path, value: 'lab_23' });
    const correct = payload('lab_23');
    assert.deepEqual(outbound(context, { body: correct }), { action: 'continue' });
    assert.equal(egress(context, { body: correct }).action, 'continue');
    for (const body of [chat, payload('changed'), payload(23)]) {
      assert.equal(egress(context, { body }).code, 'identity_mismatch');
    }
  });

  test(`${format}: tokens and retries share identity; different users do not`, () => {
    for (const attempt of [0, 1]) {
      check({ ...context, attempt, token: { id: 100 + attempt } }, payload('client'), { path, value: 'lab_23' });
    }
    check({ ...context, user: { id: 24 } }, payload('lab_23'), { path, value: 'lab_24' });
  });

  test(`${format}: no fallback to client identity or token`, () => {
    for (const id of [undefined, 0, -1, 1.5, '23', 2 ** 53]) {
      const invalid = { ...context, user: id === undefined ? undefined : { id }, token: { id: 23 } };
      for (const hook of [outbound, egress]) {
        assert.equal(hook(invalid, { body: payload('lab_23') }).code, 'missing_user');
      }
    }
  });
}

test('OpenAI: missing ID, custom prefix and converted client request', () => {
  check({ ...ctx, path: '/v1/responses', config: { prefix: 'team-A_' } }, chat,
    { path: '/user_id', value: 'team-A_23' });
  for (const prefix of ['', 'x'.repeat(65), 'bad space']) {
    assert.equal(outbound({ ...ctx, config: { prefix } }, { body: chat }).code, 'invalid_prefix');
  }
});

test('Claude: create missing metadata, preserve existing object and reject malformed containers', () => {
  const context = { ...ctx, format: 'claude' };
  for (const body of [chat, { ...chat, metadata: null }]) {
    check(context, body, { path: '/metadata', value: { user_id: 'lab_23' } });
  }
  check(context, { ...chat, metadata: { trace: 'keep' } }, { path: '/metadata/user_id', value: 'lab_23' });
  for (const metadata of ['x', [], 0, false]) {
    for (const hook of [outbound, egress]) {
      assert.equal(hook(context, { body: { ...chat, metadata } }).code, 'invalid_identity_container');
    }
  }
});

test('unrelated protocols pass untouched', () => {
  for (const hook of [outbound, egress]) {
    assert.deepEqual(hook({ format: 'embedding' }, { body: chat }), { action: 'continue' });
  }
});
