import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { AccountDataController } from './account-data.controller';
import { AccountDataService } from './account-data.service';

@Module({
  imports: [PrismaModule, SchedulerModule],
  controllers: [AccountDataController],
  providers: [AccountDataService],
})
export class AccountDataModule {}
