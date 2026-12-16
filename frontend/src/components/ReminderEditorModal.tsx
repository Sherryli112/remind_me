'use client';

// 新增／編輯提醒的彈窗：桌面版（含 Tauri App）置中蓋在清單上，手機版全螢幕。
// 關閉（X、Esc、點外面）都走 onClose，由呼叫端決定表單改過時要不要先跳「確定要離開嗎？」。
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Modal, Text } from '@mantine/core';

type Props = {
  opened: boolean;
  title: string;
  mobile: boolean;
  /** 離開確認開著時傳 false：Mantine 每個開著的 modal 都在 window 上聽 Esc，否則會再跳一次確認 */
  closeOnEscape: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function ReminderEditorModal({ opened, title, mobile, closeOnEscape, onClose, children }: Props) {
  // 關閉時呼叫端會立刻清掉編輯狀態，但彈窗還有約 200ms 的淡出（手機是滑下）；
  // 這段期間沿用最後一次開著時的標題與表單，不然會閃成空白的「新增提醒」。
  const [lastOpen, setLastOpen] = useState({ title, children });
  if (opened && (lastOpen.title !== title || lastOpen.children !== children)) {
    setLastOpen({ title, children });
  }
  const shown = opened ? { title, children } : lastOpen;

  const heading = (
    <Text fw={700} size="lg" c="indigo.8">
      {shown.title}
    </Text>
  );

  if (mobile) {
    return (
      <Modal
        opened={opened}
        onClose={onClose}
        closeOnEscape={closeOnEscape}
        fullScreen
        radius={0}
        title={heading}
        closeButtonProps={{ size: 'xl', 'aria-label': '關閉' }}
        transitionProps={{ transition: 'slide-up', duration: 200 }}
      >
        {shown.children}
      </Modal>
    );
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      closeOnEscape={closeOnEscape}
      centered
      size="xl"
      radius="lg"
      title={heading}
      closeButtonProps={{ 'aria-label': '關閉' }}
    >
      {shown.children}
    </Modal>
  );
}
