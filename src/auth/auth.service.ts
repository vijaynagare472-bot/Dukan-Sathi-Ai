import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../common/audit/audit.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { FirebaseService } from './firebase.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly firebase: FirebaseService,
  ) {}

  async register(dto: RegisterDto) {
    const passwordHash = crypto.scryptSync(dto.password, 'ds', 64).toString('hex');
    const user = this.prisma.user.create({
      data: {
        phone: dto.phone,
        email: dto.email,
        displayName: dto.displayName,
        passwordHash,
      },
    });
    return user;
  }

  async createBusiness(userId: string, name: string, businessType: string) {
    return this.prisma.$transaction(async (tx) => {
      const business = await tx.business.create({
        data: { name, ownerUserId: userId, businessType },
      });
      await tx.businessMember.create({
        data: { businessId: business.id, userId, role: 'OWNER' },
      });
      await tx.businessSetting.create({
        data: { businessId: business.id },
      });
      await tx.subscription.create({
        data: { businessId: business.id, userId, plan: 'FREE', status: 'ACTIVE', startsAt: new Date() },
      });
      return business;
    });
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ phone: dto.identifier }, { email: dto.identifier }] },
    });
    if (!user?.passwordHash) throw new UnauthorizedException('Invalid credentials');

    const hash = crypto.scryptSync(dto.password, 'ds', 64).toString('hex');
    const ok = crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(user.passwordHash));
    if (!ok) throw new UnauthorizedException('Invalid credentials');

    const membership = await this.prisma.businessMember.findFirst({
      where: { userId: user.id, isActive: true },
      orderBy: { createdAt: 'asc' },
    });

    await this.audit.log({
      userId: user.id,
      businessId: membership?.businessId,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
    });

    return {
      accessToken: this.jwt.sign({
        sub: user.id,
        businessId: membership?.businessId ?? null,
        role: membership?.role ?? null,
      }),
      user: { id: user.id, displayName: user.displayName, phone: user.phone },
    };
  }

  async firebaseLogin(idToken: string) {
    const decoded = await this.firebase.verifyIdToken(idToken);
    let user = await this.prisma.user.findFirst({
      where: { OR: [{ firebaseUid: decoded.uid }, ...(decoded.phone ? [{ phone: decoded.phone }] : [])] },
    });
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          firebaseUid: decoded.uid,
          phone: decoded.phone,
          email: decoded.email,
          displayName: decoded.name ?? decoded.phone ?? decoded.uid,
        },
      });
    } else if (!user.firebaseUid) {
      await this.prisma.user.update({ where: { id: user.id }, data: { firebaseUid: decoded.uid } });
    }

    let membership = await this.prisma.businessMember.findFirst({
      where: { userId: user.id, isActive: true },
      orderBy: { createdAt: 'asc' },
    });

    await this.audit.log({
      userId: user.id,
      businessId: membership?.businessId,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
    });

    return {
      accessToken: this.jwt.sign({
        sub: user.id,
        businessId: membership?.businessId ?? null,
        role: membership?.role ?? null,
      }),
      user: { id: user.id, displayName: user.displayName, phone: user.phone },
      hasBusiness: !!membership,
    };
  }
}
