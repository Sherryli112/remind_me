import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SchedulerService } from '../scheduler/scheduler.service';
import { AccountDataBodyDto } from './dto/account-data.dto';
import { normalizeTimeZone } from '../common/timezone';
import { validateAccountData } from './account-data.validation';

export type ReplaceAccountDataResult = {
  groups: number;
  reminders: number;
  displaySetting: boolean;
  timezone: string;
};

const CLOUD_DATA_CHANGED_BODY = {
  code: 'CLOUD_DATA_CHANGED',
  message: '雲端資料在確認後有變動，請重新確認',
} as const;

@Injectable()
export class AccountDataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: SchedulerService,
  ) {}

  async validate(body: AccountDataBodyDto): Promise<{ ok: true }> {
    await validateAccountData(body);
    return { ok: true };
  }

  /** 以請求內容整批取代這個使用者的雲端資料；任何一步失敗都整個 rollback。 */
  async replace(
    userId: string,
    body: AccountDataBodyDto,
  ): Promise<ReplaceAccountDataResult> {
    const data = await validateAccountData(body);
    const expected = data.expected;
    if (!expected) {
      throw new BadRequestException('缺少 expected（雲端資料確認狀態）');
    }

    // id 先在程式裡產生，才能用 createMany 並建立 key → 新 id 對照
    const groupIds = new Map<string, string>();
    const groupRows = data.groups.map((g, index) => {
      const id = randomUUID();
      groupIds.set(g.key, id);
      return { id, name: g.name, index };
    });
    const baseTime = Date.now();

    const timezone = normalizeTimeZone(data.timezone) ?? data.timezone;
    const oldReminderIds = await this.prisma.$transaction(
      async (tx) => {
        // 1. 確認雲端資料沒有在使用者確認後變動
        const [reminderCount, groupCount, latest] = await Promise.all([
          tx.reminder.count({ where: { userId } }),
          tx.group.count({ where: { userId } }),
          tx.reminder.aggregate({
            where: { userId },
            _max: { updatedAt: true },
          }),
        ]);
        const latestMs = latest._max.updatedAt?.getTime() ?? null;
        const expectedMs =
          expected.latestReminderUpdatedAt === null
            ? null
            : new Date(expected.latestReminderUpdatedAt).getTime();
        if (
          reminderCount !== expected.reminderCount ||
          groupCount !== expected.groupCount ||
          latestMs !== expectedMs
        ) {
          throw new ConflictException(CLOUD_DATA_CHANGED_BODY);
        }

        // 2. 記下舊提醒 id（commit 後清 scheduler 狀態用）
        const old = await tx.reminder.findMany({
          where: { userId },
          select: { id: true },
        });

        // 3. 刪除這個使用者的提醒（規則 cascade）與群組
        // 刪除筆數必須等於 expected：READ COMMITTED 下，檢查之後才 commit 的
        // 資料會讓筆數對不上，此時丟 409 讓整個 transaction rollback
        const deletedReminders = await tx.reminder.deleteMany({
          where: { userId },
        });
        const deletedGroups = await tx.group.deleteMany({ where: { userId } });
        if (
          deletedReminders.count !== expected.reminderCount ||
          deletedGroups.count !== expected.groupCount
        ) {
          throw new ConflictException(CLOUD_DATA_CHANGED_BODY);
        }

        // 4. 群組：createdAt 依陣列順序遞增，雲端依 createdAt 排序時順序才會一致
        await tx.group.createMany({
          data: groupRows.map((g) => ({
            id: g.id,
            name: g.name,
            userId,
            createdAt: new Date(baseTime + g.index),
          })),
        });

        // 5. 提醒與重複規則
        const reminderRows: Prisma.ReminderCreateManyInput[] = [];
        const ruleRows: Prisma.RecurrenceRuleCreateManyInput[] = [];
        for (const [index, r] of data.reminders.entries()) {
          const id = randomUUID();
          reminderRows.push({
            id,
            userId,
            title: r.title,
            content: r.content ?? '',
            enabled: r.enabled ?? true,
            scheduleType:
              r.scheduleType as Prisma.ReminderCreateManyInput['scheduleType'],
            oneTimeAt: r.oneTimeAt ? new Date(r.oneTimeAt) : null,
            autoCloseEnabled: r.autoCloseEnabled ?? false,
            autoCloseSeconds: r.autoCloseSeconds ?? 60,
            snoozeDefaultSeconds: r.snoozeDefaultSeconds ?? 300,
            endAt: r.endAt ? new Date(r.endAt) : null,
            maxOccurrences: r.maxOccurrences ?? null,
            fireCount: r.fireCount ?? 0,
            sortOrder: index,
            groupId: r.groupKey ? (groupIds.get(r.groupKey) ?? null) : null,
          });
          for (const rule of r.recurrenceRules ?? []) {
            ruleRows.push({
              id: randomUUID(),
              reminderId: id,
              ruleMode:
                rule.ruleMode as Prisma.RecurrenceRuleCreateManyInput['ruleMode'],
              monthDay: rule.monthDay ?? null,
              weekDays: rule.weekDays ?? [],
              timeOfDay: rule.timeOfDay ?? null,
              intervalMinutes: rule.intervalMinutes ?? null,
              activeFrom: rule.activeFrom ?? null,
              activeUntil: rule.activeUntil ?? null,
            });
          }
        }
        await tx.reminder.createMany({ data: reminderRows });
        await tx.recurrenceRule.createMany({ data: ruleRows });

        // 6. 顯示設定：完整取代，targetScreenId 沒帶或空字串都存成 null；MascotImage 不動
        if (data.displaySetting) {
          const ds = data.displaySetting;
          const fields = {
            size: ds.size,
            theme: ds.theme,
            corner: ds.corner,
            showContent: ds.showContent,
            mascotMode: ds.mascotMode,
            mascotIcon: ds.mascotIcon,
            targetScreenId: ds.targetScreenId || null,
          };
          await tx.displaySetting.upsert({
            where: { userId },
            create: { userId, ...fields },
            update: fields,
          });
        }

        // 7. 時區
        await tx.user.update({
          where: { id: userId },
          data: { timezone: timezone },
        });

        return old.map((r) => r.id);
      },
      { timeout: 20_000 },
    );

    // transaction 已 commit：清掉被刪除的提醒留在記憶體裡的狀態與裝置佇列
    for (const id of oldReminderIds) this.scheduler.forgetReminder(id);
    this.scheduler.forgetUserQueues(userId);

    return {
      groups: data.groups.length,
      reminders: data.reminders.length,
      displaySetting: data.displaySetting !== null,
      timezone: timezone,
    };
  }
}
