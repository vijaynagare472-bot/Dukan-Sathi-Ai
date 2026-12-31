import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../common/audit/audit.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { CreateBusinessDto } from './dto/create-business.dto';
import { FirebaseTokenVerifier } from './firebase.service';
import { GoogleTokenVerifier } from './google.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly firebase: FirebaseTokenVerifier,
    private readonly google: GoogleTokenVerifier,
  ) {}

  private hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  private verifyPassword(password: string, storedHash: string): boolean {
    if (storedHash.includes(':')) {
      const [salt, expectedHex] = storedHash.split(':', 2);
      if (!salt || !expectedHex) return false;
      const derived = crypto.scryptSync(password, salt, 64);
      const expected = Buffer.from(expectedHex, 'hex');
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    }
    // Legacy compatibility with pre-hardening static salt records
    const legacy = crypto.scryptSync(password, 'ds', 64);
    const expected = Buffer.from(storedHash, 'hex');
    return legacy.length === expected.length && crypto.timingSafeEqual(legacy, expected);
  }

  private hashRefreshToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  private async issueSession(
    user: {
      id: string;
      email: string | null;
      phone: string | null;
      displayName: string | null;
      avatarUrl: string | null;
      isSuperAdmin: boolean;
    },
    businessId: string | null,
    role: string | null,
    meta?: { ip?: string; userAgent?: string },
  ) {
    const rawRefresh = crypto.randomBytes(48).toString('base64url');
    const refreshDays = Number(this.config.get<string>('REFRESH_TOKEN_DAYS') ?? 30);
    const expiresAt = new Date(Date.now() + refreshDays * 86_400_000);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashRefreshToken(rawRefresh),
        expiresAt,
        ip: meta?.ip,
        userAgent: meta?.userAgent,
      },
    });

    const memberships = await this.prisma.businessMember.findMany({
      where: { userId: user.id, isActive: true, business: { isActive: true } },
      include: {
        business: {
          include: { settings: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const accessToken = this.jwt.sign({
      sub: user.id,
      businessId,
      role,
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      activeBusinessId: businessId,
      activeRole: role,
      hasBusiness: memberships.length > 0,
      user: {
        id: user.id,
        displayName: user.displayName,
        email: user.email,
        phone: user.phone,
        avatarUrl: user.avatarUrl,
        isSuperAdmin: user.isSuperAdmin,
      },
      businesses: memberships.map((m) => ({
        role: m.role,
        ...m.business,
      })),
    };
  }

  async register(dto: RegisterDto) {
    if (!dto.email && !dto.phone) {
      throw new BadRequestException('Either email or phone is required.');
    }
    const passwordHash = this.hashPassword(dto.password);
    try {
      const user = await this.prisma.user.create({
        data: {
          phone: dto.phone?.trim() || undefined,
          email: dto.email?.trim().toLowerCase() || undefined,
          displayName: dto.displayName.trim(),
          passwordHash,
        },
        select: {
          id: true,
          email: true,
          phone: true,
          displayName: true,
          isSuperAdmin: true,
          status: true,
          createdAt: true,
        },
      });
      return user;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Account with this email or phone already exists.');
      }
      throw err;
    }
  }

  async createBusiness(userId: string, dto: CreateBusinessDto, meta?: { ip?: string; userAgent?: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('User not active');
    }

    const composedAddress =
      dto.address?.trim() ||
      [dto.city?.trim(), dto.districtName?.trim(), dto.stateName?.trim(), dto.pinCode?.trim()].filter(Boolean).join(', ') ||
      undefined;

    const business = await this.prisma.$transaction(async (tx) => {
      let resolvedGeoId = dto.geoLocationId?.trim() || undefined;
      if (!resolvedGeoId && dto.city?.trim()) {
        const cleanCity = dto.city.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const geo = await tx.geoLocation.findFirst({
          where: {
            level: 'CITY',
            isActive: true,
            OR: [
              { normalizedKey: { endsWith: `:${cleanCity}` } },
              { city: { equals: dto.city.trim(), mode: 'insensitive' } },
            ],
          },
        });
        if (geo) resolvedGeoId = geo.id;
      }

      const created = await tx.business.create({
        data: {
          name: dto.name.trim(),
          ownerUserId: userId,
          businessType: dto.businessType.trim(),
          firstName: dto.firstName?.trim() || user.firstName,
          middleName: dto.middleName?.trim() || user.middleName,
          lastName: dto.lastName?.trim() || user.lastName,
          ownerMobile: dto.ownerMobile?.trim() || user.phone,
          stateName: dto.stateName?.trim(),
          districtName: dto.districtName?.trim(),
          villageName: dto.villageName?.trim(),
          geoLocationId: resolvedGeoId,
          city: dto.city?.trim(),
          pinCode: dto.pinCode?.trim(),
          address: composedAddress,
          gstin: dto.gstin?.trim().toUpperCase() || undefined,
          upiId: dto.upiId?.trim() || undefined,
        },
      });
      await tx.businessMember.create({
        data: { businessId: created.id, userId, role: 'OWNER' },
      });
      await tx.businessSetting.create({
        data: {
          businessId: created.id,
          language: (dto.language || 'hi').trim().toLowerCase(),
        },
      });
      await tx.subscription.create({
        data: {
          businessId: created.id,
          userId,
          plan: 'FREE',
          status: 'ACTIVE',
          startsAt: new Date(),
        },
      });
      return created;
    });

    await this.audit.log({
      businessId: business.id,
      userId,
      action: 'CREATE',
      entityType: 'Business',
      entityId: business.id,
      after: { name: business.name, businessType: business.businessType },
    });

    const session = await this.issueSession(user, business.id, 'OWNER', meta);
    return { business, ...session };
  }

  async login(dto: LoginDto, meta?: { ip?: string; userAgent?: string }) {
    const id = dto.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ phone: id }, { email: id.toLowerCase() }] },
    });
    if (!user?.passwordHash || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!this.verifyPassword(dto.password, user.passwordHash)) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Upgrade legacy static salt hashes seamlessly on successful login
    if (!user.passwordHash.includes(':')) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: this.hashPassword(dto.password) },
      });
    }

    const membership = await this.prisma.businessMember.findFirst({
      where: { userId: user.id, isActive: true, business: { isActive: true } },
      orderBy: { createdAt: 'asc' },
    });

    await this.audit.log({
      userId: user.id,
      businessId: membership?.businessId,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
    });

    return this.issueSession(user, membership?.businessId ?? null, membership?.role ?? null, meta);
  }

  async googleLogin(idToken: string, meta?: { ip?: string; userAgent?: string }) {
    const profile = await this.google.verify(idToken);
    let user = await this.prisma.user.findFirst({
      where: { OR: [{ googleSub: profile.sub }, { email: profile.email }] },
    });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          googleSub: profile.sub,
          email: profile.email,
          displayName: profile.name || profile.email.split('@')[0],
          firstName: profile.givenName,
          lastName: profile.familyName,
          avatarUrl: profile.picture,
        },
      });
    } else {
      if (user.status !== 'ACTIVE') {
        throw new ForbiddenException('Account is disabled.');
      }
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleSub: user.googleSub ?? profile.sub,
          email: user.email ?? profile.email,
          displayName: user.displayName || profile.name,
          avatarUrl: profile.picture || user.avatarUrl,
        },
      });
    }

    const membership = await this.prisma.businessMember.findFirst({
      where: { userId: user.id, isActive: true, business: { isActive: true } },
      orderBy: { createdAt: 'asc' },
    });

    await this.audit.log({
      userId: user.id,
      businessId: membership?.businessId,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
      after: { provider: 'google', email: user.email },
    });

    return this.issueSession(user, membership?.businessId ?? null, membership?.role ?? null, meta);
  }

  async firebaseLogin(idToken: string, meta?: { ip?: string; userAgent?: string }) {
    const decoded = await this.firebase.verifyIdToken(idToken);
    const verifiedEmail = decoded.emailVerified ? decoded.email : undefined;
    let user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { firebaseUid: decoded.uid },
          ...(verifiedEmail ? [{ email: verifiedEmail }] : []),
          ...(decoded.phone ? [{ phone: decoded.phone }] : []),
        ],
      },
    });
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          firebaseUid: decoded.uid,
          phone: decoded.phone,
          email: verifiedEmail,
          displayName: decoded.name ?? verifiedEmail?.split('@')[0] ?? decoded.phone ?? decoded.uid,
          avatarUrl: decoded.picture,
        },
      });
    } else {
      if (user.status !== 'ACTIVE') {
        throw new ForbiddenException('Account is disabled.');
      }
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          firebaseUid: user.firebaseUid ?? decoded.uid,
          email: user.email ?? verifiedEmail,
          displayName: user.displayName || decoded.name,
          avatarUrl: decoded.picture || user.avatarUrl,
        },
      });
    }

    const membership = await this.prisma.businessMember.findFirst({
      where: { userId: user.id, isActive: true, business: { isActive: true } },
      orderBy: { createdAt: 'asc' },
    });

    await this.audit.log({
      userId: user.id,
      businessId: membership?.businessId,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
      after: { provider: 'firebase', email: user.email },
    });

    return this.issueSession(user, membership?.businessId ?? null, membership?.role ?? null, meta);
  }

  async switchBusiness(userId: string, businessId: string, meta?: { ip?: string; userAgent?: string }) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('User inactive');
    }
    const membership = await this.prisma.businessMember.findUnique({
      where: { businessId_userId: { businessId, userId } },
      include: { business: true },
    });
    if (!membership || !membership.isActive || !membership.business.isActive) {
      throw new ForbiddenException('Not an active member of this business');
    }
    return this.issueSession(user, businessId, membership.role, meta);
  }

  async refreshTokens(rawRefreshToken: string, meta?: { ip?: string; userAgent?: string }) {
    const tokenHash = this.hashRefreshToken(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing || existing.revokedAt || existing.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token invalid or expired');
    }
    if (existing.user.status !== 'ACTIVE') {
      throw new UnauthorizedException('User inactive');
    }

    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    const membership = await this.prisma.businessMember.findFirst({
      where: { userId: existing.userId, isActive: true, business: { isActive: true } },
      orderBy: { createdAt: 'asc' },
    });

    return this.issueSession(
      existing.user,
      membership?.businessId ?? null,
      membership?.role ?? null,
      meta,
    );
  }

  async logout(rawRefreshToken: string) {
    const tokenHash = this.hashRefreshToken(rawRefreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }
}
