import { BadRequestException, HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { UpdateDisplaySettingDto } from '../display-settings/dto/update-display-setting.dto';
import { validateReminderInput } from '../reminders/reminder-validation';
import {
  AccountDataBodyDto,
  ExpectedCloudStateDto,
  ImportGroupDto,
  ImportReminderDto,
} from './dto/account-data.dto';

export const ACCOUNT_DATA_LIMITS = { groups: 200, reminders: 1000 } as const;

export type AccountDataErrorBody = {
  code: 'INVALID_ACCOUNT_DATA';
  message: string;
  errors: { index: number; title: string; messages: string[] }[];
  limitErrors: string[];
};

export type ValidatedAccountData = {
  groups: ImportGroupDto[];
  reminders: ImportReminderDto[];
  displaySetting: UpdateDisplaySettingDto | null;
  timezone: string;
  expected?: ExpectedCloudStateDto;
};

const VALIDATE_OPTIONS = { whitelist: true, forbidNonWhitelisted: true };

/** 攤平巢狀（recurrenceRules）錯誤成 constraints 字串陣列。 */
function flattenErrors(errors: ValidationError[]): string[] {
  const out: string[] = [];
  for (const err of errors) {
    if (err.constraints) out.push(...Object.values(err.constraints));
    if (err.children?.length) out.push(...flattenErrors(err.children));
  }
  return out;
}

async function validateClass<T extends object>(
  cls: new () => T,
  raw: unknown,
): Promise<{ instance: T; messages: string[] }> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { instance: undefined as unknown as T, messages: ['資料格式不正確'] };
  }
  const instance = plainToInstance(cls, raw);
  const errors = await validate(instance, VALIDATE_OPTIONS);
  return { instance, messages: flattenErrors(errors) };
}

export async function validateAccountData(
  body: AccountDataBodyDto,
): Promise<ValidatedAccountData> {
  const limitErrors: string[] = [];
  const errors: AccountDataErrorBody['errors'] = [];

  if (body.groups.length > ACCOUNT_DATA_LIMITS.groups) {
    limitErrors.push(`群組最多 ${ACCOUNT_DATA_LIMITS.groups} 個`);
  }
  if (body.reminders.length > ACCOUNT_DATA_LIMITS.reminders) {
    limitErrors.push(`提醒最多 ${ACCOUNT_DATA_LIMITS.reminders} 則`);
  }

  const groups: ImportGroupDto[] = [];
  const reminders: ImportReminderDto[] = [];

  // 超過上限時不逐則驗證，避免對巨量資料做昂貴的檢查
  if (limitErrors.length === 0) {
    const keys = new Set<string>();
    const names = new Set<string>();
    for (const raw of body.groups) {
      const { instance, messages } = await validateClass(ImportGroupDto, raw);
      if (messages.length > 0) {
        limitErrors.push(`群組資料不合法：${messages.join('、')}`);
        continue;
      }
      if (keys.has(instance.key)) {
        limitErrors.push(`群組 key 重複：${instance.key}`);
      }
      if (names.has(instance.name)) {
        limitErrors.push(`群組名稱重複：${instance.name}`);
      }
      keys.add(instance.key);
      names.add(instance.name);
      groups.push(instance);
    }

    for (const [index, raw] of body.reminders.entries()) {
      const rawTitle = (raw as { title?: unknown } | null)?.title;
      const title = typeof rawTitle === 'string' ? rawTitle : '';
      const { instance, messages } = await validateClass(
        ImportReminderDto,
        raw,
      );

      if (messages.length === 0) {
        if (instance.groupKey != null && !keys.has(instance.groupKey)) {
          messages.push('指定的群組不存在');
        }
        try {
          validateReminderInput({
            ...instance,
            skipShortMonthConfirmation: true,
          });
        } catch (e) {
          if (!(e instanceof HttpException)) throw e;
          const res = e.getResponse();
          messages.push(
            typeof res === 'string'
              ? res
              : String((res as { message?: unknown }).message ?? e.message),
          );
        }
      }

      if (messages.length > 0) errors.push({ index, title, messages });
      else reminders.push(instance);
    }
  }

  let displaySetting: UpdateDisplaySettingDto | null = null;
  if (body.displaySetting !== undefined) {
    const { instance, messages } = await validateClass(
      UpdateDisplaySettingDto,
      body.displaySetting,
    );
    if (messages.length > 0) {
      limitErrors.push(`顯示設定：${messages.join('、')}`);
    } else {
      displaySetting = instance;
    }
  }

  if (errors.length > 0 || limitErrors.length > 0) {
    const errorBody: AccountDataErrorBody = {
      code: 'INVALID_ACCOUNT_DATA',
      message:
        errors.length > 0
          ? `有 ${errors.length} 則提醒無法搬移`
          : '本機資料無法搬移',
      errors,
      limitErrors,
    };
    throw new BadRequestException(errorBody);
  }

  return {
    groups,
    reminders,
    displaySetting,
    timezone: body.timezone,
    expected: body.expected,
  };
}
