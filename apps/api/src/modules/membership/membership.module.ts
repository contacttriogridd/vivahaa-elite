import { Controller, Get, Global, Module, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { checkoutSchema, grantSubscriptionSchema, membershipPlanSchema } from '@vivahaa/shared';
import { z } from 'zod';
import { CurrentUser, Public, RequirePermissions, Roles, type AuthUser } from '../../common/decorators';
import { dateRange, pageQuerySchema, paginate, skipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { PaymentsModule } from '../payments/payments.controller';
import { EntitlementsService } from './entitlements.service';
import { MembershipService } from './membership.service';

@ApiTags('Membership')
@Controller('memberships')
export class MembershipController {
  constructor(private readonly membership: MembershipService) {}

  @Public()
  @Get('plans')
  plans() {
    return this.membership.publicPlans();
  }

  @Roles('CUSTOMER')
  @Get('me')
  mine(@CurrentUser() user: AuthUser) {
    return this.membership.mine(user.id);
  }

  /** Creates a Razorpay order. The plan activates only after the server verifies the captured payment. */
  @Roles('CUSTOMER')
  @Post('checkout')
  @ApiZodBody(checkoutSchema)
  checkout(@CurrentUser() user: AuthUser, @ZBody(checkoutSchema) body: z.infer<typeof checkoutSchema>) {
    return this.membership.checkout(user.id, body.planCode);
  }
}

const subListSchema = pageQuerySchema.extend({ planCode: z.string().max(30).optional() });
const cancelSchema = z.object({ reason: z.string().trim().min(5).max(500) });
const planUpdateSchema = membershipPlanSchema.partial();

@ApiTags('Admin · Memberships')
@Roles('STAFF')
@RequirePermissions('MEMBERSHIPS')
@Controller('admin/memberships')
export class AdminMembershipController {
  constructor(private readonly membership: MembershipService, private readonly prisma: PrismaService) {}

  @Get('plans')
  plans() {
    return this.membership.adminPlans();
  }

  @Post('plans')
  @ApiZodBody(membershipPlanSchema)
  create(@CurrentUser() user: AuthUser, @ZBody(membershipPlanSchema) body: z.infer<typeof membershipPlanSchema>) {
    return this.membership.createPlan(user.id, body);
  }

  @Patch('plans/:id')
  @ApiZodBody(planUpdateSchema)
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @ZBody(planUpdateSchema) body: z.infer<typeof planUpdateSchema>) {
    return this.membership.updatePlan(user.id, id, body);
  }

  @Get('subscriptions')
  @ApiZodQuery(subListSchema)
  async subscriptions(@ZQuery(subListSchema) q: z.infer<typeof subListSchema>) {
    const where = {
      ...(q.status ? { status: q.status as never } : { status: { not: 'PENDING_PAYMENT' as const } }),
      ...(q.planCode ? { plan: { code: q.planCode } } : {}),
      ...(q.from || q.to ? { createdAt: dateRange(q.from, q.to) } : {}),
      ...(q.q ? { user: { OR: [{ email: { contains: q.q, mode: 'insensitive' as const } }, { fullName: { contains: q.q, mode: 'insensitive' as const } }] } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.subscription.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q.page, q.pageSize),
        include: { plan: { select: { name: true, code: true } }, user: { select: { id: true, fullName: true, email: true } } },
      }),
      this.prisma.subscription.count({ where }),
    ]);
    return paginate(items, total, q.page, q.pageSize);
  }

  @Post('subscriptions/grant')
  @ApiZodBody(grantSubscriptionSchema)
  grant(@CurrentUser() user: AuthUser, @ZBody(grantSubscriptionSchema) body: z.infer<typeof grantSubscriptionSchema>) {
    return this.membership.grant(user.id, body);
  }

  @Post('subscriptions/:id/cancel')
  @ApiZodBody(cancelSchema)
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string, @ZBody(cancelSchema) body: z.infer<typeof cancelSchema>) {
    return this.membership.cancel(user.id, id, body.reason);
  }
}

@Global()
@Module({
  imports: [PaymentsModule],
  controllers: [MembershipController, AdminMembershipController],
  providers: [MembershipService, EntitlementsService],
  exports: [MembershipService, EntitlementsService],
})
export class MembershipModule {}
