import { Controller, Delete, Get, Module, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { profileSearchSchema, saveSearchSchema } from '@vivahaa/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../../common/decorators';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { ProfilesModule } from '../profiles/profiles.controller';
import { MatchmakingService } from './matchmaking.service';

const listSchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(48).default(12) });

@ApiTags('Matchmaking')
@Roles('CUSTOMER')
@Controller('matches')
export class MatchmakingController {
  constructor(private readonly matches: MatchmakingService) {}

  @Get('search')
  @ApiZodQuery(profileSearchSchema)
  search(@CurrentUser() user: AuthUser, @ZQuery(profileSearchSchema) q: z.infer<typeof profileSearchSchema>) {
    return this.matches.search(user.id, q);
  }

  @Get('recommended')
  recommended(@CurrentUser() user: AuthUser) {
    return this.matches.recommended(user.id);
  }

  @Post('recommendations/:id/dismiss')
  dismiss(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.matches.dismissRecommendation(user.id, id);
  }

  @Get('latest')
  @ApiZodQuery(listSchema)
  latest(@CurrentUser() user: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.matches.list(user.id, 'latest', q.page, q.pageSize);
  }

  @Get('active')
  @ApiZodQuery(listSchema)
  active(@CurrentUser() user: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.matches.list(user.id, 'active', q.page, q.pageSize);
  }

  @Get('verified')
  @ApiZodQuery(listSchema)
  verified(@CurrentUser() user: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.matches.list(user.id, 'verified', q.page, q.pageSize);
  }

  @Get('nearby')
  @ApiZodQuery(listSchema)
  nearby(@CurrentUser() user: AuthUser, @ZQuery(listSchema) q: z.infer<typeof listSchema>) {
    return this.matches.list(user.id, 'nearby', q.page, q.pageSize);
  }

  @Get('saved-searches')
  saved(@CurrentUser() user: AuthUser) {
    return this.matches.savedSearches(user.id);
  }

  @Post('saved-searches')
  @ApiZodBody(saveSearchSchema)
  save(@CurrentUser() user: AuthUser, @ZBody(saveSearchSchema) body: z.infer<typeof saveSearchSchema>) {
    return this.matches.saveSearch(user.id, body);
  }

  @Delete('saved-searches/:id')
  deleteSaved(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.matches.deleteSearch(user.id, id);
  }

  @Get(':id/compatibility')
  compatibility(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.matches.compatibility(user.id, id);
  }

  @Get(':id/porutham')
  porutham(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.matches.porutham(user.id, id);
  }
}

@Module({ imports: [ProfilesModule], controllers: [MatchmakingController], providers: [MatchmakingService], exports: [MatchmakingService] })
export class MatchmakingModule {}
