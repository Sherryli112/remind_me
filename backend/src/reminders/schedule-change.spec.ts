import { scheduleChanged, ScheduleSnapshot } from './schedule-change';

/** 只有排程或結束條件真的變了才重置延後與 fireCount；前端每次都送完整規則，所以要比值。 */
describe('scheduleChanged', () => {
  const base: ScheduleSnapshot = {
    scheduleType: 'recurring',
    oneTimeAt: null,
    endAt: null,
    maxOccurrences: 3,
    recurrenceRules: [
      {
        ruleMode: 'weekly_day',
        weekDays: [1, 3],
        timeOfDay: '09:00',
        monthDay: null,
        intervalMinutes: null,
        activeFrom: null,
        activeUntil: null,
      },
    ],
  };

  it('完全相同 → false', () => {
    expect(scheduleChanged(base, { ...base })).toBe(false);
  });

  it('weekDays 順序不同、省略的欄位視為 null → false', () => {
    expect(
      scheduleChanged(base, {
        ...base,
        recurrenceRules: [
          { ruleMode: 'weekly_day', weekDays: [3, 1], timeOfDay: '09:00' },
        ],
      }),
    ).toBe(false);
  });

  it('weekDays null / 省略 / [] 相同 → false', () => {
    const daily: ScheduleSnapshot = {
      ...base,
      recurrenceRules: [
        { ruleMode: 'daily_time', timeOfDay: '09:00', weekDays: [] },
      ],
    };
    expect(
      scheduleChanged(daily, {
        ...daily,
        recurrenceRules: [{ ruleMode: 'daily_time', timeOfDay: '09:00' }],
      }),
    ).toBe(false);
    expect(
      scheduleChanged(daily, {
        ...daily,
        recurrenceRules: [
          { ruleMode: 'daily_time', timeOfDay: '09:00', weekDays: null },
        ],
      }),
    ).toBe(false);
  });

  it('同一時間不同 ISO 寫法 → false', () => {
    const one: ScheduleSnapshot = {
      ...base,
      scheduleType: 'one_time',
      oneTimeAt: new Date('2026-05-20T03:00:00.000Z'),
    };
    expect(
      scheduleChanged(one, {
        ...one,
        oneTimeAt: new Date('2026-05-20T03:00:00Z'),
      }),
    ).toBe(false);
  });

  it.each<[string, Partial<ScheduleSnapshot>]>([
    [
      'timeOfDay',
      {
        recurrenceRules: [{ ...base.recurrenceRules[0], timeOfDay: '09:30' }],
      },
    ],
    [
      'weekDays',
      {
        recurrenceRules: [{ ...base.recurrenceRules[0], weekDays: [1, 3, 5] }],
      },
    ],
    [
      '多一條規則',
      {
        recurrenceRules: [
          ...base.recurrenceRules,
          { ruleMode: 'daily_time', timeOfDay: '10:00' },
        ],
      },
    ],
    [
      'ruleMode',
      { recurrenceRules: [{ ruleMode: 'interval', intervalMinutes: 30 }] },
    ],
    ['maxOccurrences 改值', { maxOccurrences: 5 }],
    ['maxOccurrences 清掉', { maxOccurrences: null }],
    ['endAt', { endAt: new Date('2026-12-31T00:00:00.000Z') }],
    [
      'scheduleType',
      {
        scheduleType: 'one_time',
        oneTimeAt: new Date('2026-05-20T03:00:00.000Z'),
      },
    ],
  ])('%s 變動 → true', (_name, patch) => {
    expect(scheduleChanged(base, { ...base, ...patch })).toBe(true);
  });
});
