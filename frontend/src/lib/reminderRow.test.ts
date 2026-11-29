import { rowActivationOpensEditor } from './reminderRow';

describe('rowActivationOpensEditor', () => {
  it('點列開啟', () => {
    expect(rowActivationOpensEditor(null, false)).toBe(true);
  });

  it('點列內按鈕不開', () => {
    expect(rowActivationOpensEditor(null, true)).toBe(false);
  });

  it('列本身按 Enter / Space 開啟', () => {
    expect(rowActivationOpensEditor('Enter', false)).toBe(true);
    expect(rowActivationOpensEditor(' ', false)).toBe(true);
  });

  it('焦點在列內按鈕時按 Enter 不開（只觸發該按鈕）', () => {
    expect(rowActivationOpensEditor('Enter', true)).toBe(false);
  });

  it('其他按鍵不開', () => {
    expect(rowActivationOpensEditor('Tab', false)).toBe(false);
    expect(rowActivationOpensEditor('a', false)).toBe(false);
  });
});
