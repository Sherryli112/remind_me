import { ConflictException, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../app.setup';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RuleMode, ScheduleType } from '../common/enums';
import { PrismaService } from '../prisma/prisma.service';
import { SchedulerService } from '../scheduler/scheduler.service';
import { AccountDataController } from './account-data.controller';
import { AccountDataService } from './account-data.service';

const SECRET = 'test-secret-test-secret-test-secret-0000';

function validReminders(): Record<string, unknown>[] {
  return [
    {
      title: '喝水',
      scheduleType: ScheduleType.RECURRING,
      groupKey: 'g1',
      fireCount: 2,
      recurrenceRules: [{ ruleMode: RuleMode.DAILY_TIME, timeOfDay: '09:45' }],
    },
    {
      title: '開會',
      scheduleType: ScheduleType.ONE_TIME,
      oneTimeAt: '2026-12-01T01:00:00.000Z',
      groupKey: null,
    },
  ];
}

function validBody(): Record<string, any> {
  return {
    groups: [{ key: 'g1', name: '工作' }],
    reminders: validReminders(),
    timezone: 'Asia/Taipei',
  };
}

describe('AccountData HTTP 層', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let service: AccountDataService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: SECRET,
          signOptions: { expiresIn: '15m', algorithm: 'HS256' },
        }),
      ],
      controllers: [AccountDataController],
      providers: [
        AccountDataService,
        { provide: PrismaService, useValue: {} },
        { provide: SchedulerService, useValue: {} },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    const nestApp = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(nestApp);
    await nestApp.init();
    app = nestApp;
    jwt = moduleRef.get(JwtService);
    service = moduleRef.get(AccountDataService);
  });

  afterEach(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();
  const auth = () => `Bearer ${jwt.sign({ sub: 'user-123' })}`;

  it('沒帶 token → 兩個端點都 401', async () => {
    await request(server()).post('/account/data/validate').send({}).expect(401);
    await request(server()).put('/account/data').send({}).expect(401);
  });

  it('validate：reminders 元素帶 groupKey、fireCount 的合格資料 → 200 { ok: true }（全域 pipe 不會擋或刪掉元素欄位）', async () => {
    await request(server())
      .post('/account/data/validate')
      .set('Authorization', auth())
      .send(validBody())
      .expect(200, { ok: true });
  });

  it('validate：不合格 → 400，body.code === "INVALID_ACCOUNT_DATA"，body.errors[0].index 正確', async () => {
    const body = validBody();
    delete body.reminders[1].oneTimeAt;
    const res = await request(server())
      .post('/account/data/validate')
      .set('Authorization', auth())
      .send(body)
      .expect(400);
    expect(res.body.code).toBe('INVALID_ACCOUNT_DATA');
    expect(res.body.errors[0].index).toBe(1);
  });

  it('validate：timezone 不是 IANA → 400', async () => {
    await request(server())
      .post('/account/data/validate')
      .set('Authorization', auth())
      .send({ ...validBody(), timezone: 'Mars/Olympus' })
      .expect(400);
  });

  it("validate：expected.latestReminderUpdatedAt 不是日期字串（例如 'not-a-date'）→ 400", async () => {
    await request(server())
      .post('/account/data/validate')
      .set('Authorization', auth())
      .send({
        ...validBody(),
        expected: {
          reminderCount: 0,
          groupCount: 0,
          latestReminderUpdatedAt: 'not-a-date',
        },
      })
      .expect(400);
  });

  it('約 300KB 的請求（1000 則、content 各 250 字）→ 不是 413', async () => {
    const reminders = Array.from({ length: 1000 }, (_, i) => ({
      title: `提醒 ${i}`,
      content: 'x'.repeat(250),
      scheduleType: ScheduleType.ONE_TIME,
      oneTimeAt: '2026-12-01T01:00:00.000Z',
    }));
    const res = await request(server())
      .post('/account/data/validate')
      .set('Authorization', auth())
      .send({ groups: [], reminders, timezone: 'Asia/Taipei' });
    expect(res.status).not.toBe(413);
  });

  it('超過 2mb 的請求 → 413（body 大小上限仍有效）', async () => {
    const res = await request(server())
      .post('/account/data/validate')
      .set('Authorization', auth())
      .send({ ...validBody(), padding: 'x'.repeat(2 * 1024 * 1024 + 1) });
    expect(res.status).toBe(413);
  });

  it('PUT：service 回傳結果 → 200 並以 (userId, body) 呼叫 replace', async () => {
    const result = {
      groups: 1,
      reminders: 2,
      displaySetting: false,
      timezone: 'Asia/Taipei',
    };
    const spy = jest.spyOn(service, 'replace').mockResolvedValue(result);
    const body = {
      ...validBody(),
      expected: {
        reminderCount: 0,
        groupCount: 0,
        latestReminderUpdatedAt: null,
      },
    };
    const res = await request(server())
      .put('/account/data')
      .set('Authorization', auth())
      .send(body)
      .expect(200);
    expect(res.body).toEqual(result);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe('user-123');
    expect(spy.mock.calls[0][1]).toMatchObject(body);
  });

  it('PUT：service 丟 CLOUD_DATA_CHANGED → 409 且 body.code 正確', async () => {
    jest.spyOn(service, 'replace').mockRejectedValue(
      new ConflictException({
        code: 'CLOUD_DATA_CHANGED',
        message: '雲端資料在確認後有變動，請重新確認',
      }),
    );
    const res = await request(server())
      .put('/account/data')
      .set('Authorization', auth())
      .send(validBody())
      .expect(409);
    expect(res.body.code).toBe('CLOUD_DATA_CHANGED');
  });
});
