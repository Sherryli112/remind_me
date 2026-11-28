import { BadRequestException, ConflictException } from '@nestjs/common';
import { AccountDataService } from './account-data.service';
import { AccountDataBodyDto } from './dto/account-data.dto';

type Row = Record<string, any>;

/** 記憶體 fake Prisma：$transaction 丟例外時把所有表還原成進入前的快照。 */
function makeFake() {
  const db = {
    users: [] as Row[],
    groups: [] as Row[],
    reminders: [] as Row[],
    rules: [] as Row[],
    displaySettings: [] as Row[],
  };
  const DISPLAY_DEFAULTS = {
    size: 'medium',
    theme: 'light',
    corner: 'bottom_right',
    showContent: true,
    targetScreenId: null,
    mascotMode: 'system',
    mascotIcon: 'bell_ring',
  };
  const defined = (o: Row) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const ofUser = (where: Row) => (r: Row) => r.userId === where.userId;

  const tx: any = {
    reminder: {
      count: async ({ where }: any) => db.reminders.filter(ofUser(where)).length,
      aggregate: async ({ where }: any) => {
        const times = db.reminders
          .filter(ofUser(where))
          .map((r) => r.updatedAt.getTime());
        return {
          _max: {
            updatedAt: times.length ? new Date(Math.max(...times)) : null,
          },
        };
      },
      findMany: async ({ where }: any) =>
        db.reminders.filter(ofUser(where)).map((r) => ({ id: r.id })),
      deleteMany: async ({ where }: any) => {
        const gone = new Set(db.reminders.filter(ofUser(where)).map((r) => r.id));
        db.reminders = db.reminders.filter((r) => !gone.has(r.id));
        db.rules = db.rules.filter((r) => !gone.has(r.reminderId)); // cascade
        return { count: gone.size };
      },
      createMany: async ({ data }: any) => {
        for (const d of data) {
          if (d.groupId && !db.groups.some((g) => g.id === d.groupId)) {
            throw new Error('FK violation: group');
          }
          db.reminders.push({
            content: '',
            fireCount: 0,
            updatedAt: new Date(),
            ...defined(d),
          });
        }
        return { count: data.length };
      },
    },
    group: {
      count: async ({ where }: any) => db.groups.filter(ofUser(where)).length,
      deleteMany: async ({ where }: any) => {
        const before = db.groups.length;
        db.groups = db.groups.filter((g) => !ofUser(where)(g));
        return { count: before - db.groups.length };
      },
      createMany: async ({ data }: any) => {
        for (const d of data) {
          if (db.groups.some((g) => g.userId === d.userId && g.name === d.name)) {
            throw new Error('unique violation: group name');
          }
          db.groups.push({ ...d });
        }
        return { count: data.length };
      },
    },
    recurrenceRule: {
      createMany: async ({ data }: any) => {
        for (const d of data) db.rules.push({ ...d });
        return { count: data.length };
      },
    },
    displaySetting: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const row = db.displaySettings.find((d) => d.userId === where.userId);
        if (row) Object.assign(row, defined(update));
        else
          db.displaySettings.push({ ...DISPLAY_DEFAULTS, ...defined(create) });
        return {};
      }),
    },
    user: {
      update: async ({ where, data }: any) => {
        const u = db.users.find((x) => x.id === where.id);
        Object.assign(u as Row, data);
        return u;
      },
    },
  };

  const prisma = {
    ...tx,
    $transaction: async (fn: (t: any) => Promise<any>, _opts?: any) => {
      const snap = structuredClone(db);
      try {
        return await fn(tx);
      } catch (e) {
        Object.assign(db, snap);
        throw e;
      }
    },
  };
  return { db, prisma, tx };
}

const A = 'userA';
const B = 'userB';
const T0 = new Date('2026-01-01T08:00:00.000Z');

function seed(db: ReturnType<typeof makeFake>['db']) {
  db.users.push({ id: A, timezone: 'Asia/Taipei' }, { id: B, timezone: 'UTC' });
  db.groups.push(
    { id: 'gA', name: '工作', userId: A, createdAt: T0 },
    { id: 'gB', name: '私人', userId: B, createdAt: T0 },
  );
  db.reminders.push(
    {
      id: 'rA1',
      title: 'A 的提醒',
      userId: A,
      groupId: 'gA',
      sortOrder: 0,
      updatedAt: T0,
    },
    {
      id: 'rB1',
      title: 'B 的提醒',
      userId: B,
      groupId: 'gB',
      sortOrder: 0,
      updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    },
  );
  db.rules.push(
    { id: 'ruA1', reminderId: 'rA1', ruleMode: 'daily_time', timeOfDay: '09:00' },
    { id: 'ruB1', reminderId: 'rB1', ruleMode: 'daily_time', timeOfDay: '10:00' },
  );
  db.displaySettings.push({
    userId: A,
    size: 'large',
    theme: 'dark',
    corner: 'top_left',
    showContent: false,
    targetScreenId: 'screen-1',
    mascotMode: 'system',
    mascotIcon: 'bell_ring',
  });
}

const EXPECTED_A = {
  reminderCount: 1,
  groupCount: 1,
  latestReminderUpdatedAt: '2026-01-01T08:00:00Z',
};

function body(over: Partial<AccountDataBodyDto> = {}): AccountDataBodyDto {
  return {
    groups: [
      { key: 'k1', name: '家' },
      { key: 'k2', name: '學校' },
      { key: 'k3', name: '運動' },
    ],
    reminders: [
      {
        title: '一',
        scheduleType: 'one_time',
        oneTimeAt: '2030-01-01T00:00:00Z',
        groupKey: 'k2',
        fireCount: 3,
      },
      {
        title: '二',
        scheduleType: 'recurring',
        recurrenceRules: [
          { ruleMode: 'daily_time', timeOfDay: '08:30' },
          { ruleMode: 'monthly_day', monthDay: 31, timeOfDay: '09:00' },
        ],
        groupKey: null,
      },
      {
        title: '三',
        scheduleType: 'one_time',
        oneTimeAt: '2030-02-01T00:00:00Z',
        groupKey: 'k1',
      },
    ],
    displaySetting: { size: 'small', theme: 'dark' },
    timezone: 'America/New_York',
    expected: EXPECTED_A,
    ...over,
  };
}

function setup() {
  const { db, prisma, tx } = makeFake();
  seed(db);
  const scheduler = { forgetReminder: jest.fn(), forgetUserQueues: jest.fn() };
  const svc = new AccountDataService(prisma as any, scheduler as any);
  return { db, prisma, tx, scheduler, svc };
}

describe('AccountDataService.replace', () => {
  it('只剩請求裡的資料；B 的資料完全不變', async () => {
    const { db, svc } = setup();
    const snapshotB = () =>
      structuredClone({
        groups: db.groups.filter((g) => g.userId === B),
        reminders: db.reminders.filter((r) => r.userId === B),
        rules: db.rules.filter((r) => r.reminderId === 'rB1'),
        user: db.users.find((u) => u.id === B),
      });
    const beforeB = snapshotB();

    await svc.replace(A, body());

    const aReminders = db.reminders.filter((r) => r.userId === A);
    expect(aReminders.map((r) => r.title).sort()).toEqual(['一', '三', '二']);
    expect(db.reminders.some((r) => r.id === 'rA1')).toBe(false);
    expect(db.rules.some((r) => r.reminderId === 'rA1')).toBe(false);
    expect(db.groups.filter((g) => g.userId === A).map((g) => g.name)).toEqual([
      '家',
      '學校',
      '運動',
    ]);
    expect(
      db.rules.filter((r) => aReminders.some((x) => x.id === r.reminderId)),
    ).toHaveLength(2);
    expect(snapshotB()).toEqual(beforeB);
  });

  it('新 id 跟請求的 key 無關；groupKey 換成新群組 id；sortOrder = 陣列索引；fireCount 照帶', async () => {
    const { db, svc } = setup();
    await svc.replace(A, body());

    const groups = db.groups.filter((g) => g.userId === A);
    const byName = Object.fromEntries(groups.map((g) => [g.name, g.id]));
    for (const g of groups) {
      expect(['k1', 'k2', 'k3']).not.toContain(g.id);
      expect(g.id).toMatch(/^[0-9a-f-]{36}$/);
    }
    const rs = db.reminders
      .filter((r) => r.userId === A)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    expect(rs.map((r) => r.title)).toEqual(['一', '二', '三']);
    expect(rs.map((r) => r.sortOrder)).toEqual([0, 1, 2]);
    expect(rs.map((r) => r.groupId)).toEqual([
      byName['學校'],
      null,
      byName['家'],
    ]);
    expect(rs.map((r) => r.fireCount)).toEqual([3, 0, 0]);
    expect(rs[0].oneTimeAt).toEqual(new Date('2030-01-01T00:00:00Z'));
    const rules = db.rules.filter((r) => r.reminderId === rs[1].id);
    expect(rules.map((r) => r.ruleMode).sort()).toEqual([
      'daily_time',
      'monthly_day',
    ]);
    expect(rules.find((r) => r.ruleMode === 'monthly_day')?.monthDay).toBe(31);
  });

  it('群組 createdAt 依陣列順序嚴格遞增', async () => {
    const { db, svc } = setup();
    await svc.replace(A, body());
    const times = db.groups
      .filter((g) => g.userId === A)
      .map((g) => (g.createdAt as Date).getTime());
    expect(times).toHaveLength(3);
    expect(times[1]).toBeGreaterThan(times[0]);
    expect(times[2]).toBeGreaterThan(times[1]);
  });

  it('User.timezone 更新成請求的 timezone', async () => {
    const { db, svc } = setup();
    await svc.replace(A, body());
    expect(db.users.find((u) => u.id === A)?.timezone).toBe('America/New_York');
    expect(db.users.find((u) => u.id === B)?.timezone).toBe('UTC');
  });

  it('displaySetting 欄位會 upsert 進去，沒帶的欄位不動', async () => {
    const { db, svc } = setup();
    await svc.replace(A, body());
    const ds = db.displaySettings.find((d) => d.userId === A)!;
    expect(ds.size).toBe('small');
    expect(ds.theme).toBe('dark');
    expect(ds.corner).toBe('top_left');
  });

  it('displaySetting.targetScreenId 為 "" → 存成 null', async () => {
    const { db, svc } = setup();
    await svc.replace(A, body({ displaySetting: { targetScreenId: '' } }));
    expect(
      db.displaySettings.find((d) => d.userId === A)?.targetScreenId,
    ).toBeNull();
  });

  it('displaySetting 沒帶 targetScreenId → 存成 null（完整取代，不保留雲端舊值）', async () => {
    const { db, svc } = setup();
    expect(db.displaySettings[0].targetScreenId).toBe('screen-1');
    await svc.replace(A, body({ displaySetting: { size: 'small' } }));
    expect(
      db.displaySettings.find((d) => d.userId === A)?.targetScreenId,
    ).toBeNull();
  });

  it('displaySetting 有帶 targetScreenId 時照存', async () => {
    const { db, svc } = setup();
    await svc.replace(
      A,
      body({ displaySetting: { targetScreenId: 'screen-9' } }),
    );
    expect(
      db.displaySettings.find((d) => d.userId === A)?.targetScreenId,
    ).toBe('screen-9');
  });

  it('沒帶 displaySetting → 不呼叫 displaySetting.upsert，原本的顯示設定不變', async () => {
    const { db, prisma, svc } = setup();
    const before = structuredClone(db.displaySettings);
    const b = body();
    delete b.displaySetting;
    await svc.replace(A, b);
    expect(prisma.displaySetting.upsert).not.toHaveBeenCalled();
    expect(db.displaySettings).toEqual(before);
  });

  it('expected 的提醒數、群組數、latestReminderUpdatedAt 任一不符 → 409 CLOUD_DATA_CHANGED，資料不變，scheduler 沒被呼叫', async () => {
    const wrongs = [
      { ...EXPECTED_A, reminderCount: 2 },
      { ...EXPECTED_A, groupCount: 0 },
      { ...EXPECTED_A, latestReminderUpdatedAt: '2026-01-01T08:00:01Z' },
      { ...EXPECTED_A, latestReminderUpdatedAt: null },
    ];
    for (const expected of wrongs) {
      const { db, scheduler, svc } = setup();
      const before = structuredClone(db);
      const err = await svc.replace(A, body({ expected })).catch((e) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect(err.getResponse()).toEqual({
        code: 'CLOUD_DATA_CHANGED',
        message: '雲端資料在確認後有變動，請重新確認',
      });
      expect(db).toEqual(before);
      expect(scheduler.forgetReminder).not.toHaveBeenCalled();
      expect(scheduler.forgetUserQueues).not.toHaveBeenCalled();
    }
  });

  it('latestReminderUpdatedAt 用 "…T08:00:00Z" 比對資料庫的 …T08:00:00.000Z → 視為相同', async () => {
    const { svc } = setup();
    await expect(svc.replace(A, body())).resolves.toBeDefined();
  });

  it('雲端沒有提醒時 expected.latestReminderUpdatedAt 為 null 才相符', async () => {
    const emptied = () => {
      const s = setup();
      s.db.reminders = s.db.reminders.filter((r) => r.userId !== A);
      s.db.rules = s.db.rules.filter((r) => r.reminderId !== 'rA1');
      return s;
    };
    const ok = { reminderCount: 0, groupCount: 1, latestReminderUpdatedAt: null };
    await expect(
      emptied().svc.replace(A, body({ expected: ok })),
    ).resolves.toBeDefined();

    await expect(
      emptied().svc.replace(
        A,
        body({
          expected: { ...ok, latestReminderUpdatedAt: '2026-01-01T08:00:00Z' },
        }),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('replace 沒帶 expected → 400，資料不變', async () => {
    const { db, scheduler, svc } = setup();
    const before = structuredClone(db);
    const b = body();
    delete b.expected;
    await expect(svc.replace(A, b)).rejects.toBeInstanceOf(BadRequestException);
    expect(db).toEqual(before);
    expect(scheduler.forgetUserQueues).not.toHaveBeenCalled();
  });

  it('驗證失敗 → 400 INVALID_ACCOUNT_DATA，資料不變', async () => {
    const { db, scheduler, svc } = setup();
    const before = structuredClone(db);
    const bad = body({
      reminders: [{ title: '壞的', scheduleType: 'one_time', groupKey: 'nope' }],
    });
    const err = await svc.replace(A, bad).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse().code).toBe('INVALID_ACCOUNT_DATA');
    expect(db).toEqual(before);
    expect(scheduler.forgetUserQueues).not.toHaveBeenCalled();
  });

  it('transaction 中途失敗 → 全部還原，scheduler 沒被呼叫', async () => {
    const { db, tx, scheduler, svc } = setup();
    const before = structuredClone(db);
    tx.user.update = async () => {
      throw new Error('boom');
    };
    await expect(svc.replace(A, body())).rejects.toThrow('boom');
    expect(db).toEqual(before);
    expect(scheduler.forgetReminder).not.toHaveBeenCalled();
    expect(scheduler.forgetUserQueues).not.toHaveBeenCalled();
  });

  it('檢查之後、刪除之前另一個 session 新增了提醒 → 409，資料不變，scheduler 沒被呼叫', async () => {
    const { db, tx, scheduler, svc } = setup();
    const before = structuredClone(db);
    const realFindMany = tx.reminder.findMany;
    tx.reminder.findMany = async (args: any) => {
      const rows = await realFindMany(args);
      db.reminders.push({
        id: 'rA-late',
        title: '中途新增',
        userId: A,
        groupId: null,
        sortOrder: 1,
        updatedAt: new Date(),
      });
      return rows;
    };
    const err = await svc.replace(A, body()).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse().code).toBe('CLOUD_DATA_CHANGED');
    expect(db).toEqual(before);
    expect(scheduler.forgetReminder).not.toHaveBeenCalled();
    expect(scheduler.forgetUserQueues).not.toHaveBeenCalled();
  });

  it('檢查之後、刪除之前另一個 session 新增了群組 → 409，資料不變', async () => {
    const { db, tx, scheduler, svc } = setup();
    const before = structuredClone(db);
    const realFindMany = tx.reminder.findMany;
    tx.reminder.findMany = async (args: any) => {
      const rows = await realFindMany(args);
      db.groups.push({ id: 'gA-late', name: '中途新增', userId: A, createdAt: T0 });
      return rows;
    };
    await expect(svc.replace(A, body())).rejects.toBeInstanceOf(ConflictException);
    expect(db).toEqual(before);
    expect(scheduler.forgetUserQueues).not.toHaveBeenCalled();
  });

  it('成功後對每個舊提醒 id 呼叫 forgetReminder，並呼叫 forgetUserQueues(userId)', async () => {
    const { scheduler, svc } = setup();
    await svc.replace(A, body());
    expect(scheduler.forgetReminder).toHaveBeenCalledTimes(1);
    expect(scheduler.forgetReminder).toHaveBeenCalledWith('rA1');
    expect(scheduler.forgetUserQueues).toHaveBeenCalledWith(A);
  });

  it('時區先正規化再儲存，回傳的 timezone 也是正規化後的值', async () => {
    const { db, svc } = setup();
    const res = await svc.replace(A, body({ timezone: 'america/new_york' }));
    expect(db.users.find((u) => u.id === A)?.timezone).toBe('America/New_York');
    expect(res.timezone).toBe('America/New_York');
  });

  it('回傳 { groups, reminders, displaySetting, timezone }', async () => {
    const { svc } = setup();
    await expect(svc.replace(A, body())).resolves.toEqual({
      groups: 3,
      reminders: 3,
      displaySetting: true,
      timezone: 'America/New_York',
    });
    const { svc: svc2 } = setup();
    const b = body();
    delete b.displaySetting;
    await expect(svc2.replace(A, b)).resolves.toMatchObject({
      displaySetting: false,
    });
  });
});

describe('AccountDataService.validate', () => {
  it('合格回 { ok: true }，不寫入', async () => {
    const { db, svc } = setup();
    const before = structuredClone(db);
    await expect(svc.validate(body())).resolves.toEqual({ ok: true });
    expect(db).toEqual(before);
  });

  it('不合格丟 400 INVALID_ACCOUNT_DATA', async () => {
    const { svc } = setup();
    const err = await svc
      .validate(body({ reminders: [{ title: 'x', scheduleType: 'one_time' }] }))
      .catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse().code).toBe('INVALID_ACCOUNT_DATA');
  });
});
