'use client';

// 提醒表單用的時間欄位（Mantine TimePicker），補上兩個鍵盤行為：
//
// 1. Esc：TimePicker 的下拉選單是「焦點在欄位裡就開著」，本身不處理 Esc；Modal 則在 window 的
//    capture 階段聽 Esc，只略過帶 data-mantine-stop-propagation="true" 的元素（Select、
//    DateTimePicker 都有帶，TimePicker 沒有），所以在編輯彈窗裡按 Esc 會直接關掉整個彈窗。
//    這裡讓第一次 Esc 只收起下拉選單，再按一次才交給彈窗；重新點選或聚焦欄位，選單會再打開。
// 2. ↑↓：Mantine 只在同一格裡加減（分鐘停在 00／59）。這裡改成分鐘跨整點時進位或借位到小時，
//    跨午夜時繞回（00:00 ↓ → 23:59）。欄位還沒填完整時照 Mantine 原本的行為。
import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { TimePicker, type TimePickerProps } from '@mantine/dates';
import { stepTime, type TimeUnit } from '../lib/timeStep';

export function FormTimePicker({
  hoursInputProps,
  minutesInputProps,
  popoverProps,
  onFocusCapture,
  onMouseDownCapture,
  ...props
}: TimePickerProps) {
  const [dismissed, setDismissed] = useState(false);
  // Mantine 做了一次「值沒變」的內部修改（例如在 00 按 Home）後，會略過下一次外部傳入的值，
  // 畫面就跟表單對不上。遇到這種情況就把傳進去的值在 HH:mm 和 HH:mm:00 之間切換，讓它重新同步一次
  const [resync, setResync] = useState(false);
  const current = String(props.value ?? '').slice(0, 5);
  // 沒有下拉選單時不攔 Esc，照常關彈窗
  const dropdownShown = Boolean(props.withDropdown) && !dismissed;

  const keyHandling = (unit: TimeUnit) => ({
    'data-mantine-stop-propagation': dropdownShown ? 'true' : undefined,
    onKeyDownCapture: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Escape' && dropdownShown) {
        setDismissed(true);
        return;
      }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const stepped = stepTime(String(props.value ?? ''), unit, event.key === 'ArrowUp' ? 1 : -1);
      if (!stepped) return;
      // 擋掉 Mantine 自己在同一格裡的加減（它掛在同一個輸入框的 onKeyDown）
      event.preventDefault();
      event.stopPropagation();
      props.onChange?.(stepped.time);
    },
  });

  return (
    <TimePicker
      {...props}
      value={resync && current.length === 5 ? `${current}:00` : props.value}
      onChange={(next) => {
        if (next.slice(0, 5) === current) setResync((r) => !r);
        props.onChange?.(next);
      }}
      onFocusCapture={(event) => {
        setDismissed(false);
        onFocusCapture?.(event);
      }}
      onMouseDownCapture={(event) => {
        setDismissed(false);
        onMouseDownCapture?.(event);
      }}
      hoursInputProps={{ ...hoursInputProps, ...keyHandling('hours') }}
      minutesInputProps={{ ...minutesInputProps, ...keyHandling('minutes') }}
      popoverProps={dismissed ? { ...popoverProps, opened: false } : popoverProps}
    />
  );
}
