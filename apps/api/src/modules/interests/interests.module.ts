import { Controller, Delete, Get, HttpCode, Module, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { reportProfileSchema, sendInterestSchema } from '@vivahaa/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../../common/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { MessagingModule } from '../messaging/messaging.module';
import { ProfilesModule } from '../profiles/profiles.controller';
import { InterestsService } from './interests.service';

const listSchema = z.object({
  status: z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(48).default(12),
});
const shortlistSchema = z.object({ note: z.string().trim().max(200).optional() });

@ApiTags('Interests & connections')
@Roles('CUSTOMER')
@Controller()
export class InterestsController {
  constructor(private readonly interests: InterestsService) {}

  @Post('interests')
  @ApiZodBody(sendInterestSchema)
  send(@CurrentUser() user: AuthUser, @ZBody(sendInterestSchema) body: z.infer<typeof sendInterestSchema>) {
    return this.interests.send(user.id, body.toProfileId, body.message);
  }

  @Get('interests/received')
  @ApiZodQuery(listSchema)
  received(@CurrentUser() user: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.interests.list(user.id, 'received', q.status, q.page, q.pageSize);
  }

  @Get('interests/sent')
  @ApiZodQuery(listSchema)
  sent(@CurrentUser() user: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.interests.list(user.id, 'sent', q.status, q.page, q.pageSize);
  }

  @Get('interests/counts')
  counts(@CurrentUser() user: AuthUser) {
    return this.interests.counts(user.id);
  }

  @Post('interests/:id/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.interests.accept(user.id, id);
  }

  @Post('interests/:id/decline')
  @HttpCode(200)
  decline(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.interests.decline(user.id, id);
  }

  @Post('interests/:id/withdraw')
  @HttpCode(200)
  withdraw(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.interests.withdraw(user.id, id);
  }

  @Get('shortlist')
  @ApiZodQuery(listSchema)
  shortlist(@CurrentUser() user: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.interests.shortlist(user.id, q.page, q.pageSize);
  }

  @Post('shortlist/:profileId')
  @ApiZodBody(shortlistSchema)
  addShortlist(@CurrentUser() user: AuthUser, @Param('profileId') profileId: string, @ZBody(shortlistSchema) body: z.infer<typeof shortlistSchema>) {
    return this.interests.addShortlist(user.id, profileId, body.note);
  }

  @Delete('shortlist/:profileId')
  removeShortlist(@CurrentUser() user: AuthUser, @Param('profileId') profileId: string) {
    return this.interests.removeShortlist(user.id, profileId);
  }

  @Get('blocks')
  blocked(@CurrentUser() user: AuthUser) {
    return this.interests.blocked(user.id);
  }

  @Post('blocks/:profileId')
  @HttpCode(200)
  block(@CurrentUser() user: AuthUser, @Param('profileId') profileId: string) {
    return this.interests.block(user.id, profileId);
  }

  @Delete('blocks/:profileId')
  unblock(@CurrentUser() user: AuthUser, @Param('profileId') profileId: string) {
    return this.interests.unblock(user.id, profileId);
  }

  @Post('profiles/:id/report')
  @ApiZodBody(reportProfileSchema)
  report(@CurrentUser() user: AuthUser, @Param('id') id: string, @ZBody(reportProfileSchema) body: z.infer<typeof reportProfileSchema>) {
    return this.interests.report(user.id, id, body.reason, body.details);
  }
}

@Module({ imports: [ProfilesModule, MessagingModule], controllers: [InterestsController], providers: [InterestsService] })
export class InterestsModule {}
