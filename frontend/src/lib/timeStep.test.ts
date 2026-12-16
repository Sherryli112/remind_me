import { keepTimeOnDateChange, stepDateTime, stepTime } from './timeStep';

describe('stepTime', () => {
  it('分鐘借位到小時', () => {
    expect(stepTime('10:00', 'minutes', -1)).toEqual({ time: '09:59', dayOffset: 0 });
  });

  it('分鐘進位到小時', () => {
    expect(stepTime('09:59', 'minutes', 1)).toEqual({ time: '10:00', dayOffset: 0 });
  });

  it('小時加減（12 小時制的中午前後照 24 小時算）', () => {
    expect(stepTime('11:30', 'hours', 1)).toEqual({ time: '12:30', dayOffset: 0 });
    expect(stepTime('12:15', 'hours', -1)).toEqual({ time: '11:15', dayOffset: 0 });
  });

  it('跨午夜回報換日', () => {
    expect(stepTime('00:00', 'minutes', -1)).toEqual({ time: '23:59', dayOffset: -1 });
    expect(stepTime('23:59', 'minutes', 1)).toEqual({ time: '00:00', dayOffset: 1 });
    expect(stepTime('23:15', 'hours', 1)).toEqual({ time: '00:15', dayOffset: 1 });
  });

  it('帶秒的值只看時分', () => {
    expect(stepTime('10:00:00', 'minutes', -1)).toEqual({ time: '09:59', dayOffset: 0 });
  });

  it('不完整或格式不對回傳 null', () => {
    expect(stepTime('', 'minutes', 1)).toBeNull();
    expect(stepTime('10:', 'minutes', 1)).toBeNull();
    expect(stepTime('25:00', 'minutes', 1)).toBeNull();
  });
});

describe('stepDateTime', () => {
  it('同一天內', () => {
    expect(stepDateTime('2026-12-16T10:00', 'minutes', -1)).toBe('2026-12-16T09:59');
  });

  it('跨午夜換日', () => {
    expect(stepDateTime('2026-12-16T00:00', 'minutes', -1)).toBe('2026-12-15T23:59');
  });

  it('跨年', () => {
    expect(stepDateTime('2026-12-31T23:59', 'minutes', 1)).toBe('2027-01-01T00:00');
  });

  it('閏年跨月', () => {
    expect(stepDateTime('2028-03-01T00:30', 'hours', -1)).toBe('2028-02-29T23:30');
  });

  it('不完整或格式不對回傳 null', () => {
    expect(stepDateTime('', 'minutes', 1)).toBeNull();
    expect(stepDateTime('2026-12-16', 'minutes', 1)).toBeNull();
  });
});

describe('keepTimeOnDateChange', () => {
  it('點月曆換日期時，沿用表單目前的時間（↑↓ 調過的時間不會跳回去）', () => {
    expect(keepTimeOnDateChange('2026-12-18T10:00', '2026-12-16T09:57')).toBe('2026-12-18T09:57');
  });

  it('同一天（打字改時間）照 Mantine 送來的值', () => {
    expect(keepTimeOnDateChange('2026-12-16T10:05', '2026-12-16T09:57')).toBe('2026-12-16T10:05');
  });

  it('還沒選過日期，或清除', () => {
    expect(keepTimeOnDateChange('2026-12-18T10:00', '')).toBe('2026-12-18T10:00');
    expect(keepTimeOnDateChange('', '2026-12-16T09:57')).toBe('');
  });
});
