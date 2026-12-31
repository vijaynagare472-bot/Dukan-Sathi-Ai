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
    if (dbUser.isSuperAdmin) {
      request.adminCanApprovePush = true;
      return true;
    }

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
    if (permissions.has('*')) {
      request.adminCanApprovePush = true;
      return true;
    }
    request.adminCanApprovePush = permissions.has('notifications:approve');

    const path = String(request.route?.path ?? request.url ?? '').toLowerCase();
    const method = String(request.method ?? 'GET').toUpperCase();
    const write = method !== 'GET';

    // Map every admin route to exact granular permissions (read vs write vs publish vs approve)
    let accepted: string[];
    if (path.includes('admin/marketplace')) {
      if (path.includes('payment-config') && write) {
        accepted = ['ad_payments:write'];
      } else if (path.includes('refunds') && write) {
        accepted = ['ad_refunds:approve'];
      } else if ((path.includes('transactions') || path.includes('payments')) && write) {
        accepted = ['ad_payments:write', 'finance:write'];
      } else if (path.includes('notifications') && write) {
        accepted = ['notifications:publish', 'notifications:approve'];
      } else if ((path.includes('/ads/') || path.includes('/reports/') || path.includes('/comments/') || path.includes('/reviews/')) && write) {
        accepted = ['ads:moderate', 'auctions:write'];
      } else if (path.includes('/config') && write) {
        accepted = ['ui_builder:write', 'ads:moderate'];
      } else if (write) {
        accepted = ['auctions:write', 'ads:moderate'];
      } else {
        accepted = ['marketplace:read', 'analytics:read', 'auctions:write', 'ad_payments:write', 'ads:moderate'];
      }
    } else if (path.includes('notifications') && (path.includes('/approve') || path.includes('/reject') || (path.includes('/settings') && write))) {
      accepted = ['notifications:approve', 'rbac:write'];
    } else if (path.includes('notifications') && write) {
      accepted = ['notifications:publish'];
    } else if (path.includes('notifications')) {
      accepted = ['analytics:read', 'notifications:publish', 'notifications:approve'];
    } else if (path.includes('analytics') || path.includes('overview')) {
      accepted = ['analytics:read'];
    } else if (path.includes('export')) {
      accepted = ['export:read'];
    } else if (path.includes('remote-config/publish') || path.includes('remote-config/rollback') || path.includes('emergency-kill-switch')) {
      accepted = ['ui_builder:publish'];
    } else if (path.includes('remote-config')) {
      accepted = write ? ['ui_builder:write', 'navigation:write'] : ['analytics:read', 'ui_builder:write'];
    } else if (path.includes('pages')) {
      accepted = write ? ['pages:write', 'pages:publish'] : ['analytics:read', 'pages:write'];
    } else if (path.includes('ads') || path.includes('ad-placements')) {
      accepted = write ? ['ads:write'] : ['analytics:read', 'ads:write'];
    } else if (path.includes('banners')) {
      accepted = write ? ['banners:write'] : ['analytics:read', 'banners:write'];
    } else if (path.includes('campaigns') || path.includes('ads') || path.includes('ad-placements')) {
      accepted = write ? ['ads:write', 'banners:write'] : ['analytics:read', 'ads:write', 'banners:write'];
    } else if (path.includes('icons')) {
      accepted = write ? ['features:write', 'ui_builder:write', 'banners:write'] : ['analytics:read', 'features:write', 'ui_builder:write'];
    } else if (path.includes('media-analytics')) {
      accepted = ['analytics:read'];
    } else if (path.includes('themes')) {
      accepted = write ? ['themes:publish'] : ['analytics:read', 'themes:publish'];
    } else if (path.includes('features')) {
      accepted = write ? ['features:write'] : ['analytics:read', 'features:write'];
    } else if (path.includes('users')) {
      accepted = write ? ['users:write'] : ['users:read', 'users:write', 'analytics:read'];
    } else if (path.includes('businesses')) {
      accepted = write ? ['shops:write'] : ['shops:read', 'shops:write', 'analytics:read'];
    } else if (path.includes('staff')) {
      accepted = write ? ['staff:write'] : ['staff:write', 'analytics:read'];
    } else if (path.includes('rbac')) {
      accepted = ['rbac:write'];
    } else if (path.includes('subscriptions') || path.includes('plans') || path.includes('coupons') || path.includes('referrals')) {
      accepted = write ? ['finance:write'] : ['finance:write', 'analytics:read'];
    } else if (path.includes('notifications')) {
      accepted = write ? ['notifications:publish'] : ['analytics:read', 'notifications:publish'];
    } else if (path.includes('cms')) {
      accepted = write ? ['cms:write'] : ['analytics:read', 'cms:write'];
    } else if (path.includes('whatsapp')) {
      accepted = ['whatsapp:read'];
    } else if (path.includes('media')) {
      accepted = write ? ['media:write'] : ['analytics:read', 'media:write'];
    } else if (path.includes('app-versions')) {
      accepted = write ? ['releases:write'] : ['analytics:read', 'releases:write'];
    } else if (path.includes('support')) {
      accepted = write ? ['support:write'] : ['support:write', 'analytics:read'];
    } else if (path.includes('security') || path.includes('audit-logs') || path.includes('system-health') || path.includes('diagnostics')) {
      accepted = ['security:read'];
    } else if (path.includes('backups')) {
      accepted = write ? ['backups:execute'] : ['backups:read', 'backups:execute'];
    } else {
      accepted = ['analytics:read'];
    }

    if (!accepted.some((perm) => permissions.has(perm))) {
      throw new ForbiddenException(`Missing RBAC permission: ${accepted.join(' or ')}`);
    }
    return true;
  }
}
