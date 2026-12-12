import test from 'node:test';
import assert from 'node:assert';
import express from 'express';
import utilsRouter from './utils.js';
import type { AddressInfo } from 'node:net';

test('POST /api/utils/format-text integration', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/utils', utilsRouter);

  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}/api/utils/format-text`;

  try {
    const input =
      'They went into Gladrags Wizardwear to buy a present forDobby, where they had fun selecting all the most lurid socksthey could find, including a pair patterned with flashing goldand silver stars, and another that screamed loudly when theybecame too smelly.';
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: input }),
    });

    assert.strictEqual(res.status, 200);
    const data = (await res.json()) as any;

    assert.strictEqual(data.hasChanges, true);
    assert.ok(data.changeCount >= 4);
    assert.strictEqual(
      data.formatted,
      'They went into Gladrags Wizardwear to buy a present for Dobby, where they had fun selecting all the most lurid socks they could find, including a pair patterned with flashing gold and silver stars, and another that screamed loudly when they became too smelly.'
    );

    // Test clean input
    const cleanRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'This is clean text.' }),
    });
    assert.strictEqual(cleanRes.status, 200);
    const cleanData = (await cleanRes.json()) as any;
    assert.strictEqual(cleanData.hasChanges, false);
    assert.strictEqual(cleanData.changeCount, 0);

    // Test past participle preservation (e.g. panted must NOT become "pant ed")
    const pantedRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'He panted and gulped as the door creaked.' }),
    });
    assert.strictEqual(pantedRes.status, 200);
    const pantedData = (await pantedRes.json()) as any;
    assert.strictEqual(pantedData.formatted, 'He panted and gulped as the door creaked.');
    assert.strictEqual(pantedData.hasChanges, false);
    assert.strictEqual(pantedData.changeCount, 0);

    // Test invalid body
    const badRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.strictEqual(badRes.status, 400);
  } finally {
    server.close();
  }
});
