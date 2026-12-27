import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import {
  FirebaseLoginDto,
  GoogleLoginDto,
  LoginDto,
  RefreshTokenDto,
  SwitchBusinessDto,
} from './dto/login.dto';
import { CreateBusinessDto } from './dto/create-business.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../common/authenticated-user';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private meta(req: { ip?: string; headers?: Record<string, string | string[] | undefined> }) {
    const ua = req.headers?.['user-agent'];
    return { ip: req.ip, userAgent: Array.isArray(ua) ? ua[0] : ua };
  }

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('google')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  googleLogin(
    @Body() dto: GoogleLoginDto,
    @Request() req: { ip?: string; headers?: Record<string, string | undefined> },
  ) {
    return this.auth.googleLogin(dto.idToken, this.meta(req));
  }

  @Post('firebase')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  firebaseLogin(
    @Body() dto: FirebaseLoginDto,
    @Request() req: { ip?: string; headers?: Record<string, string | undefined> },
  ) {
    return this.auth.firebaseLogin(dto.idToken, this.meta(req));
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  login(
    @Body() dto: LoginDto,
    @Request() req: { ip?: string; headers?: Record<string, string | undefined> },
  ) {
    return this.auth.login(dto, this.meta(req));
  }

  @Post('refresh')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  refresh(
    @Body() dto: RefreshTokenDto,
    @Request() req: { ip?: string; headers?: Record<string, string | undefined> },
  ) {
    return this.auth.refreshTokens(dto.refreshToken, this.meta(req));
  }

  @Post('logout')
  logout(@Body() dto: RefreshTokenDto) {
    return this.auth.logout(dto.refreshToken);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Request() req: { user: AuthenticatedUser }) {
    return req.user;
  }

  @Post('businesses')
  @UseGuards(JwtAuthGuard)
  createBusiness(
    @Request() req: { user: AuthenticatedUser; ip?: string; headers?: Record<string, string | undefined> },
    @Body() dto: CreateBusinessDto,
  ) {
    return this.auth.createBusiness(req.user.userId, dto, this.meta(req));
  }

  @Post('switch-business')
  @UseGuards(JwtAuthGuard)
  switchBusiness(
    @Request() req: { user: AuthenticatedUser; ip?: string; headers?: Record<string, string | undefined> },
    @Body() dto: SwitchBusinessDto,
  ) {
    return this.auth.switchBusiness(req.user.userId, dto.businessId, this.meta(req));
  }
}
