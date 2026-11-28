import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { RuleMode, ScheduleType } from '../common/enums';
import { CreateReminderDto } from './dto/create-reminder.dto';

export function validateReminderInput(
  dto: CreateReminderDto,
  opts?: { confirmedMonthDays?: number[] },
) {
  if (dto.scheduleType === ScheduleType.ONE_TIME && !dto.oneTimeAt) {
    throw new BadRequestException('單次提醒必須提供 oneTimeAt');
  }

  if (
    dto.scheduleType === ScheduleType.RECURRING &&
    (!dto.recurrenceRules || dto.recurrenceRules.length === 0)
  ) {
    throw new BadRequestException('重複提醒必須至少提供一條 recurrenceRules');
  }

  if (dto.scheduleType === ScheduleType.RECURRING && dto.recurrenceRules) {
    for (const rule of dto.recurrenceRules) {
      if (rule.ruleMode === RuleMode.DAILY_TIME) {
        if (!rule.timeOfDay) {
          throw new BadRequestException('daily_time 必須提供 timeOfDay');
        }
      }

      if (rule.ruleMode === RuleMode.WEEKLY_DAY) {
        if (!rule.weekDays || rule.weekDays.length === 0) {
          throw new BadRequestException('weekly_day 必須選擇至少一個星期');
        }
        if (!rule.timeOfDay) {
          throw new BadRequestException('weekly_day 必須提供 timeOfDay');
        }
      }

      if (rule.ruleMode === RuleMode.MONTHLY_DAY) {
        if (!rule.monthDay) {
          throw new BadRequestException('monthly_day 必須提供 monthDay');
        }
        if (!rule.timeOfDay) {
          throw new BadRequestException('monthly_day 必須提供 timeOfDay');
        }
        const alreadyConfirmed =
          opts?.confirmedMonthDays?.includes(rule.monthDay) ?? false;
        if (
          rule.monthDay >= 29 &&
          !dto.skipShortMonthConfirmation &&
          !alreadyConfirmed
        ) {
          // 用 409 Conflict + 顯式 body shape，前端只要看 status 與 code 即可；
          // 避免依賴 BadRequestException 內部序列化格式（不同 NestJS 版本可能不同）
          throw new HttpException(
            {
              code: 'SHORT_MONTH_CONFIRMATION_REQUIRED',
              message:
                '若遇到沒有該日期的月份，此月份將跳過提醒，是否確定繼續？',
            },
            HttpStatus.CONFLICT,
          );
        }
      }

      if (rule.ruleMode === RuleMode.INTERVAL) {
        if (
          !rule.intervalMinutes ||
          rule.intervalMinutes < 1 ||
          rule.intervalMinutes > 1440
        ) {
          throw new BadRequestException(
            'interval 必須提供 intervalMinutes（1~1440 分鐘）',
          );
        }
        const hasFrom = !!rule.activeFrom;
        const hasUntil = !!rule.activeUntil;
        if (hasFrom !== hasUntil) {
          throw new BadRequestException(
            'interval 限定時段需同時提供 activeFrom 與 activeUntil',
          );
        }
        if (hasFrom && hasUntil && rule.activeFrom! >= rule.activeUntil!) {
          throw new BadRequestException(
            'interval activeFrom 必須早於 activeUntil（不支援跨夜）',
          );
        }
      }
    }
  }
}
