'use client';

import type { ComponentType, CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Select,
  Stack,
  Switch,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { BellRing, CalendarClock, Info, Sparkles } from 'lucide-react';
import type { FormState } from './TaskForm';
import {
  legacyMonitorMigration,
  selectedMonitorValue,
  toMonitorOptions,
  type MonitorInfo,
} from '../lib/monitorOptions';
import { isTauri as runningInTauri } from '../lib/platform';
import { useIsTauri } from '../lib/platformHooks';

export type DisplaySetting = {
  id: string;
  size: 'small' | 'medium' | 'large';
  theme: 'light' | 'dark';
  corner: 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';
  showContent: boolean;
  targetScreenId: string | null;
  mascotMode: 'system' | 'custom';
  mascotIcon: 'bell_ring' | 'sparkles' | 'calendar_clock';
};

type Props = {
  displaySetting: DisplaySetting | null;
  onChange: (next: DisplaySetting) => void;
  onSave: () => void;
  form?: FormState;
  /** 手機排版（寬度 < 768px）：按鈕放大、滿版 */
  mobile?: boolean;
};

const sizeOptions = [
  { value: 'small', label: '小' },
  { value: 'medium', label: '中' },
  { value: 'large', label: '大' },
];

const themeOptions = [
  { value: 'light', label: '亮色' },
  { value: 'dark', label: '暗色' },
];

const cornerOptions = [
  { value: 'top_left', label: '左上' },
  { value: 'top_right', label: '右上' },
  { value: 'bottom_left', label: '左下' },
  { value: 'bottom_right', label: '右下' },
];

const popupWidthMap = { small: 80, medium: 108, large: 140 };

type MascotOption = { value: DisplaySetting['mascotIcon']; label: string; Icon: ComponentType<{ size?: number }> };

const mascotOptions: MascotOption[] = [
  { value: 'bell_ring', label: '鈴鐺', Icon: BellRing },
  { value: 'sparkles', label: '閃光', Icon: Sparkles },
  { value: 'calendar_clock', label: '日曆時鐘', Icon: CalendarClock },
];

function MonitorMockup({
  displaySetting,
  form,
}: {
  displaySetting: DisplaySetting;
  form?: FormState;
}) {
  const MASCOT_ICON_MAP: Record<DisplaySetting['mascotIcon'], React.ElementType> = {
    bell_ring: BellRing,
    sparkles: Sparkles,
    calendar_clock: CalendarClock,
  };
  const MascotIcon = MASCOT_ICON_MAP[displaySetting.mascotIcon];

  const isDark = displaySetting.theme === 'dark';
  const corner = displaySetting.corner;
  const popupW = popupWidthMap[displaySetting.size];

  const popupPos: CSSProperties = {
    position: 'absolute',
    width: popupW,
    ...(corner.includes('top') ? { top: 8 } : { bottom: 8 }),
    ...(corner.includes('left') ? { left: 8 } : { right: 8 }),
  };

  const popupBg = isDark
    ? 'linear-gradient(135deg, rgba(15,23,42,0.94) 0%, rgba(30,27,75,0.86) 100%)'
    : 'rgba(255,255,255,0.94)';
  const titleColor = isDark ? '#f1f5f9' : '#1e293b';
  const subtitleColor = isDark ? '#94a3b8' : '#64748b';
  const popupBorder = isDark
    ? '1px solid rgba(99,102,241,0.38)'
    : '1px solid rgba(199,210,254,0.85)';
  const btnSnoozeBg = isDark ? 'rgba(30,41,59,0.85)' : '#ffffff';
  const btnSnoozeBorder = isDark ? 'rgba(99,102,241,0.4)' : 'rgba(0,0,0,0.14)';
  const btnSnoozeColor = isDark ? '#e2e8f0' : '#374151';

  return (
    <Stack gap={0} align="center">
      {/* Monitor frame */}
      <div
        style={{
          width: '100%',
          maxWidth: 540,
          background: 'linear-gradient(180deg, #3f4756 0%, #2d3542 100%)',
          borderRadius: 12,
          padding: '10px 10px 7px',
          boxShadow:
            '0 0 0 1px rgba(255,255,255,0.06) inset, 0 6px 24px rgba(0,0,0,0.35)',
        }}
      >
        {/* Screen */}
        <div
          style={{
            width: '100%',
            aspectRatio: '16 / 9',
            background: isDark
              ? 'linear-gradient(160deg, #0f172a 0%, #1e1b4b 100%)'
              : 'linear-gradient(160deg, #e8edf5 0%, #d4dae6 100%)',
            borderRadius: 4,
            position: 'relative',
            overflow: 'hidden',
            border: '1px solid rgba(0,0,0,0.2)',
          }}
        >
          {/* Subtle desktop top-bar hint */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: 14,
              background: isDark
                ? 'rgba(15,23,42,0.7)'
                : 'rgba(255,255,255,0.6)',
              borderBottom: isDark
                ? '1px solid rgba(99,102,241,0.15)'
                : '1px solid rgba(0,0,0,0.06)',
            }}
          />

          {/* Mini popup */}
          <div
            style={{
              ...popupPos,
              background: popupBg,
              border: popupBorder,
              borderRadius: 6,
              padding: '5px 7px',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              boxShadow: isDark
                ? '0 8px 24px rgba(0,0,0,0.55)'
                : '0 4px 18px rgba(79,70,229,0.18)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {/* Header: icon + title + close — same row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ color: isDark ? 'rgba(165,180,252,0.9)' : 'rgba(99,102,241,0.8)', flexShrink: 0, display: 'flex' }}>
                <MascotIcon size={8} />
              </span>
              <span
                style={{
                  flex: 1,
                  fontSize: 7.5,
                  fontWeight: 700,
                  color: titleColor,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {form?.title || '提醒標題預覽'}
              </span>
              <span style={{ color: subtitleColor, fontSize: 7, flexShrink: 0 }}>✕</span>
            </div>

            {displaySetting.showContent && (
              <div
                style={{
                  fontSize: 6.5,
                  color: subtitleColor,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {form?.content || '提醒內容說明文字'}
              </div>
            )}

            <div style={{ display: 'flex', gap: 3, marginTop: 2 }}>
              <button
                style={{
                  flex: 1,
                  fontSize: 6.5,
                  padding: '2px 0',
                  border: `1px solid ${btnSnoozeBorder}`,
                  borderRadius: 3,
                  background: btnSnoozeBg,
                  color: btnSnoozeColor,
                  cursor: 'default',
                }}
              >
                延後
              </button>
              <button
                style={{
                  flex: 1,
                  fontSize: 6.5,
                  padding: '2px 0',
                  border: 'none',
                  borderRadius: 3,
                  background: '#6366f1',
                  color: '#ffffff',
                  cursor: 'default',
                }}
              >
                關閉
              </button>
            </div>
          </div>
        </div>

        {/* Bottom bezel */}
        <div style={{ height: 5 }} />
      </div>

      {/* Stand neck */}
      <div
        style={{
          width: 34,
          height: 18,
          background: '#2d3542',
        }}
      />
      {/* Stand base */}
      <div
        style={{
          width: 96,
          height: 8,
          background: '#2d3542',
          borderRadius: '0 0 8px 8px',
          boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
        }}
      />
    </Stack>
  );
}

export function DisplayPanel({ displaySetting, onChange, onSave, form, mobile = false }: Props) {
  // inTauri：是否在桌面 App 裡。瀏覽器（網頁版）不會跳彈窗，只跟桌面 App 有關的選項
  // （目標螢幕、開機自動啟動）整個不顯示，也不呼叫任何 Tauri API。
  const inTauri = useIsTauri();
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [isTauri, setIsTauri] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartLoading, setAutostartLoading] = useState(true);

  useEffect(() => {
    if (!runningInTauri()) return;
    import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<boolean>('get_autostart'))
      .then((v) => setAutostartEnabled(v))
      .catch(() => {})
      .finally(() => setAutostartLoading(false));
  }, []);

  async function handleAutostartToggle(next: boolean) {
    if (!runningInTauri()) return;
    setAutostartLoading(true);
    const prev = autostartEnabled;
    setAutostartEnabled(next);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('set_autostart', { enabled: next });
    } catch {
      setAutostartEnabled(prev);
    } finally {
      setAutostartLoading(false);
    }
  }

  useEffect(() => {
    if (!runningInTauri()) return;
    (async () => {
      try {
        // 不用 availableMonitors()：它只給 Windows 的顯示器名稱，重開機後可能互換
        const { invoke } = await import('@tauri-apps/api/core');
        const list = await invoke<MonitorInfo[]>('list_monitors');
        setIsTauri(true);
        setMonitors(list);
      } catch {
        // Not running in Tauri — leave isTauri false
      }
    })();
  }, []);

  // 舊版存的顯示器名稱，清單載入後換成識別碼（選單上看得到是哪台），下次儲存就完成遷移
  const legacyTarget = displaySetting
    ? legacyMonitorMigration(displaySetting.targetScreenId ?? null, monitors)
    : null;
  useEffect(() => {
    if (displaySetting && legacyTarget) onChange({ ...displaySetting, targetScreenId: legacyTarget });
  }, [legacyTarget, displaySetting, onChange]);

  return (
    <Stack gap="md">
        <div>
          <Title order={3} fw={700} c="indigo.8">
            顯示工具
          </Title>
          <Text size="sm" c="dimmed" mt={4}>
            調整提醒彈窗的尺寸、主題與顯示位置。
          </Text>
        </div>

        {!inTauri ? (
          <Alert variant="light" color="indigo" icon={<Info size={16} />}>
            彈窗提醒會在桌面 App 顯示，網頁版不會跳出提醒。這裡的設定會同步到你的桌面 App。
          </Alert>
        ) : null}

        {!displaySetting ? (
          <Text c="dimmed">尚未載入，請稍候…</Text>
        ) : (
          <>
            <Group grow align="flex-start" wrap="wrap">
              <Select
                label="尺寸"
                data={sizeOptions}
                value={displaySetting.size}
                onChange={(value) =>
                  value
                    ? onChange({ ...displaySetting, size: value as DisplaySetting['size'] })
                    : undefined
                }
                allowDeselect={false}
              />
              <Select
                label="主題"
                data={themeOptions}
                value={displaySetting.theme}
                onChange={(value) =>
                  value
                    ? onChange({ ...displaySetting, theme: value as DisplaySetting['theme'] })
                    : undefined
                }
                allowDeselect={false}
              />
              <Select
                label="角落"
                data={cornerOptions}
                value={displaySetting.corner}
                onChange={(value) =>
                  value
                    ? onChange({ ...displaySetting, corner: value as DisplaySetting['corner'] })
                    : undefined
                }
                allowDeselect={false}
              />
            </Group>

            {/* 螢幕清單只有桌面 App 拿得到；網頁版不顯示，儲存時會原樣保留桌面 App 選的值 */}
            {inTauri ? (
              <Select
                label="目標螢幕"
                description={
                  isTauri
                    ? '選擇彈窗要顯示在哪個螢幕上'
                    : '桌面殼層接通後啟用此欄位；屆時將自動列出可用螢幕供選擇'
                }
                placeholder={isTauri ? '（預設：主螢幕）' : '桌面版啟用後可選'}
                data={toMonitorOptions(monitors)}
                value={selectedMonitorValue(displaySetting.targetScreenId ?? null, monitors)}
                onChange={(value) =>
                  onChange({ ...displaySetting, targetScreenId: value ?? null })
                }
                disabled={!isTauri || monitors.length === 0}
                // 點已選中的項目不清空（要清空用右側的 ×），以免「重選一次」反而變成沒選
                allowDeselect={false}
                clearable
              />
            ) : null}

            <Switch
              size="md"
              labelPosition="left"
              label="在彈窗中顯示內容文字"
              description="勾選：顯示標題 + 內容；取消勾選：只顯示標題。"
              styles={{
                body: { justifyContent: 'space-between', width: '100%' },
                labelWrapper: { flex: 1 },
              }}
              checked={displaySetting.showContent}
              onChange={(event) =>
                onChange({ ...displaySetting, showContent: event.currentTarget.checked })
              }
            />

            <div>
              <Text size="sm" fw={500} mb={6}>
                吉祥物圖示
              </Text>
              <Group gap="sm" grow={mobile}>
                {mascotOptions.map(({ value, label, Icon }) => {
                  const isSelected = displaySetting.mascotIcon === value;
                  return (
                    <UnstyledButton
                      key={value}
                      onClick={() => onChange({ ...displaySetting, mascotIcon: value })}
                      style={{
                        border: `2px solid ${isSelected ? 'var(--mantine-color-indigo-5)' : 'var(--mantine-color-default-border)'}`,
                        borderRadius: 8,
                        padding: '8px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 4,
                        background: isSelected ? 'var(--mantine-color-indigo-0)' : 'transparent',
                        minWidth: 72,
                      }}
                    >
                      <Icon size={20} />
                      <Text size="xs" c={isSelected ? 'indigo' : undefined}>
                        {label}
                      </Text>
                    </UnstyledButton>
                  );
                })}
              </Group>
            </div>

            <MonitorMockup displaySetting={displaySetting} form={form} />

            <Group justify="flex-end" grow={mobile}>
              <Button onClick={onSave} radius="md" size={mobile ? 'md' : undefined}>
                儲存顯示設定
              </Button>
            </Group>
          </>
        )}

        {/* 開機自動啟動是桌面 App 的設定，網頁版不顯示 */}
        {inTauri ? (
          <Stack gap="xs">
            <Text size="sm" fw={600} c="dimmed">
              應用程式設定
            </Text>
            <Switch
              label="開機時自動啟動"
              checked={autostartEnabled}
              disabled={autostartLoading}
              onChange={(event) => void handleAutostartToggle(event.currentTarget.checked)}
            />
          </Stack>
        ) : null}
    </Stack>
  );
}
