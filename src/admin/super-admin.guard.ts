import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuthenticatedUser } from '../common/authenticated-user';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;
    if (!user?.userId) throw new ForbiddenException('Authentication required');
    const dbUser = await this.prisma.user.findUnique({ where: { id: user.userId } });
    if (!dbUser || dbUser.status !== 'ACTIVE') {
      throw new ForbiddenException('Active admin account required');
    }
    if (dbUser.isSuperAdmin) return true;

    // Also allow delegated RBAC role assignments for active admin staff
    const assignments = await this.prisma.adminRoleAssignment.findMany({
      where: { userId: user.userId },
      include: { role: true },
    });
    if (assignments.length === 0) {
      throw new ForbiddenException('Super admin access required');
    }
    const permissions = new Set<string>();
    for (const a of assignments) {
      const list = Array.isArray(a.role.permissionsJson) ? (a.role.permissionsJson as string[]) : [];
      for (const p of list) permissions.add(p);
    }
    if (permissions.has('*')) return true;

    // Map route prefix/method to required granular permission
    const path = String(request.route?.path ?? request.url ?? '').toLowerCase();
    const method = String(request.method ?? 'GET').toUpperCase();
    const write = method !== 'GET';
    const required =
      path.includes('analytics') || path.includes('overview') ? 'analytics:read'
      : path.includes('export') ? 'export:read'
      : path.includes('remote-config') ? (write ? 'ui_builder:write' : 'analytics:read')
      : path.includes('pages') ? (write ? 'pages:write' : 'analytics:read')
      : path.includes('ads') || path.includes('ad-placements') ? (write ? 'ads:write' : 'analytics:read')
      : path.includes('banners') ? (write ? 'banners:write' : 'analytics:read')
      : path.includes('themes') ? (write ? 'themes:publish' : 'analytics:read')
      : path.includes('features') ? (write ? 'features:write' : 'analytics:read')
      : path.includes('users') ? (write ? 'users:write' : 'analytics:read')
      : path.includes('businesses') ? (write ? 'shops:write' : 'analytics:read')
      : path.includes('staff') ? (write ? 'staff:write' : 'analytics:read')
      : path.includes('rbac') ? 'rbac:write'
      : path.includes('subscriptions') || path.includes('plans') || path.includes('coupons') ? (write ? 'finance:write' : 'analytics:read')
      : path.includes('notifications') ? (write ? 'notifications:publish' : 'analytics:read')
      : path.includes('cms') ? (write ? 'cms:write' : 'analytics:read')
      : path.includes('media') ? (write ? 'media:write' : 'analytics:read')
      : path.includes('app-versions') ? (write ? 'releases:write' : 'analytics:read')
      : path.includes('support') ? (write ? 'support:write' : 'analytics:read')
      : path.includes('security') || path.includes('audit-logs') || path.includes('system-health') ? 'security:read'
      : path.includes('backups') ? 'backups:execute'
      : 'analytics:read';

    if (!permissions.has(required)) {
      throw new ForbiddenException(`Missing RBAC permission: ${required}`);
    }
    return true;
  }
}
