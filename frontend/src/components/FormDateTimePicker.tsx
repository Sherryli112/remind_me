'use client';

// 提醒表單用的日期時間欄位（Mantine DateTimePicker），值用表單的 'YYYY-MM-DDTHH:MM' 格式（空字串代表沒選）。
// 補上下拉選單裡時間欄位的兩個鍵盤行為：
//
// 1. ↑↓：Mantine 只在同一格裡加減（分鐘停在 00／59）。這裡改成分鐘跨整點時進位或借位，
//    跨午夜時日期跟著變（12/16 00:00 ↓ → 12/15 23:59）。12 小時制也照 24 小時算，
//    所以 11:30 AM 的小時 ↑ 是 12:30 PM（Mantine 原本會變成 12:30 AM，也就是半夜）。
//    為了讓下拉裡的時間跟著換日更新，用 timePickerProps.value 接管它（Mantine 只在下拉關著時才同步）。
// 2. Esc：DateTimePicker 把 data-mantine-stop-propagation 加在時間欄位的外框，但編輯彈窗（Modal）
//    檢查的是焦點所在的輸入框，所以下拉裡的時間欄位按 Esc 會連彈窗一起關。下拉是 popover 時
//    在時、分輸入框補上，第一次 Esc 只關下拉。
import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { DateTimePicker, type DateTimePickerProps } from '@mantine/dates';
import { keepTimeOnDateChange, stepDateTime, type TimeUnit } from '../lib/timeStep';

type Props = Omit<DateTimePickerProps, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
};

// 'YYYY-MM-DDTHH:MM'（datetime-local 格式）↔ Mantine DateTimePicker 的 'YYYY-MM-DD HH:MM'
function toPickerDate(local: string): string | null {
  if (!local) return null;
  return local.replace('T', ' ');
}

function fromPickerDate(value: string | null): string {
  if (!value) return '';
  return value.replace(' ', 'T').slice(0, 16);
}

export function FormDateTimePicker({ value, onChange, timePickerProps, dropdownType, ...props }: Props) {
  const stopEscape = dropdownType === undefined || dropdownType === 'popover';
  // Mantine 內部的時間欄位做了一次「值沒變」的修改（例如在 00 按 Home）後，會略過下一次外部傳入的值，
  // 畫面就跟表單對不上。遇到這種情況就把傳進去的值在 HH:mm 和 HH:mm:00 之間切換，讓它重新同步一次
  const [resync, setResync] = useState(false);
  const time = value.slice(11, 16);

  const keyHandling = (unit: TimeUnit) => ({
    ...(stopEscape ? { 'data-mantine-stop-propagation': 'true' } : {}),
    onKeyDownCapture: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      // 時、分或 AM/PM 有一格是空的（使用者清掉了），照 Mantine 原本的行為
      const segments = event.currentTarget.parentElement?.querySelectorAll('input, select') ?? [];
      if (Array.from(segments).some((el) => (el as HTMLInputElement | HTMLSelectElement).value === '')) return;
      const next = stepDateTime(value, unit, event.key === 'ArrowUp' ? 1 : -1);
      if (!next) return;
      // 擋掉 Mantine 自己在同一格裡的加減（它掛在同一個輸入框的 onKeyDown）
      event.preventDefault();
      event.stopPropagation();
      onChange(next);
    },
  });

  return (
    <DateTimePicker
      {...props}
      dropdownType={dropdownType}
      value={toPickerDate(value)}
      onChange={(next) => onChange(keepTimeOnDateChange(fromPickerDate(next), value))}
      timePickerProps={{
        ...timePickerProps,
        // 還沒選日期時不接管，以免清掉剛打的時間
        ...(value ? { value: resync ? `${time}:00` : time } : {}),
        onChange: (next: string) => {
          if (value && next.slice(0, 5) === time) setResync((r) => !r);
          timePickerProps?.onChange?.(next);
        },
        hoursInputProps: { ...timePickerProps?.hoursInputProps, ...keyHandling('hours') },
        minutesInputProps: { ...timePickerProps?.minutesInputProps, ...keyHandling('minutes') },
      }}
    />
  );
}
