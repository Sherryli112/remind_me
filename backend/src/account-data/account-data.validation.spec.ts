import { RuleMode, ScheduleType } from '../common/enums';
import { ImportReminderDto } from './dto/account-data.dto';
import { validateAccountData } from './account-data.validation';

function validRecurring(): Record<string, unknown> {
  return {
    title: '喝水',
    scheduleType: ScheduleType.RECURRING,
    groupKey: 'g1',
    fireCount: 2,
    recurrenceRules: [{ ruleMode: RuleMode.DAILY_TIME, timeOfDay: '09:45' }],
  };
}

function validOneTime(): Record<string, unknown> {
  return {
    title: '開會',
    scheduleType: ScheduleType.ONE_TIME,
    oneTimeAt: '2026-12-01T01:00:00.000Z',
    groupKey: null,
  };
}

function validBody(): any {
  return {
    groups: [{ key: 'g1', name: '工作' }],
    reminders: [validRecurring(), validOneTime()],
    timezone: 'Asia/Taipei',
  };
}

async function failure(body: any) {
  try {
    await validateAccountData(body);
  } catch (e: any) {
    return e.response;
  }
  throw new Error('expected validateAccountData to reject');
}

describe('validateAccountData', () => {
  it('合格資料 → 回傳轉成 DTO instance 的資料', async () => {
    const out = await validateAccountData(validBody());
    expect(out.reminders).toHaveLength(2);
    expect(out.reminders[0]).toBeInstanceOf(ImportReminderDto);
    expect(out.displaySetting).toBeNull();
  });

  it('單次提醒沒有 oneTimeAt → errors 指到那一則', async () => {
    const body = validBody();
    body.reminders[1] = { ...validOneTime(), title: '繳費', oneTimeAt: undefined };
    await expect(validateAccountData(body)).rejects.toMatchObject({
      response: {
        code: 'INVALID_ACCOUNT_DATA',
        message: '有 1 則提醒無法搬移',
        errors: [
          { index: 1, title: '繳費', messages: ['單次提醒必須提供 oneTimeAt'] },
        ],
        limitErrors: [],
      },
    });
  });

  it('跨夜 interval → 錯誤訊息沿用後端原本的文字', async () => {
    const body = validBody();
    body.reminders[0] = {
      ...validRecurring(),
      recurrenceRules: [
        {
          ruleMode: RuleMode.INTERVAL,
          intervalMinutes: 30,
          activeFrom: '22:00',
          activeUntil: '06:00',
        },
      ],
    };
    const res = await failure(body);
    expect(res.errors[0].messages).toContain(
      'interval activeFrom 必須早於 activeUntil（不支援跨夜）',
    );
  });

  it('每月 31 號不需要確認也能通過', async () => {
    const body = validBody();
    body.reminders[0] = {
      ...validRecurring(),
      recurrenceRules: [
        { ruleMode: RuleMode.MONTHLY_DAY, monthDay: 31, timeOfDay: '10:00' },
      ],
    };
    await expect(validateAccountData(body)).resolves.toBeDefined();
  });

  it('groupKey 不在 groups 裡 → 該則錯誤 "指定的群組不存在"', async () => {
    const body = validBody();
    body.reminders[0].groupKey = 'nope';
    const res = await failure(body);
    expect(res.errors).toEqual([
      { index: 0, title: '喝水', messages: ['指定的群組不存在'] },
    ]);
  });

  it('空標題 → 該則有錯誤（class-validator 訊息，messages 非空）', async () => {
    const body = validBody();
    body.reminders[1].title = '';
    const res = await failure(body);
    expect(res.errors[0].index).toBe(1);
    expect(res.errors[0].messages.length).toBeGreaterThan(0);
  });

  it('多帶 id 欄位 → 該則有錯誤（forbidNonWhitelisted）', async () => {
    const body = validBody();
    body.reminders[0].id = 'abc';
    const res = await failure(body);
    expect(res.errors[0].index).toBe(0);
    expect(res.errors[0].messages.length).toBeGreaterThan(0);
  });

  it('群組名稱重複 → limitErrors 包含 "群組名稱重複：工作"，message 為 "本機資料無法搬移"', async () => {
    const body = validBody();
    body.groups.push({ key: 'g2', name: '工作' });
    const res = await failure(body);
    expect(res.limitErrors).toContain('群組名稱重複：工作');
    expect(res.message).toBe('本機資料無法搬移');
  });

  it('群組 key 重複 → limitErrors 包含 "群組 key 重複：g1"', async () => {
    const body = validBody();
    body.groups.push({ key: 'g1', name: '生活' });
    const res = await failure(body);
    expect(res.limitErrors).toContain('群組 key 重複：g1');
  });

  it('1001 則提醒 → limitErrors 包含 "提醒最多 1000 則"', async () => {
    const body = validBody();
    body.reminders = Array.from({ length: 1001 }, () => validOneTime());
    const res = await failure(body);
    expect(res.limitErrors).toContain('提醒最多 1000 則');
    expect(res.errors).toEqual([]);
  });

  it('201 個群組 → limitErrors 包含 "群組最多 200 個"', async () => {
    const body = validBody();
    body.groups = Array.from({ length: 201 }, (_, i) => ({
      key: `k${i}`,
      name: `群組${i}`,
    }));
    const res = await failure(body);
    expect(res.limitErrors).toContain('群組最多 200 個');
  });

  it('displaySetting.size 不合法 → limitErrors 有一條以 "顯示設定：" 開頭', async () => {
    const body = validBody();
    body.displaySetting = { size: 'huge' };
    const res = await failure(body);
    expect(
      res.limitErrors.some((m: string) => m.startsWith('顯示設定：')),
    ).toBe(true);
  });
});
