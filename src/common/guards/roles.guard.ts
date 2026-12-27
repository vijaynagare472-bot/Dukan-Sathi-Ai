import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { ROLES_KEY } from '../decorators/roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user as { userId?: string; businessId?: string | null; role?: string | null } | undefined;
    if (!user?.userId || !user.businessId) {
      throw new ForbiddenException('Active business context required.');
    }

    const membership = await this.prisma.businessMember.findUnique({
      where: { businessId_userId: { businessId: user.businessId, userId: user.userId } },
      include: { business: { select: { isActive: true } } },
    });
    if (!membership || !membership.isActive || !membership.business?.isActive) {
      throw new ForbiddenException('Not an active member of this business.');
    }
    user.role = membership.role;

    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    if (!required.includes(membership.role)) {
      throw new ForbiddenException(`Requires role: ${required.join(', ')}`);
    }
    return true;
  }
}
