import {
  buildAccountDataPayload,
  computeExpected,
  parseInvalidAccountData,
  parseReplaceResult,
  runMoveToCloud,
  type CloudSnapshot,
  type InvalidReport,
  type LocalReminder,
  type LocalSnapshot,
  type MoveToCloudDeps,
  type ReplaceResult,
} from './moveToCloud';

const EXPECTED = { reminderCount: 0, groupCount: 0, latestReminderUpdatedAt: null };

function reminder(over: Partial<LocalReminder> = {}): LocalReminder {
  return {
    id: 'r1', title: 'T', content: 'C', enabled: true, scheduleType: 'one_time',
    oneTimeAt: '2026-12-01T00:00:00.000Z', autoCloseEnabled: false, autoCloseSeconds: 10,
    snoozeDefaultSeconds: 300, endAt: null, maxOccurrences: null, fireCount: 2,
    groupId: null, recurrenceRules: [], ...over,
  };
}

function snapshot(over: Partial<LocalSnapshot> = {}): LocalSnapshot {
  return {
    reminders: [reminder()],
    groups: [{ id: 'g1', name: 'G1' }, { id: 'g2', name: 'G2' }],
    displaySetting: {
      size: 'm', theme: 'dark', corner: 'br', showContent: true, targetScreenId: 'scr',
      mascotMode: 'on', mascotIcon: 'cat',
    },
    ...over,
  };
}

describe('computeExpected', () => {
  it('空雲端', () => {
    expect(computeExpected({ reminders: [], groups: [] }))
      .toEqual({ reminderCount: 0, groupCount: 0, latestReminderUpdatedAt: null });
  });
  it('取數量與最新的 updatedAt', () => {
    expect(computeExpected({
      reminders: [{ updatedAt: '2026-11-20T08:00:00.000Z' }, { updatedAt: '2026-11-21T01:00:00.000Z' }],
      groups: [{}],
    })).toEqual({ reminderCount: 2, groupCount: 1, latestReminderUpdatedAt: '2026-11-21T01:00:00.000Z' });
  });
});

describe('buildAccountDataPayload', () => {
  it('群組 key = 本機 id，順序保留', () => {
    const p = buildAccountDataPayload(snapshot(), EXPECTED, 'Asia/Taipei');
    expect(p.groups).toEqual([{ key: 'g1', name: 'G1' }, { key: 'g2', name: 'G2' }]);
  });

  it('提醒帶 groupKey、fireCount，不帶 id / groupId / createdAt / updatedAt / sortOrder', () => {
    const p = buildAccountDataPayload(snapshot({ reminders: [reminder({ groupId: 'g2' })] }), EXPECTED, 'UTC');
    expect(p.reminders[0]).toEqual({
      title: 'T', content: 'C', enabled: true, scheduleType: 'one_time',
      oneTimeAt: '2026-12-01T00:00:00.000Z', autoCloseEnabled: false, autoCloseSeconds: 10,
      snoozeDefaultSeconds: 300, recurrenceRules: [], groupKey: 'g2', fireCount: 2,
    });
  });

  it('groupId 指向不存在的本機群組 → groupKey 為 null', () => {
    const p = buildAccountDataPayload(snapshot({ reminders: [reminder({ groupId: 'gone' })] }), EXPECTED, 'UTC');
    expect(p.reminders[0].groupKey).toBeNull();
  });

  it('規則的 null 欄位省略、不帶 id / reminderId；weekDays 照帶', () => {
    const r = reminder({
      scheduleType: 'recurring', oneTimeAt: null,
      recurrenceRules: [{
        ruleMode: 'weekly_day', monthDay: null, weekDays: [1, 3], timeOfDay: '09:00',
        intervalMinutes: null, activeFrom: null, activeUntil: null,
      }],
    });
    const p = buildAccountDataPayload(snapshot({ reminders: [r] }), EXPECTED, 'UTC');
    expect(p.reminders[0].recurrenceRules).toEqual([
      { ruleMode: 'weekly_day', weekDays: [1, 3], timeOfDay: '09:00' },
    ]);
  });

  it('oneTimeAt / endAt / maxOccurrences 為 null 時省略', () => {
    const p = buildAccountDataPayload(snapshot({ reminders: [reminder({ oneTimeAt: null })] }), EXPECTED, 'UTC');
    expect(p.reminders[0]).not.toHaveProperty('oneTimeAt');
    expect(p.reminders[0]).not.toHaveProperty('endAt');
    expect(p.reminders[0]).not.toHaveProperty('maxOccurrences');
    const q = buildAccountDataPayload(
      snapshot({ reminders: [reminder({ endAt: '2027-01-01T00:00:00.000Z', maxOccurrences: 5 })] }), EXPECTED, 'UTC');
    expect(q.reminders[0]).toMatchObject({ endAt: '2027-01-01T00:00:00.000Z', maxOccurrences: 5 });
  });

  it('本機真實 JSON 多出的欄位（group / sortOrder / createdAt / updatedAt / 規則 id）不會進 payload', () => {
    const real = {
      ...reminder({
        recurrenceRules: [{
          ruleMode: 'daily_time', monthDay: null, weekDays: [], timeOfDay: '08:00',
          intervalMinutes: null, activeFrom: null, activeUntil: null,
          id: 'rule1', reminderId: 'r1',
        } as unknown as LocalReminder['recurrenceRules'][number]],
      }),
      group: { id: 'g1', name: 'G1' }, sortOrder: 3,
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
    } as unknown as LocalReminder;
    const p = buildAccountDataPayload(snapshot({ reminders: [real] }), EXPECTED, 'UTC');
    const json = JSON.stringify(p.reminders);
    for (const k of ['"group"', '"sortOrder"', '"createdAt"', '"updatedAt"', '"id"', '"reminderId"', '"groupId"']) {
      expect(json).not.toContain(k);
    }
    expect(Object.keys(p.reminders[0]).sort()).toEqual([
      'autoCloseEnabled', 'autoCloseSeconds', 'content', 'enabled', 'fireCount', 'groupKey',
      'oneTimeAt', 'recurrenceRules', 'scheduleType', 'snoozeDefaultSeconds', 'title',
    ]);
  });

  it('displaySetting 為 null → payload 沒有 displaySetting；targetScreenId null 或空字串 → 省略', () => {
    const none = buildAccountDataPayload(snapshot({ displaySetting: null }), EXPECTED, 'UTC');
    expect(none).not.toHaveProperty('displaySetting');
    const ds = snapshot().displaySetting!;
    for (const empty of [null, '']) {
      const p = buildAccountDataPayload(snapshot({ displaySetting: { ...ds, targetScreenId: empty } }), EXPECTED, 'UTC');
      expect(p.displaySetting).toEqual({
        size: 'm', theme: 'dark', corner: 'br', showContent: true, mascotMode: 'on', mascotIcon: 'cat',
      });
    }
    const withScreen = buildAccountDataPayload(snapshot(), EXPECTED, 'UTC');
    expect(withScreen.displaySetting).toHaveProperty('targetScreenId', 'scr');
  });

  it('displaySetting 只挑指定欄位', () => {
    const ds = { ...snapshot().displaySetting!, id: 'x', updatedAt: 'y' } as unknown as LocalSnapshot['displaySetting'];
    const p = buildAccountDataPayload(snapshot({ displaySetting: ds }), EXPECTED, 'UTC');
    expect(Object.keys(p.displaySetting!).sort()).toEqual(
      ['corner', 'mascotIcon', 'mascotMode', 'showContent', 'size', 'targetScreenId', 'theme']);
  });

  it('帶入 timezone 與 expected', () => {
    const exp = { reminderCount: 1, groupCount: 2, latestReminderUpdatedAt: 'x' };
    const p = buildAccountDataPayload(snapshot(), exp, 'Asia/Taipei');
    expect(p.timezone).toBe('Asia/Taipei');
    expect(p.expected).toEqual(exp);
  });
});

describe('parseInvalidAccountData', () => {
  const body = {
    code: 'INVALID_ACCOUNT_DATA', message: 'm',
    errors: [{ index: 0, title: 'T', messages: ['bad'] }], limitErrors: ['too many'],
  };
  it('400 + INVALID_ACCOUNT_DATA → 報告', () => {
    expect(parseInvalidAccountData(400, body)).toEqual({ errors: body.errors, limitErrors: body.limitErrors });
  });
  it('其他 status 或 code → null', () => {
    expect(parseInvalidAccountData(409, body)).toBeNull();
    expect(parseInvalidAccountData(400, { ...body, code: 'OTHER' })).toBeNull();
    expect(parseInvalidAccountData(400, null)).toBeNull();
    expect(parseInvalidAccountData(400, 'x')).toBeNull();
  });
});

describe('parseReplaceResult', () => {
  const payload = {
    groups: [{ key: 'a', name: 'A' }],
    reminders: [{}, {}],
    timezone: 'UTC',
    expected: EXPECTED,
  } as never;
  const good = { groups: 1, reminders: 2, displaySetting: true, timezone: 'UTC' };

  it('合法回應回傳結果', () => {
    expect(parseReplaceResult(good, payload)).toEqual(good);
  });
  it('null、字串、缺欄位回 null', () => {
    expect(parseReplaceResult(null, payload)).toBeNull();
    expect(parseReplaceResult('<html>', payload)).toBeNull();
    expect(parseReplaceResult({ groups: 1, reminders: 2 }, payload)).toBeNull();
  });
  it('筆數不符回 null', () => {
    expect(parseReplaceResult({ ...good, reminders: 3 }, payload)).toBeNull();
    expect(parseReplaceResult({ ...good, groups: 0 }, payload)).toBeNull();
  });
});

describe('runMoveToCloud', () => {
  const ctx = { email: 'a@b.com', accountTimeZone: 'UTC', localTimeZone: 'Asia/Taipei' };
  const result: ReplaceResult = { groups: 2, reminders: 1, displaySetting: true, timezone: 'Asia/Taipei' };
  const cloud: CloudSnapshot = { reminders: [{ updatedAt: '2026-11-21T01:00:00.000Z' }], groups: [{}, {}, {}] };
  const invalid: InvalidReport = { errors: [{ index: 0, title: 'T', messages: ['bad'] }], limitErrors: [] };

  let calls: string[];
  function makeDeps(over: Partial<MoveToCloudDeps> = {}): MoveToCloudDeps {
    const rec = <T>(name: string, v: T) => jest.fn(async () => { calls.push(name); return v; });
    return {
      readLocal: rec('readLocal', snapshot()),
      fetchCloud: rec('fetchCloud', cloud),
      validate: rec('validate', { ok: true as const }),
      confirmWarning: rec('confirmWarning', true),
      replace: rec('replace', { ok: true as const, result }),
      archiveLocal: rec('archiveLocal', 'backup.db'),
      showInvalid: jest.fn(() => { calls.push('showInvalid'); }),
      onCloudChanged: jest.fn(() => { calls.push('onCloudChanged'); }),
      ...over,
    } as MoveToCloudDeps;
  }
  beforeEach(() => { calls = []; });

  it('雲端快照的帳號時區優先於 ctx，409 重試也一樣', async () => {
    const deps = makeDeps({
      fetchCloud: jest
        .fn()
        .mockResolvedValueOnce({ ...cloud, accountTimeZone: 'Europe/Paris' })
        .mockResolvedValueOnce({ ...cloud, accountTimeZone: 'Asia/Tokyo' }),
      replace: jest
        .fn()
        .mockResolvedValueOnce({ ok: false, conflict: true })
        .mockResolvedValueOnce({ ok: true, result }),
    });
    await runMoveToCloud(deps, ctx);
    const calls2 = (deps.confirmWarning as jest.Mock).mock.calls;
    expect(calls2[0][0].accountTimeZone).toBe('Europe/Paris');
    expect(calls2[1][0].accountTimeZone).toBe('Asia/Tokyo');
  });

  it('成功：讀取 → validate → confirmWarning → replace → archiveLocal，回 done', async () => {
    const out = await runMoveToCloud(makeDeps(), ctx);
    expect(out).toEqual({ kind: 'done', result, backupFile: 'backup.db' });
    expect(calls.filter((c) => c !== 'readLocal' && c !== 'fetchCloud'))
      .toEqual(['validate', 'confirmWarning', 'replace', 'archiveLocal']);
    expect(calls.slice(0, 2).sort()).toEqual(['fetchCloud', 'readLocal']);
  });

  it('archiveLocal 只在 replace 回 ok 之後才被呼叫', async () => {
    const deps = makeDeps({
      replace: jest.fn(async () => { calls.push('replace'); return { ok: false as const, conflict: false as const, message: 'boom' }; }),
    });
    await runMoveToCloud(deps, ctx);
    expect(deps.archiveLocal).not.toHaveBeenCalled();
    calls = [];
    await runMoveToCloud(makeDeps(), ctx);
    expect(calls.indexOf('archiveLocal')).toBeGreaterThan(calls.indexOf('replace'));
  });

  it('fetchCloud reject → failed(read)，沒有後續動作', async () => {
    const deps = makeDeps({ fetchCloud: jest.fn(async () => { throw new Error('net'); }) });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'failed', stage: 'read', message: 'net' });
    expect(deps.confirmWarning).not.toHaveBeenCalled();
    expect(deps.replace).not.toHaveBeenCalled();
    expect(deps.archiveLocal).not.toHaveBeenCalled();
  });

  it('readLocal reject → failed(read)', async () => {
    const deps = makeDeps({ readLocal: jest.fn(async () => { throw new Error('db'); }) });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'failed', stage: 'read', message: 'db' });
  });

  it('validate reject → failed(validate)', async () => {
    const deps = makeDeps({ validate: jest.fn(async () => { throw new Error('offline'); }) });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'failed', stage: 'validate', message: 'offline' });
    expect(deps.confirmWarning).not.toHaveBeenCalled();
  });

  it('validate 回 invalid → showInvalid、回 invalid、沒有 confirmWarning', async () => {
    const deps = makeDeps({ validate: jest.fn(async () => ({ ok: false as const, invalid })) });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'invalid' });
    expect(deps.showInvalid).toHaveBeenCalledWith(invalid);
    expect(deps.confirmWarning).not.toHaveBeenCalled();
    expect(deps.replace).not.toHaveBeenCalled();
  });

  it('使用者取消 → cancelled，沒有 replace', async () => {
    const deps = makeDeps({ confirmWarning: jest.fn(async () => false) });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'cancelled' });
    expect(deps.replace).not.toHaveBeenCalled();
    expect(deps.archiveLocal).not.toHaveBeenCalled();
  });

  it('replace 回 conflict → onCloudChanged、重新 fetchCloud、再 confirmWarning；第二次成功 → done', async () => {
    let n = 0;
    const deps = makeDeps({
      replace: jest.fn(async () => {
        calls.push('replace');
        return n++ === 0 ? { ok: false as const, conflict: true as const } : { ok: true as const, result };
      }),
    });
    expect(await runMoveToCloud(deps, ctx)).toMatchObject({ kind: 'done' });
    expect(calls.filter((c) => c !== 'readLocal')).toEqual([
      'fetchCloud', 'validate', 'confirmWarning', 'replace',
      'onCloudChanged', 'fetchCloud', 'confirmWarning', 'replace', 'archiveLocal',
    ]);
    expect(deps.validate).toHaveBeenCalledTimes(1);
    expect(deps.readLocal).toHaveBeenCalledTimes(1);
  });

  it('連續兩次 conflict 後成功 → confirmWarning 3 次、done，payload 用最新的 expected', async () => {
    let n = 0;
    let fetches = 0;
    const deps = makeDeps({
      fetchCloud: jest.fn(async () => ({ reminders: [], groups: new Array(fetches++).fill({}) })),
      replace: jest.fn(async () => (n++ < 2 ? { ok: false as const, conflict: true as const } : { ok: true as const, result })),
    });
    expect(await runMoveToCloud(deps, ctx)).toMatchObject({ kind: 'done' });
    expect(deps.confirmWarning).toHaveBeenCalledTimes(3);
    const groupCounts = (deps.replace as jest.Mock).mock.calls.map((c) => c[0].expected.groupCount);
    expect(groupCounts).toEqual([0, 1, 2]);
  });

  it('conflict 後使用者取消 → cancelled，沒有再 replace', async () => {
    let confirms = 0;
    const deps = makeDeps({
      confirmWarning: jest.fn(async () => ++confirms < 2),
      replace: jest.fn(async () => ({ ok: false as const, conflict: true as const })),
    });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'cancelled' });
    expect(deps.replace).toHaveBeenCalledTimes(1);
    expect(deps.archiveLocal).not.toHaveBeenCalled();
  });

  it('conflict 後重抓雲端 reject → failed(read)', async () => {
    let f = 0;
    const deps = makeDeps({
      fetchCloud: jest.fn(async () => { if (f++ > 0) throw new Error('net2'); return cloud; }),
      replace: jest.fn(async () => ({ ok: false as const, conflict: true as const })),
    });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'failed', stage: 'read', message: 'net2' });
    expect(deps.archiveLocal).not.toHaveBeenCalled();
  });

  it('replace 失敗（非 conflict）→ failed(replace)，沒有 archiveLocal', async () => {
    const deps = makeDeps({
      replace: jest.fn(async () => ({ ok: false as const, conflict: false as const, message: '伺服器錯誤' })),
    });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'failed', stage: 'replace', message: '伺服器錯誤' });
    expect(deps.archiveLocal).not.toHaveBeenCalled();
  });

  it('replace reject → failed(replace)', async () => {
    const deps = makeDeps({ replace: jest.fn(async () => { throw new Error('timeout'); }) });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'failed', stage: 'replace', message: 'timeout' });
    expect(deps.archiveLocal).not.toHaveBeenCalled();
  });

  it('archiveLocal reject → archive-failed，帶 replace 的 result', async () => {
    const deps = makeDeps({ archiveLocal: jest.fn(async () => { throw new Error('disk'); }) });
    expect(await runMoveToCloud(deps, ctx)).toEqual({ kind: 'archive-failed', result, message: 'disk' });
  });

  it('confirmWarning 的 summary 來自剛讀到的資料，時區來自 ctx', async () => {
    const deps = makeDeps();
    await runMoveToCloud(deps, ctx);
    expect(deps.confirmWarning).toHaveBeenCalledWith({
      email: 'a@b.com', cloudReminders: 1, cloudGroups: 3, localReminders: 1, localGroups: 2,
      accountTimeZone: 'UTC', localTimeZone: 'Asia/Taipei',
    });
  });

  it('payload 的 timezone 用本機時區、expected 來自雲端', async () => {
    const deps = makeDeps();
    await runMoveToCloud(deps, ctx);
    const p = (deps.replace as jest.Mock).mock.calls[0][0];
    expect(p.timezone).toBe('Asia/Taipei');
    expect(p.expected).toEqual({ reminderCount: 1, groupCount: 3, latestReminderUpdatedAt: '2026-11-21T01:00:00.000Z' });
  });

  it('前一次還沒結束又呼叫 → 第二次回 busy；結束後可以再跑；throw 也會釋放', async () => {
    let release!: (v: boolean) => void;
    const gate = new Promise<boolean>((r) => { release = r; });
    const first = runMoveToCloud(makeDeps({ confirmWarning: jest.fn(() => gate) }), ctx);
    expect(await runMoveToCloud(makeDeps(), ctx)).toEqual({ kind: 'busy' });
    release(false);
    expect(await first).toEqual({ kind: 'cancelled' });
    expect(await runMoveToCloud(makeDeps(), ctx)).toMatchObject({ kind: 'done' });

    const throwing = makeDeps({ confirmWarning: jest.fn(() => { throw new Error('ui'); }) });
    await expect(runMoveToCloud(throwing, ctx)).rejects.toThrow('ui');
    expect(await runMoveToCloud(makeDeps(), ctx)).toMatchObject({ kind: 'done' });
  });
});
