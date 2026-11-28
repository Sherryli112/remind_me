import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/current-user.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { AccountDataService } from './account-data.service';
import { AccountDataBodyDto } from './dto/account-data.dto';

@ApiTags('account-data')
@ApiBearerAuth()
@Controller('account/data')
export class AccountDataController {
  constructor(private readonly accountDataService: AccountDataService) {}

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '驗證要搬到雲端的本機資料（不寫入）' })
  validate(@Body() body: AccountDataBodyDto) {
    return this.accountDataService.validate(body);
  }

  @Put()
  @ApiOperation({ summary: '以本機資料整批取代雲端帳號資料' })
  replace(@CurrentUser() user: AuthUser, @Body() body: AccountDataBodyDto) {
    return this.accountDataService.replace(user.id, body);
  }
}
