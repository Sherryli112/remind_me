// 時間欄位用鍵盤 ↑↓ 加減時的計算。Mantine 的時間欄位只在同一格裡加減（分鐘停在 00／59），
// 這裡讓分鐘跨整點時進位或借位到小時，跨午夜時回報換了幾天，由呼叫端決定繞回或換日。

export type TimeUnit = 'hours' | 'minutes';

const MINUTES_PER_DAY = 24 * 60;
const TIME_PATTERN = /^(\d{2}):(\d{2})/;
const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/;

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 'HH:mm' 加減 delta 格（小時或分鐘）。只看前 5 個字元，帶秒也可以；
 * 不完整或格式不對回傳 null（交給 Mantine 原本的行為）。
 */
export function stepTime(
  time: string,
  unit: TimeUnit,
  delta: number,
): { time: string; dayOffset: number } | null {
  const match = TIME_PATTERN.exec(time);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  const total = hours * 60 + minutes + (unit === 'hours' ? delta * 60 : delta);
  const dayOffset = Math.floor(total / MINUTES_PER_DAY);
  const inDay = total - dayOffset * MINUTES_PER_DAY;
  return { time: `${pad(Math.floor(inDay / 60))}:${pad(inDay % 60)}`, dayOffset };
}

/**
 * 'YYYY-MM-DDTHH:MM'（表單的日期時間格式）加減 delta 格，跨午夜時日期跟著變。
 * 用 UTC 算日期，不受時區或日光節約影響。
 */
export function stepDateTime(value: string, unit: TimeUnit, delta: number): string | null {
  const match = DATE_TIME_PATTERN.exec(value);
  if (!match) return null;
  const stepped = stepTime(match[4], unit, delta);
  if (!stepped) return null;

  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + stepped.dayOffset));
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  return `${day}T${stepped.time}`;
}

/**
 * 日期時間欄位收到 Mantine 的新值時：日期變了（點月曆）就沿用表單目前的時間。
 * ↑↓ 繞過了 Mantine 內部記的時間，它點日期時會套回打開下拉時的舊時間。
 * 兩邊格式都是 'YYYY-MM-DDTHH:MM'，空字串代表沒選或清除。
 */
export function keepTimeOnDateChange(picked: string, current: string): string {
  if (!picked || !current || picked.slice(0, 10) === current.slice(0, 10)) return picked;
  return `${picked.slice(0, 11)}${current.slice(11, 16)}`;
}
