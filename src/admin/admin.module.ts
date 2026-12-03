import { CanActivate, Controller, Get, Param, Patch, Query, UseGuards, ExecutionContext } from '@nestjs/common';
import { ForbiddenException, Injectable, Module, SetMetadata, UseInterceptors } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../common/authenticated-user';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser;
    const dbUser = await this.prisma.user.findUnique({ where: { id: user.userId } });
    if (!dbUser?.isSuperAdmin) {
      throw new ForbiddenException('Super admin access required');
    }
    return true;
  }
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async overview() {
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [totalBusinesses, activeBusinesses, totalUsers, activeSubs, revenue, aiMessagesToday] =
      await Promise.all([
        this.prisma.business.count(),
        this.prisma.business.count({ where: { isActive: true } }),
        this.prisma.user.count({ where: { status: 'ACTIVE' } }),
        this.prisma.subscription.findMany({ where: { status: 'ACTIVE' }, select: { plan: true } }),
        this.prisma.paymentRecord.aggregate({
          where: { status: 'PAID' },
          _sum: { amount: true },
        }),
        this.prisma.aiConversation.count({ where: { createdAt: { gte: dayStart }, role: 'USER' } }),
      ]);

    const byPlan: Record<string, number> = {};
    for (const s of activeSubs) {
      byPlan[s.plan] = (byPlan[s.plan] ?? 0) + 1;
    }

    return {
      totalBusinesses,
      activeBusinesses,
      inactiveBusinesses: totalBusinesses - activeBusinesses,
      totalUsers,
      activeSubscriptions: activeSubs.length,
      subscriptionsByPlan: byPlan,
      revenueCollected: Number(revenue._sum.amount ?? 0),
      aiMessagesToday,
    };
  }

  listBusinesses(search?: string) {
    return this.prisma.business.findMany({
      where: search ? { name: { contains: search, mode: 'insensitive' } } : {},
      include: {
        members: { where: { role: 'OWNER' }, select: { user: { select: { phone: true, displayName: true } } } },
        subscriptions: { where: { status: 'ACTIVE' }, select: { plan: true, endsAt: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async setBusinessActive(id: string, isActive: boolean) {
    return this.prisma.business.update({ where: { id }, data: { isActive } });
  }

  listUsers() {
    return this.prisma.user.findMany({
      select: { id: true, phone: true, email: true, displayName: true, isSuperAdmin: true, status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async aiUsage(days: number) {
    const now = new Date();
    const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
    const byDay = await this.prisma.aiConversation.groupBy({
      by: ['role'],
      where: { createdAt: { gte: since } },
      _count: true,
    });
    const topBusinesses = await this.prisma.aiConversation.groupBy({
      by: ['businessId'],
      where: { createdAt: { gte: since }, role: 'USER' },
      _count: true,
      orderBy: { _count: { businessId: 'desc' } },
      take: 10,
    });
    return { since, byDay, topBusinesses };
  }

  auditLogs(take: number) {
    return this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take,
    });
  }
}

@Controller('admin')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  @Get('businesses')
  businesses(@Query('search') search?: string) {
    return this.admin.listBusinesses(search);
  }

  @Patch('businesses/:id/status')
  setBusinessStatus(@Param('id') id: string, @Query('active') active: string) {
    return this.admin.setBusinessActive(id, active === 'true');
  }

  @Get('users')
  users() {
    return this.admin.listUsers();
  }

  @Get('ai-usage')
  aiUsage(@Query('days') days?: string) {
    return this.admin.aiUsage(Number(days ?? 7));
  }

  @Get('audit-logs')
  auditLogs(@Query('take') take?: string) {
    return this.admin.auditLogs(Number(take ?? 100));
  }
}

@Module({
  controllers: [AdminController],
  providers: [AdminService, SuperAdminGuard],
  exports: [AdminService],
})
export class AdminModule {}
