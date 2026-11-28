import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IsIanaTimeZone } from '../../common/timezone';
import { CreateReminderDto } from '../../reminders/dto/create-reminder.dto';

export class ImportGroupDto {
  @ApiProperty({ description: '本機群組 id，僅用來對應提醒的 groupKey' })
  @IsString()
  @IsNotEmpty()
  key: string;

  @ApiProperty({ maxLength: 60 })
  @IsString()
  @IsNotEmpty()
  @Length(1, 60)
  name: string;
}

export class ImportReminderDto extends OmitType(CreateReminderDto, [
  'groupId',
  'skipShortMonthConfirmation',
] as const) {
  @ApiPropertyOptional({ nullable: true, description: '對應 groups[].key' })
  @IsOptional()
  @ValidateIf((o) => o.groupKey !== null)
  @IsString()
  groupKey?: string | null;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  fireCount?: number;
}

export class ExpectedCloudStateDto {
  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  reminderCount: number;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  groupCount: number;

  @ApiProperty({ nullable: true, type: String })
  @ValidateIf((o) => o.latestReminderUpdatedAt !== null)
  @IsDateString()
  latestReminderUpdatedAt: string | null;
}

/**
 * 給全域 ValidationPipe 的外層；groups / reminders 的元素刻意不做巢狀驗證，
 * 逐則錯誤由 validateAccountData 產生。
 */
export class AccountDataBodyDto {
  @ApiProperty({ type: [ImportGroupDto] })
  @IsArray()
  groups: unknown[];

  @ApiProperty({ type: [ImportReminderDto] })
  @IsArray()
  reminders: unknown[];

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  displaySetting?: Record<string, unknown>;

  @ApiProperty({ example: 'Asia/Taipei' })
  @IsIanaTimeZone()
  timezone: string;

  @ApiPropertyOptional({ type: ExpectedCloudStateDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ExpectedCloudStateDto)
  expected?: ExpectedCloudStateDto;
}
