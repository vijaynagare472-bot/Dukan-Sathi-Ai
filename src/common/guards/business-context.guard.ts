import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Enforces that every tenant-scoped endpoint has an active businessId and active BusinessMember row.
 */
@Injectable()
export class BusinessContextGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user as { userId?: string; businessId?: string | null; role?: string | null } | undefined;

    if (!user?.userId || !user.businessId) {
      throw new ForbiddenException('Active business context required. Select or create a shop first.');
    }

    const membership = await this.prisma.businessMember.findUnique({
      where: {
        businessId_userId: {
          businessId: user.businessId,
          userId: user.userId,
        },
      },
      include: {
        business: { select: { isActive: true } },
      },
    });

    if (!membership || !membership.isActive || !membership.business?.isActive) {
      throw new ForbiddenException('No active membership for this business.');
    }

    user.role = membership.role;
    return true;
  }
}
