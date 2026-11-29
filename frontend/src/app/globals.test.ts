import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * 編輯彈窗的底部按鈕列是 sticky，表單捲動時內容會從它下面經過。
 * Mantine SegmentedControl（單次／重複、重複方式）的指示器與標籤是 z-index 2，
 * 按鈕列要比它高，否則捲到下面時切換鈕會疊在「更新提醒」上、點儲存反而改到排程類型。
 * 也要低於 Modal header（sticky top，z-index 1000）。
 */
describe('.task-form-footer 疊放順序', () => {
  it('高於表單元件、低於彈窗標題列', () => {
    const globals = readFileSync(join(__dirname, 'globals.css'), 'utf8');
    const footer = /\.task-form-footer\s*\{[^}]*z-index:\s*(\d+)/.exec(globals);
    expect(footer).not.toBeNull();
    const footerZ = Number(footer![1]);

    const segmented = readFileSync(
      join(__dirname, '../../node_modules/@mantine/core/styles/SegmentedControl.css'),
      'utf8',
    );
    const segmentedMax = Math.max(...[...segmented.matchAll(/z-index:\s*(\d+)/g)].map((m) => Number(m[1])));

    expect(footerZ).toBeGreaterThan(segmentedMax);
    expect(footerZ).toBeLessThan(1000);
  });
});
