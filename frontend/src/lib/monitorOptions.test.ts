import { legacyMonitorMigration, selectedMonitorValue, toMonitorOptions, type MonitorInfo } from './monitorOptions';

const ASUS: MonitorInfo = {
  id: 'DISPLAY#ACI20F2#4&305051d6&0&UID41031',
  name: '\\\\.\\DISPLAY1',
  width: 1600,
  height: 900,
};
const LG: MonitorInfo = {
  id: 'DISPLAY#GSM5AB8#4&305051d6&0&UID4145',
  name: '\\\\.\\DISPLAY2',
  width: 1920,
  height: 1080,
};

describe('toMonitorOptions', () => {
  it('選項的值是穩定識別碼，標籤是名稱與解析度', () => {
    expect(toMonitorOptions([ASUS])).toEqual([
      { value: ASUS.id, label: '\\\\.\\DISPLAY1 (1600×900)' },
    ]);
  });
});

describe('selectedMonitorValue', () => {
  it('存的是穩定識別碼：選中那台', () => {
    expect(selectedMonitorValue(ASUS.id, [LG, ASUS])).toBe(ASUS.id);
  });

  it('舊版存的是顯示器名稱：選中目前叫這個名稱的螢幕', () => {
    expect(selectedMonitorValue('\\\\.\\DISPLAY2', [ASUS, LG])).toBe(LG.id);
  });

  it('沒設定：不選', () => {
    expect(selectedMonitorValue(null, [ASUS, LG])).toBeNull();
  });

  it('存的螢幕現在沒接：保留原值，不改成別台', () => {
    expect(selectedMonitorValue('DISPLAY#DEL0000#gone', [ASUS, LG])).toBe('DISPLAY#DEL0000#gone');
  });
});

describe('legacyMonitorMigration', () => {
  it('舊版存的顯示器名稱對得到螢幕：換成那台的識別碼', () => {
    expect(legacyMonitorMigration('\\\\.\\DISPLAY1', [ASUS, LG])).toBe(ASUS.id);
  });

  it('已經是識別碼、沒設定、或對不到：不遷移', () => {
    expect(legacyMonitorMigration(ASUS.id, [ASUS, LG])).toBeNull();
    expect(legacyMonitorMigration(null, [ASUS, LG])).toBeNull();
    expect(legacyMonitorMigration('\\\\.\\DISPLAY9', [ASUS, LG])).toBeNull();
  });
});
