'use client';

import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { ActionIcon, Badge, Group, Paper, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Power, PowerOff, Trash2 } from 'lucide-react';
import { rowClickOpensEditor, type RowClickSource } from '../lib/reminderRow';

type RowDisplayProps = {
  title: string;
  scheduleSummary: string;
  enabled: boolean;
  expired: boolean;
};

type SortableProps = RowDisplayProps & {
  id: string;
  /** 手機排版：不顯示拖曳把手（手機上停用拖曳排序）、按鈕放大成手指好點的尺寸 */
  mobile?: boolean;
  onToggle: () => void;
  /** 點整列、或 Tab 到標題按 Enter / Space 時開啟編輯 */
  onEdit: () => void;
  onDelete: () => void;
};

// 拖曳中的原位置：保留版面但變淡 + 虛線框，
// 讓使用者一眼看到「這格正被搬動」、不會誤以為沒反應
const placeholderStyle: CSSProperties = {
  background: 'rgba(199, 210, 254, 0.22)',
  borderStyle: 'dashed',
  borderColor: 'rgba(99, 102, 241, 0.55)',
  boxShadow: 'none',
};

// DragOverlay 漂浮卡片：純樣式（陰影 + 邊框）區分「被拿起來」。
// `animation: 'none'` 是用來覆蓋 .surface-subtle 的 surface-fade-in 動畫，
// 避免漂浮卡每次 portal mount 時都有 0.42s 淡入感，造成手感 lag。
const overlayStyle: CSSProperties = {
  cursor: 'grabbing',
  borderColor: 'rgba(165, 180, 252, 0.95)',
  boxShadow:
    'inset 0 1px 0 0 rgba(255, 255, 255, 0.9),' +
    ' 0 10px 20px rgba(79, 70, 229, 0.14),' +
    ' 0 2px 6px rgba(15, 23, 42, 0.06)',
  animation: 'none',
};

type RowContentProps = RowDisplayProps & {
  handle: ReactNode;
  mobile?: boolean;
  /** 標題做成「編輯」按鈕（拖曳中的漂浮卡片不需要） */
  editable?: boolean;
  onToggle?: () => void;
  onDelete?: () => void;
};

function RowContent({
  title,
  scheduleSummary,
  enabled,
  expired,
  handle,
  onToggle,
  onDelete,
  mobile = false,
  editable = false,
}: RowContentProps) {
  // 手機：44px 觸控目標、不顯示 tooltip（觸控沒有 hover，點了只會閃一下）
  const iconSize = mobile ? 'xl' : undefined;
  const glyph = mobile ? 18 : 14;
  // 用 span：<button> 裡只能放行內元素
  const titleText = mobile ? (
    <Text component="span" display="block" fw={600} lineClamp={2}>
      {title}
    </Text>
  ) : (
    <Text component="span" display="block" fw={600} truncate>
      {title}
    </Text>
  );
  return (
    <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
      {/* grip 放最左邊，cursor 抓著時卡片從 grip 往右延伸，跟閱讀方向一致 */}
      {handle}
      <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
        <Group gap="xs" wrap="nowrap">
          {editable ? (
            // 標題是列的「編輯」按鈕：鍵盤 Tab 聚焦（整列會框起來）、Enter / Space 開啟。
            // 不把整列設成 role="button"：按鈕的子元素對螢幕閱讀器來說是純展示，列內的啟用、刪除會讀不到
            <UnstyledButton
              data-row-edit
              className="reminder-row-edit"
              aria-label={`編輯提醒「${title}」`}
              style={{ minWidth: 0 }}
            >
              {titleText}
            </UnstyledButton>
          ) : (
            titleText
          )}
          {!enabled ? (
            <Badge variant="light" color="gray" size="sm">
              已停用
            </Badge>
          ) : expired ? (
            <Badge variant="light" color="orange" size="sm">
              已過期
            </Badge>
          ) : null}
        </Group>
        <Text size="xs" c="dimmed">
          {scheduleSummary}
        </Text>
      </Stack>
      <Group gap={mobile ? 0 : 4} wrap="nowrap">
        <Tooltip label={enabled ? '停用提醒' : '啟用提醒'} disabled={mobile}>
          <ActionIcon
            variant="subtle"
            color={enabled ? 'indigo' : 'gray'}
            size={iconSize}
            onClick={onToggle}
            aria-label={enabled ? '停用提醒' : '啟用提醒'}
          >
            {enabled ? <Power size={glyph} /> : <PowerOff size={glyph} />}
          </ActionIcon>
        </Tooltip>
        <Tooltip label="刪除提醒" disabled={mobile}>
          <ActionIcon variant="subtle" color="red" size={iconSize} onClick={onDelete} aria-label="刪除提醒">
            <Trash2 size={glyph} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </Group>
  );
}

export function SortableReminderRow({
  id,
  title,
  scheduleSummary,
  enabled,
  expired,
  onToggle,
  onEdit,
  onDelete,
  mobile = false,
}: SortableProps) {
  // 手機上停用拖曳排序：觸控拖曳跟頁面捲動容易互相搶手勢，長按又不好發現，
  // 排序就留給桌面版做。disabled 讓這一列不能被拖、也不會被當成放置目標。
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: mobile,
  });

  const baseStyle: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : !enabled ? 0.55 : expired ? 0.78 : 1,
  };

  // 列內的標題、啟用、刪除與拖曳把手都是 <button>：只有標題（編輯按鈕）冒上來的點擊會開編輯
  function handleClick(event: MouseEvent<HTMLDivElement>) {
    const control = (event.target as HTMLElement).closest('button');
    const source: RowClickSource =
      control === null || !event.currentTarget.contains(control)
        ? null
        : control.dataset.rowEdit !== undefined
          ? 'edit'
          : 'other';
    if (rowClickOpensEditor(source)) onEdit();
  }

  return (
    <Paper
      ref={setNodeRef}
      className="surface-subtle surface-interactive"
      radius="md"
      p="sm"
      style={isDragging ? { ...baseStyle, ...placeholderStyle } : baseStyle}
      onClick={handleClick}
    >
      <RowContent
        title={title}
        scheduleSummary={scheduleSummary}
        enabled={enabled}
        expired={expired}
        onToggle={onToggle}
        onDelete={onDelete}
        mobile={mobile}
        editable
        handle={
          mobile ? null : (
          <Tooltip label="拖曳調整優先順序（同群組內）">
            <ActionIcon
              variant="subtle"
              color="gray"
              {...attributes}
              {...listeners}
              style={{
                cursor: isDragging ? 'grabbing' : 'grab',
                touchAction: 'none',
              }}
            >
              <GripVertical size={14} />
            </ActionIcon>
          </Tooltip>
          )
        }
      />
    </Paper>
  );
}

export function ReminderRowOverlay({
  title,
  scheduleSummary,
  enabled,
  expired,
}: RowDisplayProps) {
  return (
    <Paper
      className="surface-subtle surface-interactive"
      radius="md"
      p="sm"
      style={{ ...overlayStyle, pointerEvents: 'none' }}
    >
      <RowContent
        title={title}
        scheduleSummary={scheduleSummary}
        enabled={enabled}
        expired={expired}
        handle={
          <ActionIcon
            variant="subtle"
            color="gray"
            style={{ cursor: 'grabbing', touchAction: 'none' }}
            tabIndex={-1}
          >
            <GripVertical size={14} />
          </ActionIcon>
        }
      />
    </Paper>
  );
}
